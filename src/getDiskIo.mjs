import { execFile } from 'child_process'
import getOptReader from 'wsemi/src/getOptReader.mjs'


function runPowerShell(psScript, timeout) {
    let pm = new Promise((resolve, reject) => {
        execFile(
            'powershell.exe',
            ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
            { windowsHide: true, maxBuffer: 10 * 1024 * 1024, timeout, killSignal: 'SIGKILL' }, // 逾時由 execFile 結束子行程
            (err, stdout, stderr) => {
                // powershell 有時 stderr 會有雜訊，先保留給上層判斷
                if (err) {
                    if (err.killed) {
                        return reject(new Error('PowerShell timeout'))
                    }
                    return reject(new Error((stderr && String(stderr).trim()) || err.message))
                }
                resolve({ stdout, stderr })
            }
        )
    })

    // 子行程結束不了時 execFile 不回呼，故另計時拒絕，不使呼叫端一直等待
    let t = null
    let pmTimeout = new Promise((resolve, reject) => {
        t = setTimeout(() => {
            reject(new Error('PowerShell timeout'))
        }, timeout)
    })

    // 計時器於任一方完成後清除，回呼先於計時器建立(同步回呼)者亦同
    return Promise.race([pm, pmTimeout])
        .finally(() => {
            clearTimeout(t)
        })
}

function bpsToMBps(bps) {
    return Math.round((Number(bps || 0) / 1024 / 1024) * 100) / 100
}

/**
 * 取得各磁碟之讀寫速率，只支援Windows，經PowerShell之Get-Counter取樣約1秒
 *
 * 其他平台沒有powershell.exe，以訊息'spawn powershell.exe ENOENT'拒絕。
 * 每次呼叫各執行一個PowerShell，同時呼叫不共用結果。
 *
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer} [opt.timeout=10000] 輸入執行PowerShell之逾時時間數字，單位ms，逾時即結束子行程並以訊息'PowerShell timeout'拒絕，須為1至2147483647之整數(數字字串亦可)，非預期之輸入(含超過上限者)視為未給而用預設，預設10000
 * @param {Boolean} [opt.debug=false] 輸入是否於opt出現非預期之輸入時輸出警告布林值，須恰為true才生效，同一鍵每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給或非函數則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳物件，含physical(各實體磁碟)與logical(各磁碟代號)兩陣列，各物件含disk(計數器之執行個體名稱，'_total'為全部合計)、readBps與writeBps(每秒讀取與寫入之byte)、readMBps與writeMBps(每秒MB，1024^2 byte，兩位小數)，reject回傳錯誤訊息
 * @example
 *
 * import wsm from 'w-sysmonitor'
 *
 * let r = await wsm.getDiskIo()
 * console.log(r)
 * // => {
 * //   physical: [
 * //     { disk: '0 c:', readBps: 1048576, writeBps: 1572864, readMBps: 1, writeMBps: 1.5 },
 * //     { disk: '_total', readBps: 1048576, writeBps: 1572864, readMBps: 1, writeMBps: 1.5 }
 * //   ],
 * //   logical: [
 * //     { disk: 'c:', readBps: 1048576, writeBps: 1572864, readMBps: 1, writeMBps: 1.5 },
 * //     { disk: '_total', readBps: 1048576, writeBps: 1572864, readMBps: 1, writeMBps: 1.5 }
 * //   ]
 * // }
 *
 */
async function getDiskIo(opt = {}) {

    let rd = getOptReader('w-sysmonitor getDiskIo', opt, { keys: ['timeout'] })
    let timeout = rd.int('timeout', 10000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    let ps = `
    $ProgressPreference = 'SilentlyContinue'
    $ErrorActionPreference = 'Stop'

    try {

      $counters = @(
        '\\PhysicalDisk(*)\\Disk Read Bytes/sec',
        '\\PhysicalDisk(*)\\Disk Write Bytes/sec',
        '\\LogicalDisk(*)\\Disk Read Bytes/sec',
        '\\LogicalDisk(*)\\Disk Write Bytes/sec'
      )

      $r = Get-Counter -Counter $counters
      $samples = $r.CounterSamples | Select-Object Path, CookedValue

      $out = @{
        physical = @{}
        logical  = @{}
      }

      foreach ($s in $samples) {

        $p = [string]$s.Path
        $v = [double]$s.CookedValue

        # PhysicalDisk
        if ($p -match 'PhysicalDisk\\((.*?)\\)\\\\Disk\\s+(Read|Write)\\s+Bytes\\/sec$') {
          $inst = $matches[1].Trim()
          $rw = $matches[2]
          if (-not $out.physical.ContainsKey($inst)) { $out.physical[$inst] = @{ readBps = 0; writeBps = 0 } }
          if ($rw -eq 'Read')  { $out.physical[$inst].readBps  = $v }
          if ($rw -eq 'Write') { $out.physical[$inst].writeBps = $v }
          continue
        }

        # LogicalDisk
        if ($p -match 'LogicalDisk\\((.*?)\\)\\\\Disk\\s+(Read|Write)\\s+Bytes\\/sec$') {
          $inst = $matches[1].Trim()
          $rw = $matches[2]
          if (-not $out.logical.ContainsKey($inst)) { $out.logical[$inst] = @{ readBps = 0; writeBps = 0 } }
          if ($rw -eq 'Read')  { $out.logical[$inst].readBps  = $v }
          if ($rw -eq 'Write') { $out.logical[$inst].writeBps = $v }
          continue
        }

      }

      $out | ConvertTo-Json -Depth 6 -Compress
      exit 0

    } catch {
      # 把錯誤也輸出成 JSON，避免 stdout 空導致 JSON.parse 爆掉
      @{ error = ($_.Exception.Message) } | ConvertTo-Json -Depth 4 -Compress
      exit 0
    }
  `

    let { stdout, stderr } = await runPowerShell(ps, timeout)

    let out = String(stdout || '').trim()

    // 如果 stderr 有東西，先保留訊息（有些環境會輸出雜訊，但通常是錯誤）
    if (String(stderr || '').trim()) {
        // 你要更嚴格可直接 throw；我這裡先不 throw，因為有時 stderr 只是警告
        // throw new Error(String(stderr).trim())
    }

    if (!out) {
        throw new Error('PowerShell returned empty stdout (no JSON).')
    }

    let data = JSON.parse(out)
    if (data && data.error) {
        throw new Error(`PowerShell error: ${data.error}`)
    }

    let physical = Object.entries(data.physical || {}).map(([disk, v]) => ({
        disk,
        readBps: v.readBps,
        writeBps: v.writeBps,
        readMBps: bpsToMBps(v.readBps),
        writeMBps: bpsToMBps(v.writeBps),
    }))

    let logical = Object.entries(data.logical || {}).map(([disk, v]) => ({
        disk,
        readBps: v.readBps,
        writeBps: v.writeBps,
        readMBps: bpsToMBps(v.readBps),
        writeMBps: bpsToMBps(v.writeBps),
    }))

    return { physical, logical }
}


export default getDiskIo
