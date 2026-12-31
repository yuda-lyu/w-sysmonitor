import assert from 'assert/strict'
import os from 'os'
import createCpuSampler from '../src/createCpuSampler.mjs'


//createCpuSampler: 依距上次取樣之間隔決定重用、取差或重新取窗
//  不足reuseMinGapMs: 重用上次之值; 介於reuseMinGapMs與reuseMaxAgeMs: 自上次取樣起之差, 不等待; 其餘(含首次、時鐘倒退): 等windowMs取一窗
//  總時間差不大於0者為null
//以虛擬主機注入cpus、sleep、now, 不等待真實時間


//createHost, 虛擬主機: work(ms, busy)推進時鐘並累計各核心時間; sleep依當時之busy推進
function createHost() {
    let t = 1e12
    let times = { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 }
    let h = {
        busy: 0.5,
        sleeps: [],
        nCpus: 0,
        work: (ms, busy = h.busy) => {
            t += ms
            times.user += ms * busy
            times.idle += ms * (1 - busy)
        },
        shift: (ms) => { //撥動時鐘, 累計時間不變
            t += ms
        },
        setTimes: (v) => {
            times = { ...times, ...v }
        },
        opt: {
            cpus: () => {
                h.nCpus++
                return [{ times: { ...times } }]
            },
            now: () => t,
            sleep: async (ms) => {
                h.sleeps.push(ms)
                h.work(ms)
            },
        },
    }
    return h
}


