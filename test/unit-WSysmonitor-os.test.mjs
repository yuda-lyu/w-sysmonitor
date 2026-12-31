import assert from 'assert/strict'
import fs from 'fs'
import os from 'os'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import wsm from '../src/WSysmonitor.mjs'
import getDisksInfo from '../src/getDisksInfo.mjs'
import getDiskIo from '../src/getDiskIo.mjs'
import createCpuSampler from '../src/createCpuSampler.mjs'
import getMemUsage from '../src/getMemUsage.mjs'
import startSysSampler from '../src/startSysSampler.mjs'


//WSysmonitor之CPU與記憶體欄位取自os.cpus()與getMemUsage; 各公開函數掛於主函數之屬性
//以替身取代os.cpus、os.totalmem、os.freemem、child_process.execFile與fs.promises.statfs, 不啟動外部程式
//
//測試資料來源:
//  [合成] vm_stat與sysctl之輸出同unit-getMemUsage.test.mjs, 只留計算所需之列


describe('WSysmonitor: CPU與記憶體', function() {

    let realCpus = os.cpus
    let realTotalmem = os.totalmem
    let realFreemem = os.freemem
    let realExecFile = cp.execFile
    let realStatfs = fs.promises.statfs
    let realLog = console.log
    let platformDesc = Object.getOwnPropertyDescriptor(process, 'platform')
    let logs = []

    function createCpu(user, idle, irq = 0) {
        return { model: 'Test CPU', speed: 1, times: { user, nice: 1, sys: 2, idle, irq } }
    }

    //run, 取樣開始時os.cpus()為a, 取樣結束時為b(未給者同a); 為Error者拋出. 開始之讀取於呼叫當下即完成
    function run(a, b = a) {
        let set = (v) => {
            os.cpus = () => {
                if (v instanceof Error) {
                    throw v
                }
                return v
            }
        }
        set(a)
        let pm = wsm({ timeCpuUsage: 1 })
        set(b)
        return pm
    }

    beforeEach(function() {
        logs = []
        console.log = (...a) => logs.push(a)
        fs.promises.statfs = async () => ({ bsize: 4096, blocks: 1000, bavail: 600 })
        Object.defineProperty(process, 'platform', { ...platformDesc, value: 'win32' })
        os.totalmem = () => 16 * 1024 ** 3
        os.freemem = () => 5 * 1024 ** 3
    })

    afterEach(function() {
        os.cpus = realCpus
        os.totalmem = realTotalmem
        os.freemem = realFreemem
        cp.execFile = realExecFile
        syncBuiltinESMExports()
        fs.promises.statfs = realStatfs
        console.log = realLog
        Object.defineProperty(process, 'platform', platformDesc)
    })

    it('cpuInfo為取樣開始時全部核心累計時間之加總與每核心平均; cpuCount為核心數; cpuModel為首個核心之型號', async function() {
        let r = await run([createCpu(100, 800, 5), createCpu(300, 600)], [createCpu(200, 900, 5), createCpu(400, 800)])
        assert.deepEqual(r.cpuInfo, { totalIdle: 1400, totalTick: 1811, avgIdle: 700, avgTotal: 905.5 })
        assert.equal(r.cpuCount, 2)
        assert.equal(r.cpuModel, 'Test CPU')
        assert.equal(r.cpuUsedPercentage, 40) //總增量500, 閒置增量300
        assert.deepEqual(logs, [])
    })

    it('cpuUsedPercentage為百分比, 四捨五入至兩位小數', async function() {
        for (let [busy, idle, want] of [[1, 2, 33.33], [2, 1, 66.67], [0, 7, 0], [7, 0, 100], [1, 7999, 0.01]]) {
            let r = await run([createCpu(10, 10)], [createCpu(10 + busy, 10 + idle)])
            assert.equal(r.cpuUsedPercentage, want)
        }
    })

    it('累計時間倒退時cpuUsedPercentage仍以兩次之差計算, 不夾於0至100', async function() {
        for (let [busy, idle, want] of [[-1, -2, 33.33], [3, -1, 150], [-1, 3, -50]]) {
            let r = await run([createCpu(10, 10)], [createCpu(10 + busy, 10 + idle)])
            assert.equal(r.cpuUsedPercentage, want)
        }
    })

    it('取樣結束時os.cpus()拋錯者只有cpuUsedPercentage為空字串, 並記錄', async function() {
        let err = new Error('no cpus')
        let r = await run([createCpu(10, 20)], err)
        assert.equal(r.cpuUsedPercentage, '')
        assert.deepEqual(r.cpuInfo, { totalIdle: 20, totalTick: 33, avgIdle: 20, avgTotal: 33 })
        assert.deepEqual([r.cpuCount, r.cpuModel], [1, 'Test CPU'])
        assert.deepEqual(logs, [['catch cpu.usage', err]])
    })

    it('總時間差為0時cpuUsedPercentage為空字串, 其餘CPU欄位照常', async function() {
        let r = await run([createCpu(10, 20)])
        assert.equal(r.cpuUsedPercentage, '')
        assert.deepEqual(r.cpuInfo, { totalIdle: 20, totalTick: 33, avgIdle: 20, avgTotal: 33 })
        assert.equal(r.cpuCount, 1)
        assert.deepEqual(logs, [])
    })

    it('取不到核心時cpuCount為0, cpuModel與cpuUsedPercentage為空字串', async function() {
        let r = await run([])
        assert.deepEqual(r.cpuInfo, { totalIdle: 0, totalTick: 0, avgIdle: NaN, avgTotal: NaN })
        assert.equal(r.cpuCount, 0)
        assert.equal(r.cpuModel, '')
        assert.equal(r.cpuUsedPercentage, '')
        assert.deepEqual(logs, [])
    })

    it('os.cpus()拋錯時CPU欄位為空字串並記錄, 其他欄位照常', async function() {
        let err = new Error('no cpus')
        let r = await run(err)
        assert.deepEqual(r.cpuInfo, { totalIdle: '', totalTick: '', avgIdle: '', avgTotal: '' })
        assert.deepEqual([r.cpuCount, r.cpuModel, r.cpuUsedPercentage], ['', '', ''])
        assert.deepEqual(logs, [['catch cpu.usage', err]])
        assert.equal(r.diskCount, 26)
        assert.equal(r.memTotal, 16)
    })

    it('memInfo單位為MB(1024^2 byte), 百分比與MB皆兩位小數; memFree、memTotal、memUsed單位為GB', async function() {
        os.totalmem = () => 16968257536
        os.freemem = () => 5875097611
        let r = await wsm({ timeCpuUsage: 1 })
        assert.deepEqual(r.memInfo, {
            totalMemMb: 16182.19, //16182.1914...
            usedMemMb: 10579.26, //10579.2617...
            freeMemMb: 5602.93,
            usedMemPercentage: 65.38,
            freeMemPercentage: 34.62,
        })
        assert.equal(r.memFree, 5602.93 / 1024)
        assert.equal(r.memTotal, 16182.19 / 1024)
        assert.equal(r.memUsed, 10579.26 / 1024)
        assert.equal(r.memUsedPercentage, 65.38)
        assert.deepEqual(logs, [])
    })

    it('記憶體用盡時freeMemMb與freeMemPercentage為0', async function() {
        os.freemem = () => 0
        let r = await wsm({ timeCpuUsage: 1 })
        assert.deepEqual(r.memInfo, { totalMemMb: 16384, usedMemMb: 16384, freeMemMb: 0, usedMemPercentage: 100, freeMemPercentage: 0 })
        assert.deepEqual([r.memFree, r.memTotal, r.memUsed, r.memUsedPercentage], [0, 16, 16, 100])
    })

    it('取記憶體失敗時memInfo為空字串, 其他記憶體欄位為0, 並記錄', async function() {
        let err = new Error('no mem')
        os.totalmem = () => {
            throw err
        }
        let r = await wsm({ timeCpuUsage: 1 })
        assert.deepEqual([r.memInfo, r.memFree, r.memTotal, r.memUsed, r.memUsedPercentage], ['', 0, 0, 0, 0])
        assert.deepEqual(logs, [['catch mem.info', err]])
        assert.equal(r.diskCount, 26)
    })

    it('[合成] macOS之記憶體由vm_stat與sysctl計算, 失敗時以os.freemem()計', async function() {
        Object.defineProperty(process, 'platform', { ...platformDesc, value: 'darwin' })
        let bad = false
        cp.execFile = (cmd, args, options, cb) => {
            let out = {
                'df': 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s1s1 1000 400 600 40% /\n',
                'vm_stat': 'Mach Virtual Memory Statistics: (page size of 4096 bytes)\nPages wired down: 262144.\nPages purgeable: 262144.\nPages occupied by compressor: 524288.\n',
                'sysctl': 'vm.page_pageable_internal_count: 1048576\n',
            }[cmd]
            setImmediate(() => (bad && cmd !== 'df' ? cb(new Error('denied'), '', '') : cb(null, out, '')))
        }
        syncBuiltinESMExports()
        let r = await wsm({ timeCpuUsage: 1 })
        assert.deepEqual([r.memUsed, r.memFree, r.memUsedPercentage], [6, 10, 37.5]) //(4 - 1 + 1 + 2) GB
        bad = true
        r = await wsm({ timeCpuUsage: 1 })
        assert.deepEqual([r.memUsed, r.memFree, r.memUsedPercentage], [11, 5, 68.75])
        assert.equal(r.diskCount, 1)
        assert.deepEqual(logs, [])
    })

    it('各公開函數掛於主函數之屬性, 與深層匯入者為同一函數', function() {
        assert.equal(wsm.getDisksInfo, getDisksInfo)
        assert.equal(wsm.getDiskIo, getDiskIo)
        assert.equal(wsm.createCpuSampler, createCpuSampler)
        assert.equal(wsm.getMemUsage, getMemUsage)
        assert.equal(wsm.startSysSampler, startSysSampler)
        assert.deepEqual(Object.keys(wsm).sort(), ['createCpuSampler', 'getDiskIo', 'getDisksInfo', 'getMemUsage', 'startSysSampler'])
    })

})
