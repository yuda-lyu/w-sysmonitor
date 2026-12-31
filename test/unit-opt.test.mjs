import assert from 'assert/strict'
import fs from 'fs'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import WSysmonitor from '../src/WSysmonitor.mjs'
import getDisksInfo from '../src/getDisksInfo.mjs'


//opt之讀取(規則帳本R-OPT-1、R-OPT-2):
//  毫秒類選項須為1至2147483647之整數(數字字串亦可), 其餘(含超過上限者)視為未給而用預設, opt.debug為true時提示
//  全部鍵於第一個await之前讀畢, 呼叫後改動opt不影響本次呼叫
//以替身取代全域setTimeout(只於WSysmonitor呼叫當下)、child_process.execFile(只攔df)與fs.promises.statfs, 不啟動外部程式


//不屬於1至2147483647之整數者
let invalids = [null, 0, -5, 1234.5, NaN, Infinity, 2 ** 31, Number.MAX_SAFE_INTEGER, '', 'abc', '10s', '0x10', '-1', true, [5000], {}, 5000n, Symbol('x')]


function label(k, v) {
    return `${k}=${typeof v}:${String(v)}`
}


describe('opt之讀取', function() {

    let platformDesc = Object.getOwnPropertyDescriptor(process, 'platform')
    let realExecFile = cp.execFile
    let realStatfs = fs.promises.statfs
    let realWarn = console.warn

    let stat = { type: 0, bsize: 4096, blocks: 1000, bfree: 600, bavail: 600 }
    let dfOut = 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/sda1 1000 400 600 40% /\n'
    let cpuTimes = [] //CPU使用率之取樣時間
    let dfTimeouts = [] //傳入df之逾時

    //wsm, 呼叫WSysmonitor並記錄CPU使用率之取樣時間, 該等待改為立即到期; 取樣於呼叫當下即開始, 為該同步區段內唯一之計時器
    function wsm(...args) {
        let real = globalThis.setTimeout
        globalThis.setTimeout = (fn, ms) => {
            cpuTimes.push(ms)
            return real(fn, 0)
        }
        try {
            return WSysmonitor(...args)
        }
        finally {
            globalThis.setTimeout = real
        }
    }

    function enoent() {
        return Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    }

    function setPlatform(p) {
        Object.defineProperty(process, 'platform', { ...platformDesc, value: p })
    }

    //C:於ms後回應, 給hang時Z:永不回應, 其餘代號不存在
    function createStatfs(ms = 0, hang = false) {
        let calls = []
        let fn = (p) => {
            calls.push(p)
            if (p === 'C:\\') {
                return new Promise((resolve) => setTimeout(() => resolve(stat), ms))
            }
            if (p === 'Z:\\' && hang) {
                return new Promise(() => {})
            }
            return Promise.reject(enoent())
        }
        fn.calls = calls
        return fn
    }

    beforeEach(function() {
        cpuTimes = []
        dfTimeouts = []
        cp.execFile = (...a) => {
            if (a[0] !== 'df') {
                return realExecFile(...a)
            }
            dfTimeouts.push(a[2].timeout)
            setImmediate(() => a[3](null, dfOut, ''))
        }
        syncBuiltinESMExports()
        fs.promises.statfs = createStatfs()
    })

    afterEach(function() {
        Object.defineProperty(process, 'platform', platformDesc)
        cp.execFile = realExecFile
        syncBuiltinESMExports()
        fs.promises.statfs = realStatfs
        console.warn = realWarn
    })

    describe('WSysmonitor', function() {

        it('timeCpuUsage: 未給為200, 整數與數字字串轉為數值採用, 其餘為200', async function() {
            await wsm()
            for (let v of [1, 350, '350', ' 1e3 ', 2147483647]) {
                await wsm({ timeCpuUsage: v })
            }
            assert.deepEqual(cpuTimes, [200, 1, 350, 350, 1000, 2147483647])
            for (let v of invalids) {
                cpuTimes = []
                await wsm({ timeCpuUsage: v })
                assert.deepEqual(cpuTimes, [200], label('timeCpuUsage', v))
            }
        })

        it('timeoutDisk: 未給為10000, 整數與數字字串轉為數值採用, 其餘為10000', async function() {
            setPlatform('linux')
            await wsm()
            for (let v of [1000, '4321', 2147483647]) {
                await wsm({ timeoutDisk: v })
            }
            assert.deepEqual(dfTimeouts, [10000, 1000, 4321, 2147483647])
            for (let v of invalids) {
                dfTimeouts = []
                await wsm({ timeoutDisk: v })
                assert.deepEqual(dfTimeouts, [10000], label('timeoutDisk', v))
            }
        })

        it('timeoutDiskDrive: 數字字串採用; true與超過上限者為3000', async function() {
            setPlatform('win32')
            let run = async (timeoutDiskDrive, ms, hang) => {
                fs.promises.statfs = createStatfs(ms, hang) //各次為不同函數, 不共用進行中之查詢
                let t0 = performance.now()
                let r = await wsm({ timeoutDiskDrive })
                return { n: r.diskCount, ms: performance.now() - t0 }
            }
            let r1 = await run('40', 0, true) //Z:永不回應, 依'40'約40ms後略過
            assert.equal(r1.n, 1)
            assert.ok(r1.ms < 2500, `ms=${r1.ms}`)
            let r2 = await run(true, 100, false) //C:需100ms, 不得以1ms逾時
            assert.equal(r2.n, 1)
            let r3 = await run(2 ** 31, 0, true)
            assert.equal(r3.n, 1)
            assert.ok(r3.ms >= 2900 && r3.ms < 8000, `ms=${r3.ms}`)
        })

        it('呼叫後改動opt不影響本次呼叫', async function() {
            setPlatform('linux')
            let opt = { timeCpuUsage: 30, timeoutDisk: 4321 }
            let pm = wsm(opt)
            opt.timeCpuUsage = 999
            opt.timeoutDisk = 1
            await pm
            assert.deepEqual(cpuTimes, [30])
            assert.deepEqual(dfTimeouts, [4321])

            setPlatform('win32')
            fs.promises.statfs = createStatfs(100)
            opt = { timeoutDiskDrive: 5000 }
            pm = wsm(opt)
            opt.timeoutDiskDrive = 1 //C:需100ms, 若改讀此值則逾時
            assert.equal((await pm).diskCount, 1)
        })

        it('各鍵於呼叫當下依序讀取且只讀一次, debug最後', async function() {
            let reads = []
            let opt = {}
            for (let k of ['debug', 'timeoutDiskDrive', 'timeoutDisk', 'timeCpuUsage']) {
                Object.defineProperty(opt, k, {
                    enumerable: true,
                    get() {
                        reads.push(k)
                        return undefined
                    },
                })
            }
            let pm = wsm(opt)
            let expected = ['timeCpuUsage', 'timeoutDisk', 'timeoutDiskDrive', 'debug']
            assert.deepEqual(reads, expected)
            await pm
            assert.deepEqual(reads, expected)
        })

        it('opt為null、陣列, 或鍵由原型繼承而來者, 視為未給', async function() {
            setPlatform('linux')
            class Conf {
                timeCpuUsage = 50
                timeoutDisk = 50
            }
            let inherited = Object.create({ timeCpuUsage: 50, timeoutDisk: 50 })
            for (let opt of [null, [50], 50, new Conf(), inherited]) {
                await wsm(opt)
            }
            assert.deepEqual(cpuTimes, [200, 200, 200, 200, 200])
            assert.deepEqual(dfTimeouts, [10000, 10000, 10000, 10000, 10000])
        })

        it('debug為true時提示改用預設之鍵, 未給或非true時不提示; 訊息不含傳入之值', async function() {
            setPlatform('linux')
            let nWarn = 0
            console.warn = () => {
                nWarn++
            }
            let msgs = []
            let bad = { timeCpuUsage: -987, timeoutDisk: 0, timeoutDiskDrive: 2 ** 31 } //皆為整數而超出範圍; 同一鍵於整個行程只提示一次, 故只在本案檢查
            let funLog = (msg) => msgs.push(msg)
            await wsm({ ...bad, funLog })
            await wsm({ ...bad, funLog, debug: 'true' })
            assert.deepEqual(msgs, [])
            await wsm({ ...bad, funLog, debug: true })
            assert.deepEqual(msgs, [
                '[w-sysmonitor WSysmonitor] invalid opt.timeCpuUsage: must be an integer from 1 to 2147483647, using default 200',
                '[w-sysmonitor WSysmonitor] invalid opt.timeoutDisk: must be an integer from 1 to 2147483647, using default 10000',
                '[w-sysmonitor WSysmonitor] invalid opt.timeoutDiskDrive: must be an integer from 1 to 2147483647, using default 3000',
            ])
            assert.equal(nWarn, 0) //有funLog時不另以console.warn輸出
        })

    })

    describe('getDisksInfo', function() {

        it('timeout: 未給為10000, 整數與數字字串轉為數值採用, 其餘為10000', async function() {
            await getDisksInfo({ platform: 'linux' })
            await getDisksInfo({ platform: 'linux', timeout: 1234 })
            await getDisksInfo({ platform: 'linux', timeout: '1234' })
            await getDisksInfo({ platform: 'linux', timeout: 2147483647 })
            assert.deepEqual(dfTimeouts, [10000, 1234, 1234, 2147483647])
            await getDisksInfo({ platform: 'linux', timeout: 1 }).catch(() => {}) //1毫秒為有效值, 是否及時回應不論
            assert.equal(dfTimeouts.at(-1), 1)
            for (let v of invalids) {
                dfTimeouts = []
                await getDisksInfo({ platform: 'linux', timeout: v })
                assert.deepEqual(dfTimeouts, [10000], label('timeout', v))
            }
        })

        it('timeoutDrive: 非有效整數者(含true、超過上限)皆為3000', async function() {
            //Z:永不回應, 約於逾時後略過; 各值以不同之statfs同時執行
            let rs = await Promise.all([undefined, ...invalids].map(async (v) => {
                let t0 = performance.now()
                let r = await getDisksInfo({ platform: 'win32', statfs: createStatfs(100, true), timeoutDrive: v })
                return { v, names: r.map((x) => x.name), ms: performance.now() - t0 }
            }))
            for (let r of rs) {
                assert.deepEqual(r.names, ['C:'], label('timeoutDrive', r.v))
                assert.ok(r.ms >= 2900 && r.ms < 8000, `${label('timeoutDrive', r.v)} ms=${r.ms}`)
            }
        })

        it('platform非字串或空字串時用process.platform', async function() {
            for (let v of [undefined, null, '', 123, true, {}]) {
                let statfs = createStatfs()
                let nDf = 0
                let execFile = (cmd, args, options, cb) => {
                    nDf++
                    setImmediate(() => cb(null, dfOut, ''))
                }
                setPlatform('win32')
                assert.deepEqual((await getDisksInfo({ platform: v, statfs, execFile })).map((x) => x.name), ['C:'], label('platform', v))
                assert.equal(nDf, 0)
                setPlatform('linux')
                assert.deepEqual((await getDisksInfo({ platform: v, statfs, execFile })).map((x) => x.name), ['/'], label('platform', v))
                assert.equal(nDf, 1)
                assert.equal(statfs.calls.length, 26)
            }
        })

        it('statfs非函數(null除外)時用fs.promises.statfs, execFile非函數時用child_process.execFile', async function() {
            for (let v of [undefined, {}, 0, 'x', true]) {
                fs.promises.statfs = createStatfs()
                assert.deepEqual((await getDisksInfo({ platform: 'win32', statfs: v })).map((x) => x.name), ['C:'], label('statfs', v))
                assert.equal(fs.promises.statfs.calls.length, 26)
            }
            for (let v of [undefined, null, {}, 0, 'x', true]) {
                dfTimeouts = []
                assert.deepEqual((await getDisksInfo({ platform: 'linux', execFile: v })).map((x) => x.name), ['/'], label('execFile', v))
                assert.equal(dfTimeouts.length, 1)
            }
        })

        it('只使用對應平台之注入函數', async function() {
            let statfs = createStatfs()
            let execFile = (cmd, args, options, cb) => {
                dfTimeouts.push('injected')
                setImmediate(() => cb(null, dfOut, ''))
            }
            await getDisksInfo({ platform: 'win32', statfs, execFile })
            assert.equal(statfs.calls.length, 26)
            assert.deepEqual(dfTimeouts, [])
            await getDisksInfo({ platform: 'linux', statfs, execFile })
            assert.equal(statfs.calls.length, 26)
            assert.deepEqual(dfTimeouts, ['injected'])
        })

        it('各鍵於呼叫當下依序只讀一次, debug最後', async function() {
            let reads = []
            let vs = { platform: 'win32', timeout: 10, timeoutDrive: 1000, statfs: createStatfs(), execFile: () => {} }
            let opt = {}
            for (let k of ['debug', ...Object.keys(vs).reverse()]) {
                Object.defineProperty(opt, k, {
                    enumerable: true,
                    get() {
                        reads.push(k)
                        return vs[k]
                    },
                })
            }
            let pm = getDisksInfo(opt)
            let want = ['platform', 'timeout', 'timeoutDrive', 'statfs', 'execFile', 'debug']
            assert.deepEqual(reads, want) //尚未等待即已讀畢
            await pm
            assert.deepEqual(reads, want)
        })

        it('debug為true時提示改用預設之鍵', async function() {
            setPlatform('linux')
            let msgs = []
            let r = await getDisksInfo({ platform: 123, timeout: 'abc', timeoutDrive: 0, statfs: {}, execFile: 'x', debug: true, funLog: (msg) => msgs.push(msg) })
            assert.deepEqual(r.map((x) => x.name), ['/'])
            assert.deepEqual(msgs, [
                '[w-sysmonitor getDisksInfo] invalid opt.platform: must be a non-empty string, using default process.platform',
                '[w-sysmonitor getDisksInfo] invalid opt.timeout: must be an integer from 1 to 2147483647, using default 10000',
                '[w-sysmonitor getDisksInfo] invalid opt.timeoutDrive: must be an integer from 1 to 2147483647, using default 3000',
                '[w-sysmonitor getDisksInfo] invalid opt.statfs: must be a function, using default fs.promises.statfs',
                '[w-sysmonitor getDisksInfo] invalid opt.execFile: must be a function, using default child_process.execFile',
            ])
        })

    })

})