describe('createCpuSampler', function() {

    let realCpus = os.cpus
    let realNow = Date.now

    afterEach(function() {
        os.cpus = realCpus
        Date.now = realNow
    })

    //withHost, 以虛擬主機代替os.cpus、Date.now與全域setTimeout(立即到期並推進虛擬時鐘), 供驗證未注入時之預設; 回傳各計時器之毫秒數
    async function withHost(h, run) {
        let real = globalThis.setTimeout
        let waits = []
        os.cpus = h.opt.cpus
        Date.now = h.opt.now
        globalThis.setTimeout = (fn, ms, ...a) => {
            waits.push(ms)
            h.work(ms)
            return real(fn, 0, ...a)
        }
        try {
            await run()
        }
        finally {
            globalThis.setTimeout = real
        }
        return waits
    }

    it('首次等一個取樣窗, 以窗之前後兩次累計時間之差計', async function() {
        let h = createHost()
        h.work(5000, 1) //首次取樣之前之累計不計入
        h.busy = 0.25
        let s = createCpuSampler(h.opt)
        assert.deepEqual(Object.keys(s), ['sample'])
        assert.equal(await s.sample(), 0.25)
        assert.deepEqual(h.sleeps, [1000])
        assert.equal(h.nCpus, 2)
    })

    it('全部核心合計, 使用率含user、nice、sys、irq', async function() {
        let vs = [
            [{ user: 0, nice: 0, sys: 0, idle: 0, irq: 0 }, { user: 100, nice: 100, sys: 100, idle: 100, irq: 100 }],
            [{ user: 10, nice: 20, sys: 30, idle: 40, irq: 0 }, { user: 100, nice: 100, sys: 100, idle: 160, irq: 340 }],
        ]
        let s = createCpuSampler({ cpus: () => vs.shift().map((times) => ({ times })), sleep: async () => {}, now: () => 0 })
        assert.equal(await s.sample(), 0.75) //增量: 忙碌10+20+30+240, 閒置40+60
    })

    it('間隔不足reuseMinGapMs重用上次之值; 恰為reuseMinGapMs起至reuseMaxAgeMs止取差而不等待; 超過者重新取窗', async function() {
        for (let o of [{}, { reuseMinGapMs: 50, reuseMaxAgeMs: 700, windowMs: 20 }]) {
            let { reuseMinGapMs: gap, reuseMaxAgeMs: age, windowMs: win } = { reuseMinGapMs: 300, reuseMaxAgeMs: 10000, windowMs: 1000, ...o }
            let h = createHost()
            let s = createCpuSampler({ ...h.opt, ...o })
            assert.equal(await s.sample(), 0.5)
            let n = h.nCpus

            h.work(gap - 1, 1)
            assert.equal(await s.sample(), 0.5) //重用: 不取累計時間
            assert.equal(h.nCpus, n)

            h.work(1, 1)
            assert.equal(await s.sample(), 1) //自上次取樣起之差, 含重用期間
            assert.equal(h.nCpus, n + 1)

            h.work(age, 0)
            assert.equal(await s.sample(), 0)
            assert.equal(h.nCpus, n + 2)
            assert.deepEqual(h.sleeps, [win])

            h.work(age + 1, 1)
            assert.equal(await s.sample(), 0.5) //逾期: 只計新取之窗
            assert.equal(h.nCpus, n + 4)
            assert.deepEqual(h.sleeps, [win, win])
        }
    })

    it('取差後以該次為新起點, 其值供其後重用', async function() {
        let h = createHost()
        let s = createCpuSampler(h.opt)
        await s.sample()
        h.work(1000, 1)
        assert.equal(await s.sample(), 1)
        h.work(299, 0)
        assert.equal(await s.sample(), 1)
        h.work(1, 0)
        assert.equal(await s.sample(), 0)
    })

    it('總時間差為0時為null, 不為NaN', async function() {
        let s = createCpuSampler({ cpus: () => [{ times: { user: 5, nice: 0, sys: 0, idle: 5, irq: 0 } }], sleep: async () => {}, now: () => 0 })
        assert.equal(await s.sample(), null)
        s = createCpuSampler({ cpus: () => [], sleep: async () => {}, now: () => 0 }) //取不到核心
        assert.equal(await s.sample(), null)
    })

    it('總時間差恰為1毫秒者照算', async function() {
        let ts = [{ user: 5, idle: 5 }, { user: 5.25, idle: 5.75 }]
        let s = createCpuSampler({ cpus: () => [{ times: ts.shift() }], sleep: async () => {}, now: () => 0 })
        assert.equal(await s.sample(), 0.25)
    })

    it('累計時間倒退時: 取差改為重新取窗, 窗內倒退者為null', async function() {
        let h = createHost()
        h.work(5000, 1)
        let s = createCpuSampler(h.opt)
        await s.sample()
        h.shift(1000)
        h.setTimes({ user: 0, idle: 0 })
        h.busy = 0.75
        assert.equal(await s.sample(), 0.75)
        assert.deepEqual(h.sleeps, [1000, 1000])

        let vs = [[1000, 1000], [10, 10]]
        s = createCpuSampler({
            cpus: () => {
                let [user, idle] = vs.shift()
                return [{ times: { user, nice: 0, sys: 0, idle, irq: 0 } }]
            },
            sleep: async () => {},
            now: () => 0
        })
        assert.equal(await s.sample(), null)
    })

    it('上次為null而間隔不足reuseMinGapMs時重新取窗, 不以過短之間隔取差', async function() {
        let h = createHost()
        let frozen = true
        let s = createCpuSampler({
            ...h.opt,
            sleep: async (ms) => {
                h.sleeps.push(ms)
                if (frozen) {
                    h.shift(ms) //累計時間停住
                }
                else {
                    h.work(ms, 0.5)
                }
            }
        })
        assert.equal(await s.sample(), null)
        frozen = false
        h.work(10, 1) //只隔10毫秒且恰為全忙
        assert.equal(await s.sample(), 0.5)
        assert.deepEqual(h.sleeps, [1000, 1000])
    })

    it('只有閒置時間倒退或增量多於總量時, 結果仍在0至1', async function() {
        for (let [a, b, want] of [
            [{ user: 0, idle: 100 }, { user: 300, idle: 0 }, 1], //閒置減少: 1-(-100/200)=1.5
            [{ user: 100, idle: 0 }, { user: 0, idle: 300 }, 0], //閒置增量多於總增量: 1-300/200=-0.5
        ]) {
            let vs = [a, b]
            let s = createCpuSampler({ cpus: () => [{ times: { nice: 0, sys: 0, irq: 0, ...vs.shift() } }], sleep: async () => {}, now: () => 0 })
            assert.equal(await s.sample(), want)
        }
    })

    it('時鐘倒退後不重用舊值: 重新取窗一次, 其後照常', async function() {
        for (let back of [1, 5000, 3600 * 1000]) {
            let h = createHost()
            h.busy = 1
            let s = createCpuSampler(h.opt)
            assert.equal(await s.sample(), 1)
            h.shift(-back)
            h.busy = 0
            assert.equal(await s.sample(), 0, `back=${back}`)
            assert.deepEqual(h.sleeps, [1000, 1000])
            h.work(2000, 0.5)
            assert.equal(await s.sample(), 0.5) //以倒退後之時刻為新起點, 取差而不等待
            assert.deepEqual(h.sleeps, [1000, 1000])
        }
    })

    it('同時呼叫者各得其窗之差值, 完成之先後不影響其後之起點', async function() {
        let t = 0
        let user = 0
        let idle = 0
        let waits = []
        let go = (ms, busy) => {
            t += ms
            user += ms * busy
            idle += ms * (1 - busy)
        }
        let s = createCpuSampler({
            cpus: () => [{ times: { user, nice: 0, sys: 0, idle, irq: 0 } }],
            now: () => t,
            sleep: () => new Promise((resolve) => waits.push(resolve)),
        })
        let pmA = s.sample() //時刻0
        let pmB = s.sample() //時刻0
        go(500, 1)
        let pmC = s.sample() //時刻500
        go(500, 0)
        waits[1]() //乙先於甲完成
        assert.equal(await pmB, 0.5)
        go(250, 0)
        waits[0]() //甲之等待延後至1250
        assert.equal(await pmA, 0.4)
        go(250, 1)
        waits[2]()
        assert.equal(await pmC, 0.25) //500至1500: 忙250
        go(400, 1)
        assert.deepEqual(await Promise.all([s.sample(), s.sample()]), [1, 1]) //起點為最近一次(1500), 後者重用前者之值
        assert.equal(waits.length, 3)
    })

    it('cpus或sleep拋錯時該次拒絕, 不影響其後之呼叫', async function() {
        let h = createHost()
        let bad = true
        let s = createCpuSampler({
            ...h.opt,
            cpus: () => {
                if (bad) {
                    throw new Error('no cpus')
                }
                return h.opt.cpus()
            }
        })
        await assert.rejects(s.sample(), (err) => err.message === 'no cpus')
        bad = false
        assert.equal(await s.sample(), 0.5)
    })

    it('毫秒類選項須為1至2147483647之整數(數字字串亦可), 其餘用預設', async function() {
        let run = async (k, v, work) => {
            let h = createHost()
            let s = createCpuSampler({ ...h.opt, [k]: v })
            await s.sample()
            let n = h.nCpus
            h.work(work, 1)
            await s.sample()
            return { win: h.sleeps[0], kind: h.nCpus - n } //kind: 0為重用, 1為取差, 2為重新取窗
        }
        for (let v of [1, 250, '250', 2147483647]) {
            assert.equal((await run('windowMs', v, 1)).win, Number(v))
        }
        assert.equal((await run('reuseMinGapMs', '40', 39)).kind, 0)
        assert.equal((await run('reuseMinGapMs', '40', 40)).kind, 1)
        assert.equal((await run('reuseMaxAgeMs', '400', 400)).kind, 1)
        assert.equal((await run('reuseMaxAgeMs', '400', 401)).kind, 2)
        for (let v of [undefined, null, 0, -1, 1.5, NaN, Infinity, 2 ** 31, '', 'abc', true, [50], {}, 50n]) {
            let msg = `${typeof v}:${String(v)}`
            assert.equal((await run('windowMs', v, 1)).win, 1000, msg)
            assert.equal((await run('reuseMinGapMs', v, 299)).kind, 0, msg)
            assert.equal((await run('reuseMinGapMs', v, 300)).kind, 1, msg)
            assert.equal((await run('reuseMaxAgeMs', v, 10000)).kind, 1, msg)
            assert.equal((await run('reuseMaxAgeMs', v, 10001)).kind, 2, msg)
        }
    })

    it('未給或給非函數時, cpus用os.cpus, now用Date.now, sleep以計時器等待', async function() {
        for (let v of [undefined, null, 0, 'x', {}]) {
            let h = createHost()
            let waits = await withHost(h, async () => {
                let s = createCpuSampler({ cpus: v, now: v, sleep: v })
                assert.equal(await s.sample(), 0.5)
                h.work(299, 1)
                assert.equal(await s.sample(), 0.5)
                h.work(1, 1)
                assert.equal(await s.sample(), 1)
            })
            assert.deepEqual(waits, [1000])
        }
    })

    it('實跑本機: 值為0至1或null', async function() {
        let v = await createCpuSampler({ windowMs: 100 }).sample()
        assert.ok(v === null || (v >= 0 && v <= 1), `v=${v}`)
    })

    it('各鍵於建立當下依序只讀一次, debug最後; 其後改動opt不影響; opt非一般物件者視為未給', async function() {
        let h = createHost()
        let vs = { windowMs: 20, reuseMinGapMs: 30, reuseMaxAgeMs: 40, ...h.opt }
        let reads = []
        let opt = {}
        for (let k of ['debug', 'now', 'sleep', 'cpus', 'reuseMaxAgeMs', 'reuseMinGapMs', 'windowMs']) {
            Object.defineProperty(opt, k, {
                enumerable: true,
                configurable: true,
                get() {
                    reads.push(k)
                    return vs[k]
                },
            })
        }
        let s = createCpuSampler(opt)
        let want = ['windowMs', 'reuseMinGapMs', 'reuseMaxAgeMs', 'cpus', 'sleep', 'now', 'debug']
        assert.deepEqual(reads, want)
        vs.windowMs = 999
        await s.sample()
        assert.deepEqual(reads, want)
        assert.deepEqual(h.sleeps, [20])

        for (let o of [undefined, null, [1], 5, Object.create({ ...h.opt, windowMs: 77 })]) {
            assert.deepEqual(await withHost(createHost(), () => createCpuSampler(o).sample()), [1000])
        }
        assert.deepEqual(h.sleeps, [20])
    })

    it('debug為true時提示改用預設之鍵', function() {
        let msgs = []
        createCpuSampler({ windowMs: 0, reuseMinGapMs: 0, reuseMaxAgeMs: 0, cpus: 1, sleep: 1, now: 1, debug: true, funLog: (msg) => msgs.push(msg) })
        assert.deepEqual(msgs, [
            '[w-sysmonitor createCpuSampler] invalid opt.windowMs: must be an integer from 1 to 2147483647, using default 1000',
            '[w-sysmonitor createCpuSampler] invalid opt.reuseMinGapMs: must be an integer from 1 to 2147483647, using default 300',
            '[w-sysmonitor createCpuSampler] invalid opt.reuseMaxAgeMs: must be an integer from 1 to 2147483647, using default 10000',
            '[w-sysmonitor createCpuSampler] invalid opt.cpus: must be a function, using default os.cpus',
            '[w-sysmonitor createCpuSampler] invalid opt.sleep: must be a function, using default setTimeout',
            '[w-sysmonitor createCpuSampler] invalid opt.now: must be a function, using default Date.now',
        ])
    })

})
