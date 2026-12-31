import assert from 'assert/strict'
import os from 'os'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import getMemUsage from '../src/getMemUsage.mjs'


//getMemUsage: 容量單位為byte, 比例為0~1
//  macOS以外取os.totalmem()、os.freemem(); macOS之已用量由vm_stat與sysctl計算(規則帳本R-EXEC-1), 逾時、失敗或欄位缺漏時退回os.freemem()
//以替身取代os.totalmem、os.freemem與child_process.execFile, 不啟動外部程式
//
//測試資料來源:
//  [合成] vm_stat與sysctl之輸出依macOS之輸出格式(首列為頁大小, 其後各列為「欄位名:」加補滿空白之頁數與句點)合成, 數值為虛構, 非實機輸出; 欄位名與格式同Apple公開之原始碼(apple-oss-distributions: system_cmds/vm_stat/vm_stat.c, xnu/bsd/vm/vm_unix.c)
//  期望之已用量由node-os-utils 1.3.7(本套件先前之相依)之macOS算法對同一夾具算得


let vmStat16k = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               61201.
Pages active:                            402117.
Pages inactive:                          398850.
Pages speculative:                         2633.
Pages throttled:                              0.
Pages wired down:                        118742.
Pages purgeable:                           7315.
"Translation faults":                 961403772.
Pages copy-on-write:                   51274409.
Pages zero filled:                    530018846.
Pages reactivated:                     48210035.
Pages purged:                           9120774.
File-backed pages:                       241006.
Anonymous pages:                         562594.
Pages stored in compressor:              301558.
Pages occupied by compressor:             40419.
Decompressions:                        33120871.
Compressions:                          39004127.
Pageins:                               14028335.
Pageouts:                                192046.
Swapins:                                      0.
Swapouts:                                     0.
`
let sysctl16k = 'vm.page_pageable_internal_count: 560871\n'
let used16k = (560871 - 7315 + 118742 + 40419) * 16384

let vmStat4k = vmStat16k.replace('16384', '4096')
let used4k = (560871 - 7315 + 118742 + 40419) * 4096


describe('getMemUsage', function() {

    let realTotalmem = os.totalmem
    let realFreemem = os.freemem
    let realExecFile = cp.execFile
    let platformDesc = Object.getOwnPropertyDescriptor(process, 'platform')
    let total = 16 * 1024 ** 3
    let free = 5 * 1024 ** 3
    let calls = []

    function countTimers() {
        return process.getActiveResourcesInfo().filter((v) => v === 'Timeout').length
    }

    function setPlatform(p) {
        Object.defineProperty(process, 'platform', { ...platformDesc, value: p })
    }

    //createExecFile, 依指令名回傳輸出; 值為Error者以該錯誤回呼, 'hang'者不回呼, 'throw'者同步拋錯
    function createExecFile(outs = {}, defer = setImmediate) {
        return (cmd, args, options, cb) => {
            calls.push({ cmd, args, options })
            let r = { 'vm_stat': vmStat16k, 'sysctl': sysctl16k, ...outs }[cmd]
            if (r === 'throw') {
                throw new Error('spawn UNKNOWN')
            }
            if (r === 'hang') {
                return
            }
            defer(() => (r instanceof Error ? cb(r, vmStat16k, '') : cb(null, r, '')))
        }
    }

    beforeEach(function() {
        calls = []
        os.totalmem = () => total
        os.freemem = () => free
    })

    afterEach(function() {
        os.totalmem = realTotalmem
        os.freemem = realFreemem
        cp.execFile = realExecFile
        syncBuiltinESMExports()
        Object.defineProperty(process, 'platform', platformDesc)
    })

    let fallback = { total, free, used: total - free, usedRatio: 11 / 16 }

    it('Windows、Linux與其他平台取os.totalmem()、os.freemem(), 不啟動外部程式', async function() {
        for (let platform of ['win32', 'linux', 'freebsd']) {
            assert.deepEqual(await getMemUsage({ platform, execFile: createExecFile() }), fallback)
        }
        assert.deepEqual(calls, [])
    })

    it('記憶體用盡與全部可用; 可用量大於總量時已用量為0; 總量為0時usedRatio為null', async function() {
        let run = async (t, f) => {
            os.totalmem = () => t
            os.freemem = () => f
            return getMemUsage({ platform: 'linux' })
        }
        assert.deepEqual(await run(1000, 0), { total: 1000, free: 0, used: 1000, usedRatio: 1 })
        assert.deepEqual(await run(1000, 1000), { total: 1000, free: 1000, used: 0, usedRatio: 0 })
        assert.deepEqual(await run(1000, 1500), { total: 1000, free: 1500, used: 0, usedRatio: 0 })
        assert.deepEqual(await run(1, 0), { total: 1, free: 0, used: 1, usedRatio: 1 })
        assert.deepEqual(await run(0, 0), { total: 0, free: 0, used: 0, usedRatio: null })
    })

    it('[合成] macOS由vm_stat與sysctl計算已用量, 頁大小取自首列', async function() {
        for (let [vm, used] of [[vmStat16k, used16k], [vmStat4k, used4k]]) {
            calls = []
            let r = await getMemUsage({ platform: 'darwin', execFile: createExecFile({ 'vm_stat': vm }) })
            assert.deepEqual(r, { total, free: total - used, used, usedRatio: used / total })
            assert.deepEqual(calls, [
                { cmd: 'vm_stat', args: [], options: { timeout: 10000, killSignal: 'SIGKILL', windowsHide: true } },
                { cmd: 'sysctl', args: ['vm.page_pageable_internal_count'], options: { timeout: 10000, killSignal: 'SIGKILL', windowsHide: true } },
            ])
        }
        assert.equal(used16k, 11677155328) //node-os-utils 1.3.7對同一夾具所得之總量減可用量
        assert.equal(used4k, 2919288832)
    })

    it('macOS之各欄位缺漏或非數字時退回os.freemem()', async function() {
        let bads = [
            ['vm_stat', ''],
            ['vm_stat', vmStat16k.replace(' (page size of 16384 bytes)', '')],
            ['vm_stat', vmStat16k.replace('16384', '0')],
            ['vm_stat', vmStat16k.replace('Pages purgeable', 'Pages other')],
            ['vm_stat', vmStat16k.replace('Pages wired down', 'Pages other')],
            ['vm_stat', vmStat16k.replace('Pages occupied by compressor', 'Pages other')],
            ['vm_stat', vmStat16k.replace(/(Pages wired down: +)\d+/, '$1n/a')],
            ['sysctl', ''],
            ['sysctl', 'vm.page_pageable_internal_count: n/a\n'],
            ['sysctl', 'other_vm.page_pageable_internal_count: 560871\n'],
        ]
        for (let [cmd, out] of bads) {
            assert.deepEqual(await getMemUsage({ platform: 'darwin', execFile: createExecFile({ [cmd]: out }) }), fallback, JSON.stringify(out.slice(0, 400)))
        }
    })

    it('macOS算得之已用量不在0至總量之間時退回os.freemem(), 恰為界線者採用', async function() {
        let run = (n) => getMemUsage({ platform: 'darwin', execFile: createExecFile({ 'vm_stat': vmStat4k, 'sysctl': `vm.page_pageable_internal_count: ${n}\n` }) })
        let others = 118742 + 40419 - 7315
        assert.equal((await run(total / 4096 - others)).used, total)
        assert.deepEqual(await run(total / 4096 - others + 1), fallback)

        let vm = vmStat4k.replace(/(Pages wired down: +)\d+/, '$10').replace(/(Pages occupied by compressor: +)\d+/, '$10')
        let run2 = (n) => getMemUsage({ platform: 'darwin', execFile: createExecFile({ 'vm_stat': vm, 'sysctl': `vm.page_pageable_internal_count: ${n}\n` }) })
        assert.deepEqual(await run2(7315), { total, free: total, used: 0, usedRatio: 0 })
        assert.deepEqual(await run2(7314), fallback)
        vm = vm.replace('4096', '1') //相差1 byte
        assert.deepEqual(await run2(7314), fallback)
    })

    it('macOS任一外部程式失敗或無法啟動時退回os.freemem(), 不採用失敗者之輸出', async function() {
        for (let cmd of ['vm_stat', 'sysctl']) {
            for (let r of [new Error('Command failed'), 'throw']) {
                assert.deepEqual(await getMemUsage({ platform: 'darwin', execFile: createExecFile({ [cmd]: r }) }), fallback, cmd)
            }
        }
    })

    it('macOS外部程式一直沒有回呼時, 於時限後退回os.freemem(); 其後才失敗者不成為未處理之拒絕', async function() {
        let rejects = []
        let onReject = (err) => rejects.push(err)
        process.on('unhandledRejection', onReject)
        try {
            for (let cmd of ['vm_stat', 'sysctl']) {
                let cbs = []
                let execFile = (c, args, options, cb) => {
                    calls.push({ options })
                    if (c === cmd) {
                        cbs.push(cb)
                        return
                    }
                    createExecFile()(c, args, options, cb)
                }
                let t0 = performance.now()
                assert.deepEqual(await getMemUsage({ platform: 'darwin', execFile, timeout: 60 }), fallback)
                assert.ok(performance.now() - t0 >= 50)
                assert.ok(calls.every((c) => c.options.timeout === undefined || c.options.timeout === 60))
                cbs.forEach((cb) => cb(new Error('late'), '', ''))
            }
            await new Promise((resolve) => setImmediate(resolve))
            await new Promise((resolve) => setImmediate(resolve))
            assert.deepEqual(rejects, [])
        }
        finally {
            process.off('unhandledRejection', onReject)
        }
    })

    it('macOS完成後不殘留計時器, 含同步呼叫回呼者', async function() {
        await Promise.resolve() //mocha之測試逾時計時器於首次await後才建立, 先讓出一輪使其納入基準
        let n0 = countTimers()
        for (let execFile of [createExecFile(), createExecFile({}, (fn) => fn()), createExecFile({ 'sysctl': new Error('denied') }, (fn) => fn())]) {
            await getMemUsage({ platform: 'darwin', execFile })
            assert.ok(countTimers() <= n0, `timers ${n0} -> ${countTimers()}`)
        }
    })

    it('macOS一個外部程式失敗而另一個沒有回呼時, 不等到時限即退回, 不殘留計時器', async function() {
        this.timeout(5000)
        await Promise.resolve()
        let n0 = countTimers()
        for (let [bad, hang] of [['vm_stat', 'sysctl'], ['sysctl', 'vm_stat']]) {
            let execFile = createExecFile({ [bad]: new Error('denied'), [hang]: 'hang' })
            assert.deepEqual(await getMemUsage({ platform: 'darwin', execFile, timeout: 2147483647 }), fallback)
            assert.ok(countTimers() <= n0, `timers ${n0} -> ${countTimers()}`)
        }
    })

    it('timeout: 整數與數字字串轉為數值採用, 其餘為10000', async function() {
        let run = async (timeout) => {
            calls = []
            await getMemUsage({ platform: 'darwin', execFile: createExecFile(), timeout })
            return calls.map((c) => c.options.timeout)
        }
        for (let v of [4321, '4321', 2147483647]) {
            assert.deepEqual(await run(v), [Number(v), Number(v)])
        }
        assert.deepEqual((await run(1)), [1, 1]) //1毫秒為有效值, 是否及時回應不論
        for (let v of [undefined, null, 0, -1, 1.5, NaN, Infinity, 2 ** 31, 'abc', true]) {
            assert.deepEqual(await run(v), [10000, 10000], String(v))
        }
    })

    it('platform、execFile未給或型別不合時, 用process.platform與child_process.execFile', async function() {
        cp.execFile = createExecFile()
        syncBuiltinESMExports()
        setPlatform('darwin')
        for (let v of [undefined, null, 0, {}, true]) {
            calls = []
            assert.equal((await getMemUsage({ platform: v, execFile: v })).used, used16k)
            assert.equal(calls.length, 2)
        }
        for (let opt of [undefined, null, [1], Object.create({ platform: 'linux' })]) {
            assert.equal((await getMemUsage(opt)).used, used16k)
        }
        assert.equal((await getMemUsage({ platform: '' })).used, used16k)
        setPlatform('linux')
        assert.deepEqual(await getMemUsage(), fallback)
    })

    it('各鍵於呼叫當下依序只讀一次, debug最後; debug為true時提示改用預設之鍵', async function() {
        setPlatform('linux')
        let reads = []
        let msgs = []
        let vs = { platform: 1, timeout: 0, execFile: 1, debug: true }
        let opt = { funLog: (msg) => msgs.push(msg) }
        for (let k of ['debug', 'execFile', 'timeout', 'platform']) {
            Object.defineProperty(opt, k, {
                enumerable: true,
                get() {
                    reads.push(k)
                    return vs[k]
                },
            })
        }
        let pm = getMemUsage(opt)
        let want = ['platform', 'timeout', 'execFile', 'debug']
        assert.deepEqual(reads, want) //尚未等待即已讀畢
        await pm
        assert.deepEqual(reads, want)
        assert.deepEqual(msgs, [
            '[w-sysmonitor getMemUsage] invalid opt.platform: must be a non-empty string, using default process.platform',
            '[w-sysmonitor getMemUsage] invalid opt.timeout: must be an integer from 1 to 2147483647, using default 10000',
            '[w-sysmonitor getMemUsage] invalid opt.execFile: must be a function, using default child_process.execFile',
        ])
    })

    it('實跑本機: 總量同os.totalmem(), 已用量加可用量等於總量', async function() {
        os.totalmem = realTotalmem
        os.freemem = realFreemem
        let r = await getMemUsage()
        assert.deepEqual(Object.keys(r), ['total', 'free', 'used', 'usedRatio'])
        assert.equal(r.total, os.totalmem())
        assert.equal(r.used + r.free, r.total)
        assert.ok(r.free > 0 && r.usedRatio > 0 && r.usedRatio < 1)
    })

})
