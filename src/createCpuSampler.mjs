import os from 'os'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import delay from 'wsemi/src/delay.mjs'
import { getCpuTimes, getCpuRatio } from './_cpuTimes.mjs'


//毫秒類選項之有效範圍與說明: 大於0之整數, 上限為Node計時器之2147483647ms(超過會被改為1ms而立即觸發)
let msSpec = { use: 'timer', min: 1 }
let msDesc = 'an integer from 1 to 2147483647'


/**
 * 建立整機CPU使用率之取樣器，供不定時詢問目前使用率者使用，各次詢問依距上次取樣之間隔決定重用、取差或重新取窗
 *
 * 距上次取樣不足reuseMinGapMs者重用上次之值；介於reuseMinGapMs與reuseMaxAgeMs(皆含)者取自上次取樣起之平均使用率，不等待；其餘(首次、超過reuseMaxAgeMs、時鐘倒退、上次之值為null、自上次取樣起之累計時間未增加)等待windowMs，取該段時間之平均使用率。
 * 同時呼叫者各自計算其區間，互不影響。
 * 使用率為全部核心之合計，於容器內為主機之值。
 *
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer} [opt.windowMs=1000] 輸入重新取窗時之等待時間數字，單位ms，須為1至2147483647之整數(數字字串亦可)，非預期之輸入(含超過上限者)視為未給而用預設，預設1000
 * @param {Integer} [opt.reuseMinGapMs=300] 輸入重用上次之值之間隔上限(不含)數字，單位ms，有效值同windowMs，預設300
 * @param {Integer} [opt.reuseMaxAgeMs=10000] 輸入可自上次取樣起取差之間隔上限(含)數字，單位ms，有效值同windowMs，預設10000
 * @param {Function} [opt.cpus=os.cpus] 輸入取得各核心累計時間之函數，回傳格式同os.cpus()，供測試注入，非函數視為未給，預設os.cpus
 * @param {Function} [opt.sleep=setTimeout] 輸入等待函數，格式為(ms)=>Promise，供測試注入，非函數視為未給，預設以setTimeout等待
 * @param {Function} [opt.now=Date.now] 輸入取得目前時刻(ms)之函數，供測試注入，非函數視為未給，預設Date.now
 * @param {Boolean} [opt.debug=false] 輸入是否於opt出現非預期之輸入時輸出警告布林值，須恰為true才生效，同一鍵每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給或非函數則用console.warn，預設null
 * @returns {Object} 回傳取樣器物件，含函數sample，sample()回傳Promise，resolve回傳0至1之使用率數字，累計時間未增加而無從計算時為null，cpus或sleep拋錯時reject
 * @example
 *
 * import wsm from 'w-sysmonitor'
 *
 * let cpu = wsm.createCpuSampler()
 * let r1 = await cpu.sample() //首次等待1秒
 * let r2 = await cpu.sample() //距上次不足300毫秒，重用上次之值
 * console.log(r1, r2)
 * // => 0.1234 0.1234
 *
 */
function createCpuSampler(opt = {}) {

    //rd
    let rd = getOptReader('w-sysmonitor createCpuSampler', opt, { keys: ['windowMs', 'reuseMinGapMs', 'reuseMaxAgeMs', 'cpus', 'sleep', 'now'] })

    //windowMs, reuseMinGapMs, reuseMaxAgeMs
    let windowMs = rd.int('windowMs', 1000, msSpec, msDesc)
    let reuseMinGapMs = rd.int('reuseMinGapMs', 300, msSpec, msDesc)
    let reuseMaxAgeMs = rd.int('reuseMaxAgeMs', 10000, msSpec, msDesc)

    //cpus, sleep, now
    let cpus = rd('cpus', os.cpus, isfun, 'a function', 'os.cpus')
    let sleep = rd('sleep', delay, isfun, 'a function', 'setTimeout')
    let now = rd('now', Date.now, isfun, 'a function', 'Date.now')

    let last = null //最近完成之取樣: { t: 時刻, times: 累計時間, value: 使用率 }

    async function sample() {

        //gap, 距上次取樣之間隔; 首次取樣或時鐘倒退者為負, 不重用亦不取差
        let t = now()
        let gap = last === null ? -1 : t - last.t

        //重用, 上次為null者沒有可重用之值, 且間隔過短不足以取差, 故重新取窗
        if (gap >= 0 && gap < reuseMinGapMs && last.value !== null) {
            return last.value
        }

        //取差
        let begin = getCpuTimes(cpus())
        if (gap >= reuseMinGapMs && gap <= reuseMaxAgeMs) {
            let value = getCpuRatio(last.times, begin)
            if (value !== null) {
                last = { t, times: begin, value }
                return value
            }
        }

        //取窗, 起點為區域變數, 同時呼叫者不共用
        await sleep(windowMs)
        let end = getCpuTimes(cpus())
        let value = getCpuRatio(begin, end)
        last = { t: now(), times: end, value }
        return value
    }

    return { sample }
}


export default createCpuSampler
