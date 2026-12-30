import assert from 'assert/strict'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import getDiskIo from '../src/getDiskIo.mjs'


//getDiskIo之逾時(規則帳本R-EXEC-1): 預設10000毫秒, 逾時結束子行程並以固定訊息拒絕
//以替身取代child_process.execFile, 除標明實跑者外不啟動PowerShell


describe('getDiskIo', function() {

    let realExecFile = cp.execFile
    let calls = []
    let out = JSON.stringify({
        physical: { '0 c:': { readBps: 1048576, writeBps: 1572864 } },
        logical: { 'c:': { readBps: 0, writeBps: 524288 } },
    })

    function stub(fn) {
        cp.execFile = (cmd, args, options, cb) => {
            calls.push({ cmd, args, options })
            return fn(cmd, args, options, cb)
        }
        syncBuiltinESMExports()
    }

    function countTimers() {
        return process.getActiveResourcesInfo().filter((v) => v === 'Timeout').length
    }

    beforeEach(function() {
        calls = []
    })

    afterEach(function() {
        cp.execFile = realExecFile
        syncBuiltinESMExports()
    })

    it('取得資料時回傳各磁碟之速率, 完成後不殘留計時器', async function() {
        stub((cmd, args, options, cb) => setImmediate(() => cb(null, out, '')))
        await Promise.resolve() //mocha之測試逾時計時器於首次await後才建立, 先讓出一輪使其納入基準
        let n0 = countTimers()
        let r = await getDiskIo()
        assert.deepEqual(r, {
            physical: [{ disk: '0 c:', readBps: 1048576, writeBps: 1572864, readMBps: 1, writeMBps: 1.5 }],
            logical: [{ disk: 'c:', readBps: 0, writeBps: 524288, readMBps: 0, writeMBps: 0.5 }],
        })
        assert.equal(calls[0].cmd, 'powershell.exe')
        assert.ok(calls[0].args.at(-1).includes('Get-Counter')) //末個引數為取樣之指令碼
        assert.deepEqual(calls[0].options, { windowsHide: true, maxBuffer: 10485760, timeout: 10000, killSignal: 'SIGKILL' })
        assert.ok(countTimers() <= n0, `timers ${n0} -> ${countTimers()}`)
    })

    it('execFile同步呼叫回呼時, 成功與失敗皆不殘留計時器', async function() {
        await Promise.resolve() //同上
        let n0 = countTimers()
        stub((cmd, args, options, cb) => cb(null, out, ''))
        assert.equal((await getDiskIo()).physical.length, 1)
        assert.ok(countTimers() <= n0, `timers ${n0} -> ${countTimers()}`)
        stub((cmd, args, options, cb) => cb(new Error('denied'), '', ''))
        await assert.rejects(getDiskIo(), (e) => e.message === 'denied')
        assert.ok(countTimers() <= n0, `timers ${n0} -> ${countTimers()}`)
    })

    it('timeout: 未給為10000, 整數與數字字串轉為數值採用, 其餘為10000; 逾時以SIGKILL結束子行程', async function() {
        stub((cmd, args, options, cb) => setImmediate(() => cb(null, out, '')))
        await getDiskIo()
        for (let timeout of [1, 4321, '4321', 2147483647]) {
            await getDiskIo({ timeout }).catch(() => {}) //1毫秒為有效值, 是否及時回應不論
        }
        for (let timeout of [null, 0, -1, 1.5, 'abc', true, NaN, Infinity, 2 ** 31]) {
            await getDiskIo({ timeout })
        }
        await getDiskIo(null)
        assert.deepEqual(calls.map((c) => c.options.timeout), [10000, 1, 4321, 4321, 2147483647, ...new Array(10).fill(10000)])
        assert.ok(calls.every((c) => c.options.killSignal === 'SIGKILL'))
    })

    it('逾時結束子行程並拒絕固定訊息', async function() {
        let child = null
        stub((cmd, args, options, cb) => {
            child = realExecFile(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], options, cb) //以不會自行結束之node代替PowerShell
            return child
        })
        let pm = getDiskIo({ timeout: 300 }) //execFile於此同步呼叫, child已有值
        let pmExit = new Promise((resolve) => child.once('exit', (code, signal) => resolve(signal)))
        let tEnd = setTimeout(() => child.kill('SIGTERM'), 10000) //未被逾時結束者於10秒後收尾, 不留下子行程
        try {
            await assert.rejects(pm, (err) => err instanceof Error && err.message === 'PowerShell timeout')
            assert.equal(await pmExit, 'SIGKILL')
        }
        finally {
            clearTimeout(tEnd)
        }
    })

    it('子行程結束不了而一直沒有回呼時, 仍於逾時後拒絕', async function() {
        stub(() => {})
        let t0 = performance.now()
        await assert.rejects(getDiskIo({ timeout: 60 }), (err) => err.message === 'PowerShell timeout')
        let ms = performance.now() - t0
        assert.ok(ms >= 50 && ms < 5000, `ms=${ms}`)
    })

    it('回呼先於計時到達時: 因逾時被結束者為固定訊息, 其他錯誤保留原訊息', async function() {
        let err = null
        let stderr = ''
        stub((cmd, args, options, cb) => setImmediate(() => cb(err, '', stderr)))
        err = Object.assign(new Error('Command failed: powershell.exe'), { code: null, killed: true, signal: 'SIGKILL' })
        await assert.rejects(getDiskIo(), (e) => e.message === 'PowerShell timeout')
        err = Object.assign(new Error('spawn powershell.exe ENOENT'), { code: 'ENOENT' })
        await assert.rejects(getDiskIo(), (e) => e.message === 'spawn powershell.exe ENOENT')
        err = Object.assign(new Error('Command failed: powershell.exe'), { code: 1, killed: false, signal: null })
        stderr = ' denied \n'
        await assert.rejects(getDiskIo(), (e) => e.message === 'denied')
    })

    it('呼叫後改動opt不影響本次呼叫', async function() {
        stub((cmd, args, options, cb) => setImmediate(() => cb(null, out, '')))
        let opt = { timeout: 1234 }
        let pm = getDiskIo(opt)
        opt.timeout = 4321
        await pm
        assert.deepEqual(calls.map((v) => v.options.timeout), [1234])
    })

    it('各鍵於呼叫當下依序只讀一次, debug最後; debug為true時提示改用預設', async function() {
        stub((cmd, args, options, cb) => setImmediate(() => cb(null, out, '')))
        let reads = []
        let msgs = []
        let pm = getDiskIo({
            get debug() {
                reads.push('debug')
                return true
            },
            get timeout() {
                reads.push('timeout')
                return 'abc'
            },
            funLog: (msg) => msgs.push(msg),
        })
        assert.deepEqual(reads, ['timeout', 'debug']) //尚未等待即已讀畢
        await pm
        assert.deepEqual(reads, ['timeout', 'debug'])
        assert.deepEqual(msgs, ['[w-sysmonitor getDiskIo] invalid opt.timeout: must be an integer from 1 to 2147483647, using default 10000'])
    })

    it('Windows實跑: 列出實體與邏輯磁碟, 速率為非負之有限數值', async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let r = await getDiskIo({ timeout: 60000 })
        assert.deepEqual(Object.keys(r), ['physical', 'logical'])
        for (let vs of [r.physical, r.logical]) {
            assert.ok(vs.length >= 1)
            for (let v of vs) {
                assert.ok(typeof v.disk === 'string' && v.disk !== '')
                for (let k of ['readBps', 'writeBps', 'readMBps', 'writeMBps']) {
                    assert.ok(Number.isFinite(v[k]) && v[k] >= 0, `${v.disk} ${k}=${v[k]}`)
                }
            }
        }
    })

})
