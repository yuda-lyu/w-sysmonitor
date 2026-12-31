import os from 'os'
import { execFile } from 'child_process'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import pmTimeout from 'wsemi/src/pmTimeout.mjs'


//毫秒類選項之有效範圍與說明: 大於0之整數(execFile之timeout須為整數), 上限為Node計時器之2147483647ms(超過會被改為1ms而立即逾時)
let msSpec = { use: 'timer', min: 1 }
let msDesc = 'an integer from 1 to 2147483647'


function runText(execFileFn, cmd, args, timeout) {
    return new Promise((resolve, reject) => {
        execFileFn(cmd, args, { timeout, killSignal: 'SIGKILL', windowsHide: true }, (err, stdout) => {
            if (err) {
                reject(err)
                return
            }
            resolve(String(stdout))
        })
    })
}


//parseNumber, 取正規式第1個擷取群組為數字, 不符者為NaN
function parseNumber(text, reg) {
    let m = text.match(reg)
    return m ? Number(m[1]) : NaN
}


//getMacUsed, 取得macOS之已用量(byte): (可換出之內部頁 - 可清除頁 + 固定頁 + 壓縮器占用頁) * 頁大小; 任一欄位缺漏時為NaN
async function getMacUsed(execFileFn, timeout) {
    let [vmStat, sysctl] = await pmTimeout(Promise.all([ //子行程結束不了時execFile不回呼, 故另計時
        runText(execFileFn, 'vm_stat', [], timeout),
        runText(execFileFn, 'sysctl', ['vm.page_pageable_internal_count'], timeout),
    ]), timeout)
    let pageSize = parseNumber(vmStat, /page size of ([1-9]\d*) bytes/)
    let purgeable = parseNumber(vmStat, /^Pages purgeable:\s*(\d+)\.?\s*$/m)
    let wired = parseNumber(vmStat, /^Pages wired down:\s*(\d+)\.?\s*$/m)
    let compressed = parseNumber(vmStat, /^Pages occupied by compressor:\s*(\d+)\.?\s*$/m)
    let pageable = parseNumber(sysctl, /^vm\.page_pageable_internal_count:\s*(\d+)\s*$/m)
    return (pageable - purgeable + wired + compressed) * pageSize
}


/**
 * 取得整機記憶體之總量、可用量、已用量與使用率
 *
 * Windows與Linux取os.totalmem()與os.freemem()，Linux之可用量即/proc/meminfo之MemAvailable(含可回收之快取)。
 * macOS之已用量由vm_stat與sysctl vm.page_pageable_internal_count計算，可用量為總量減已用量；兩者逾時、執行失敗、輸出缺少所需欄位，或算得之已用量不在0至總量之間時，改以os.freemem()為可用量(不含可回收之快取，故已用量較大)。
 * 不讀取cgroup之上限，於容器內為主機之值。
 *
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer} [opt.timeout=10000] 輸入macOS執行vm_stat與sysctl之逾時時間數字，單位ms，其他平台不適用，須為1至2147483647之整數(數字字串亦可)，非預期之輸入(含超過上限者)視為未給而用預設，預設10000
 * @param {String} [opt.platform=process.platform] 輸入平台字串，供測試注入，非字串或空字串視為未給，預設process.platform
 * @param {Function} [opt.execFile=child_process.execFile] 輸入執行外部程式之函數，供測試注入，只用於macOS(platform為'darwin')，非函數視為未給，預設child_process.execFile
 * @param {Boolean} [opt.debug=false] 輸入是否於opt出現非預期之輸入時輸出警告布林值，須恰為true才生效，同一鍵每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給或非函數則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳記憶體資訊物件，含total、free、used(單位皆為byte，used為總量減可用量，不小於0)與usedRatio(0至1，總量為0時為null)，reject回傳錯誤訊息
 * @example
 *
 * import wsm from 'w-sysmonitor'
 *
 * let r = await wsm.getMemUsage()
 * console.log(r)
 * // => { total: 16968257536, free: 5875097600, used: 11093159936, usedRatio: 0.6537595573677108 }
 *
 */
async function getMemUsage(opt = {}) {

    //rd
    let rd = getOptReader('w-sysmonitor getMemUsage', opt, { keys: ['platform', 'timeout', 'execFile'] })

    //platform, timeout, execFileFn
    let platform = rd('platform', process.platform, isestr, 'a non-empty string', 'process.platform')
    let timeout = rd.int('timeout', 10000, msSpec, msDesc)
    let execFileFn = rd('execFile', execFile, isfun, 'a function', 'child_process.execFile')

    //total, free
    let total = os.totalmem()
    let free = os.freemem()
    if (platform === 'darwin') {
        try {
            let macUsed = await getMacUsed(execFileFn, timeout)
            if (macUsed >= 0 && macUsed <= total) { //欄位缺漏者為NaN, 不成立
                free = total - macUsed
            }
        }
        catch (err) {} //逾時或執行失敗, 沿用os.freemem()
    }

    //used
    let used = Math.max(0, total - free)

    return {
        total,
        free,
        used,
        usedRatio: total > 0 ? used / total : null,
    }
}


export default getMemUsage
