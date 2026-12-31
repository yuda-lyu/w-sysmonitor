import assert from 'assert/strict'
import os from 'os'
import cp from 'child_process'
import path from 'path'
import { fileURLToPath } from 'url'
import { syncBuiltinESMExports } from 'module'
import { mock } from 'node:test'
import startSysSampler from '../src/startSysSampler.mjs'


//startSysSampler: 每interval毫秒取一筆{ t, cpuRatio, memUsed, memTotal }, stop()停止並回傳全部樣本
//  前一筆未完成時不另起一筆; onSample與onTrace之拋錯或拒絕不影響取樣; 停止後不再通知, 不殘留計時器
//時間以node:test之mock.timers推進(setInterval、Date), 以opt.onTrace之事件同步, 不等待真實時間; 另以子行程於真實時間驗其自行結束


let fpSrc = fileURLToPath(new URL('../src/startSysSampler.mjs', import.meta.url))


describe('startSysSampler', function() {

    let realCpus = os.cpus
    let realTotalmem = os.totalmem
    let realFreemem = os.freemem
    let realExecFile = cp.execFile
    let platformDesc = Object.getOwnPropertyDescriptor(process, 'platform')
    let t0 = 1767160800000
    let user = 0
    let idle = 0
    let mem = {}
    let samplers = []

    //work, 於下一筆取樣前累計1000ms之核心時間, 其中忙碌者占r
    function work(r) {
        user += 1000 * r
        idle += 1000 * (1 - r)
    }

    //start, 建立取樣器並記錄全部事件; 於afterEach一律停止
    function start(opt = {}) {
        let evs = []
        let s = startSysSampler({ onTrace: (ev) => evs.push(ev), ...opt })
        samplers.push(s)
        return { ...s, evs }
    }

    //tick, 推進一個間隔並使該筆之非同步部分執行完畢
    async function tick(ms = 1000) {
        mock.timers.tick(ms)
        await new Promise((resolve) => setImmediate(resolve))
    }

    //setMac, 使記憶體之查詢經由外部程式, 其回呼由cbs扣住
    function setMac() {
        let cbs = []
        Object.defineProperty(process, 'platform', { ...platformDesc, value: 'darwin' })
        cp.execFile = (cmd, args, options, cb) => {
            cbs.push(cb)
        }
        syncBuiltinESMExports()
        return cbs
    }

    beforeEach(function() {
        user = 0
        idle = 0
        mem = { total: 1000, free: 400 }
        samplers = []
        os.cpus = () => [{ times: { user, nice: 0, sys: 0, idle, irq: 0 } }]
        os.totalmem = () => mem.total
        os.freemem = () => mem.free
        mock.timers.enable({ apis: ['setInterval', 'Date'], now: t0 })
    })

    afterEach(function() {
        samplers.forEach((s) => s.stop())
        mock.timers.reset()
        os.cpus = realCpus
        os.totalmem = realTotalmem
        os.freemem = realFreemem
        cp.execFile = realExecFile
        syncBuiltinESMExports()
        Object.defineProperty(process, 'platform', platformDesc)
    })

    it('每1000毫秒取一筆, 各筆之CPU使用率為自上一筆(第一筆為自開始)起之平均', async function() {
        work(1) //開始前之累計不計入
        let s = start()
        work(0.25)
        await tick(999)
        assert.deepEqual(s.evs.map((ev) => ev.type), ['start'])
        await tick(1)
        work(0.5)
        mem.free = 100
        await tick()
        work(0)
        mem = { total: 2000, free: 2000 }
        await tick()
        assert.deepEqual(s.stop(), [
            { t: t0 + 1000, cpuRatio: 0.25, memUsed: 600, memTotal: 1000 },
            { t: t0 + 2000, cpuRatio: 0.5, memUsed: 900, memTotal: 1000 },
            { t: t0 + 3000, cpuRatio: 0, memUsed: 0, memTotal: 2000 },
        ])
    })

    it('未給opt與opt非一般物件者以預設執行; 回傳物件只含stop', async function() {
        let ss = [startSysSampler()]
        for (let opt of [null, [1], 5, Object.create({ interval: 10, keep: false })]) {
            ss.push(startSysSampler(opt))
        }
        samplers.push(...ss)
        assert.deepEqual(Object.keys(ss[0]), ['stop'])
        work(0.5)
        await tick(999)
        await tick(1)
        for (let s of ss) {
            assert.deepEqual(s.stop(), [{ t: t0 + 1000, cpuRatio: 0.5, memUsed: 600, memTotal: 1000 }])
        }
    })

    it('總時間差不大於0者cpuRatio為null, 其後由該筆起算', async function() {
        work(1)
        let s = start()
        await tick() //未推進
        user = 0
        idle = 0
        await tick() //累計倒退
        work(0.75)
        await tick()
        assert.deepEqual(s.stop().map((v) => v.cpuRatio), [null, null, 0.75])
    })

    it('interval: 整數與數字字串採用, 其餘為1000', async function() {
        for (let [v, ms] of [[2147483647, 2147483647], [1, 1], [250, 250], ['40', 40], ...[null, 0, -5, 1.5, NaN, Infinity, 2 ** 31, 'abc', true, [50]].map((x) => [x, 1000])]) {
            let s = start({ interval: v })
            assert.deepEqual(s.evs, [{ type: 'start', interval: ms }], `${typeof v}:${v}`)
            await tick(ms - 1)
            assert.equal(s.evs.length, 1)
            await tick(1)
            assert.equal(s.stop().length, 1, `${typeof v}:${v}`)
            assert.equal(s.evs.at(-1).type, 'stop')
        }
    })

    it('前一筆未完成時略過而不另起, 完成後恢復; 恢復後之CPU使用率含略過之期間', async function() {
        let cbs = setMac()
        let s = start()
        work(1)
        await tick()
        assert.equal(cbs.length, 2) //vm_stat與sysctl各一
        work(0)
        await tick()
        await tick()
        assert.equal(cbs.length, 2)
        assert.deepEqual(s.evs.map((ev) => ev.type), ['start', 'skip', 'skip'])
        cbs.forEach((cb) => cb(new Error('denied'), '', ''))
        await tick(0)
        assert.deepEqual(s.evs.map((ev) => ev.type), ['start', 'skip', 'skip', 'sample'])
        work(1)
        await tick()
        assert.equal(cbs.length, 4)
        cbs.forEach((cb) => cb(new Error('denied'), '', ''))
        await tick(0)
        assert.deepEqual(s.stop().map((v) => [v.t, v.cpuRatio]), [[t0 + 1000, 1], [t0 + 4000, 0.5]])
    })

    it('取樣失敗者該筆不列入, 不影響其後; 事件含錯誤訊息', async function() {
        let rejects = []
        let onReject = (err) => rejects.push(err)
        process.on('unhandledRejection', onReject)
        try {
            let s = start()
            let q = startSysSampler() //未給onTrace者亦同
            samplers.push(q)
            let good = os.cpus
            os.cpus = () => {
                throw new Error('no cpus')
            }
            await tick()
            os.cpus = good
            work(0.5)
            await tick()
            assert.deepEqual(s.evs.map((ev) => ev.type), ['start', 'fail', 'sample'])
            assert.deepEqual(s.evs[1], { type: 'fail', msg: 'Error: no cpus' })
            assert.deepEqual(s.stop().map((v) => [v.t, v.cpuRatio]), [[t0 + 2000, 0.5]])
            assert.deepEqual(q.stop().map((v) => [v.t, v.cpuRatio]), [[t0 + 2000, 0.5]])
            await tick(0)
            assert.deepEqual(rejects, [])
        }
        finally {
            process.off('unhandledRejection', onReject)
        }
    })

    it('onSample每筆呼叫一次, 傳入複本; 拋錯、拒絕、回傳取then即拋錯之物件、不完成, 皆不影響取樣', async function() {
        let rejects = []
        let onReject = (err) => rejects.push(err)
        process.on('unhandledRejection', onReject)
        try {
            let badThen = Object.defineProperty({}, 'then', {
                get() {
                    throw new Error('bad then')
                },
            })
            let acts = [
                () => {
                    throw new Error('sync')
                },
                async () => {
                    throw new Error('async')
                },
                () => badThen,
                () => new Promise(() => {}),
                () => undefined,
            ]
            let gots = []
            let s = start({
                onSample: (v) => {
                    gots.push({ ...v })
                    v.t = -1 //改動複本不影響所保留之樣本
                    return acts[gots.length - 1]()
                }
            })
            for (let k = 0; k < acts.length; k++) {
                work(k / 4)
                await tick()
            }
            let want = acts.map((v, k) => ({ t: t0 + 1000 * (k + 1), cpuRatio: k / 4, memUsed: 600, memTotal: 1000 }))
            assert.deepEqual(gots, want)
            assert.deepEqual(s.stop(), want)
            assert.deepEqual(s.evs.map((ev) => ev.type), ['start', ...acts.map(() => 'sample'), 'stop'])
            await tick(0)
            assert.deepEqual(rejects, [])
        }
        finally {
            process.off('unhandledRejection', onReject)
        }
    })

    it('onSample非函數者視為未給', async function() {
        for (let v of [null, 0, 'x', {}, true]) {
            let s = start({ onSample: v })
            await tick()
            assert.deepEqual(s.evs.map((ev) => ev.type), ['start', 'sample'])
            assert.equal(s.stop().length, 1)
        }
    })

    it('stop: 停止並回傳全部樣本, 重複呼叫回傳相同內容而不受呼叫端改動影響; 停止後不再取樣與通知', async function() {
        let nSample = 0
        let nCpus = 0
        let s = start({ onSample: () => nSample++ })
        await tick()
        await tick()
        let a = s.stop()
        assert.equal(a.length, 2)
        let good = os.cpus
        os.cpus = () => {
            nCpus++
            return good()
        }
        await tick(5000)
        a[0].t = -1
        a.pop()
        assert.deepEqual(s.stop().map((v) => v.t), [t0 + 1000, t0 + 2000])
        assert.deepEqual(s.stop(), s.stop())
        assert.equal(nSample, 2)
        assert.equal(nCpus, 0)
        assert.deepEqual(s.evs.map((ev) => ev.type), ['start', 'sample', 'sample', 'stop'])
    })

    it('尚無樣本即停止者回傳空陣列', function() {
        assert.deepEqual(start().stop(), [])
    })

    it('停止時未完成之一筆捨棄, 其後完成者不列入亦不通知', async function() {
        let nSample = 0
        let cbs = setMac()
        let s = start({ onSample: () => nSample++ })
        await tick()
        assert.equal(cbs.length, 2)
        assert.deepEqual(s.stop(), [])
        cbs.forEach((cb) => cb(new Error('denied'), '', ''))
        await tick(0)
        assert.deepEqual(s.stop(), [])
        assert.equal(nSample, 0)
        assert.deepEqual(s.evs.map((ev) => ev.type), ['start', 'stop'])
    })

    it('於onSample或onTrace內停止者, 該筆已列入, 其後不再通知', async function() {
        let evs = []
        let got = null
        let s = startSysSampler({
            onSample: () => {
                got = s.stop()
            },
            onTrace: (ev) => evs.push(ev.type)
        })
        samplers.push(s)
        await tick()
        await tick()
        assert.equal(got.length, 1)
        assert.deepEqual(s.stop(), got)
        assert.deepEqual(evs, ['start', 'sample', 'stop'])

        evs = []
        s = startSysSampler({
            onTrace: (ev) => {
                evs.push(ev.type)
                if (ev.type === 'stop') {
                    got = s.stop() //於停止之通知內再次停止
                }
            }
        })
        samplers.push(s)
        await tick()
        assert.equal(s.stop().length, 1)
        assert.equal(got.length, 1)
        assert.deepEqual(evs, ['start', 'sample', 'stop'])
    })

    it('keep為false時stop回傳空陣列而onSample照常; 非布林者視為未給', async function() {
        let nSample = 0
        let s = start({ keep: false, onSample: () => nSample++ })
        await tick()
        await tick()
        assert.deepEqual(s.stop(), [])
        assert.equal(nSample, 2)
        assert.deepEqual(s.evs.at(-1), { type: 'stop', n: 0 })
        for (let keep of [true, undefined, null, 0, '', 'false']) {
            s = start({ keep })
            await tick()
            assert.equal(s.stop().length, 1, String(keep))
        }
    })

    it('onTrace: 事件為凍結物件, 內容與樣本相同; 未給、非函數、拋錯、拒絕皆不影響取樣', async function() {
        let rejects = []
        let onReject = (err) => rejects.push(err)
        process.on('unhandledRejection', onReject)
        try {
            work(0.5)
            let s = start()
            work(0.5)
            await tick()
            assert.ok(s.evs.every((ev) => Object.isFrozen(ev)))
            let want = { t: t0 + 1000, cpuRatio: 0.5, memUsed: 600, memTotal: 1000 }
            assert.deepEqual(s.stop(), [want])
            assert.deepEqual(s.evs, [{ type: 'start', interval: 1000 }, { type: 'sample', ...want }, { type: 'stop', n: 1 }])
            for (let onTrace of [undefined, null, 'x', {}, () => {
                throw new Error('sync')
            }, async () => {
                throw new Error('async')
            }]) {
                let q = startSysSampler({ onTrace })
                samplers.push(q)
                await tick()
                assert.equal(q.stop().length, 1)
            }
            await tick(0)
            assert.deepEqual(rejects, [])
        }
        finally {
            process.off('unhandledRejection', onReject)
        }
    })

    it('同時執行之各取樣器互不影響', async function() {
        let a = start({ interval: 1000 })
        let b = start({ interval: 2000 })
        work(1)
        await tick()
        work(0)
        await tick()
        assert.deepEqual(a.stop().map((v) => v.cpuRatio), [1, 0])
        work(1)
        await tick(2000)
        assert.deepEqual(b.stop().map((v) => v.cpuRatio), [0.5, 1])
    })

    it('各鍵於呼叫當下依序只讀一次, debug最後; debug為true時提示改用預設之鍵', async function() {
        let reads = []
        let msgs = []
        let vs = { interval: 0, onSample: 1, keep: 1, onTrace: 1, debug: true }
        let opt = { funLog: (msg) => msgs.push(msg) }
        for (let k of ['debug', 'onTrace', 'keep', 'onSample', 'interval']) {
            Object.defineProperty(opt, k, {
                enumerable: true,
                get() {
                    reads.push(k)
                    return vs[k]
                },
            })
        }
        let s = startSysSampler(opt)
        samplers.push(s)
        let want = ['interval', 'onSample', 'keep', 'onTrace', 'debug']
        assert.deepEqual(reads, want)
        await tick()
        assert.equal(s.stop().length, 1)
        assert.deepEqual(reads, want)
        assert.deepEqual(msgs, [
            '[w-sysmonitor startSysSampler] invalid opt.interval: must be an integer from 1 to 2147483647, using default 1000',
            '[w-sysmonitor startSysSampler] invalid opt.onSample: must be a function, using default null',
            '[w-sysmonitor startSysSampler] invalid opt.keep: must be a boolean, using default true',
            '[w-sysmonitor startSysSampler] invalid opt.onTrace: must be a function, using default null',
        ])
    })

    it('實跑本機: 取樣期間計時器存在, 停止後不殘留, 行程自行結束', async function() {
        mock.timers.reset() //子行程另有自己之時間, 本案之等待用真實計時器
        let code = `
            import startSysSampler from ${JSON.stringify(new URL('../src/startSysSampler.mjs', import.meta.url).href)}
            let count = () => process.getActiveResourcesInfo().filter((v) => v === 'Timeout').length
            let n = 0
            let s = startSysSampler({ interval: 20, onSample: () => {
                n++
                if (n === 2) {
                    let before = count()
                    let rs = s.stop()
                    console.log(JSON.stringify({ before, after: count(), rs }))
                }
            } })
        `
        let r = await new Promise((resolve) => {
            cp.execFile(process.execPath, ['--input-type=module', '-e', code], { cwd: path.dirname(fpSrc), timeout: 20000, windowsHide: true }, (err, stdout, stderr) => resolve({ err, stdout, stderr }))
        })
        assert.equal(r.err, null, r.stderr) //逾時未結束者為非null
        let o = JSON.parse(r.stdout)
        assert.equal(o.before, 1)
        assert.equal(o.after, 0)
        assert.equal(o.rs.length, 2)
        for (let v of o.rs) {
            assert.deepEqual(Object.keys(v), ['t', 'cpuRatio', 'memUsed', 'memTotal'])
            assert.equal(v.memTotal, realTotalmem())
            assert.ok(v.memUsed > 0 && v.memUsed < v.memTotal)
            assert.ok(v.cpuRatio === null || (v.cpuRatio >= 0 && v.cpuRatio <= 1))
        }
    })

})
