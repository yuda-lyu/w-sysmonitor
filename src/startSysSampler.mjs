import os from 'os'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import getTrace from 'wsemi/src/getTrace.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import getMemUsage from './getMemUsage.mjs'
import { getCpuTimes, getCpuRatio } from './_cpuTimes.mjs'


//毫秒類選項之有效範圍與說明: 大於0之整數, 上限為Node計時器之2147483647ms(超過會被改為1ms而立即觸發)
let msSpec = { use: 'timer', min: 1 }
let msDesc = 'an integer from 1 to 2147483647'


//callOnSample, 呼叫使用端之函數, 其拋錯與回傳之拒絕皆不影響取樣, 不等待其完成
function callOnSample(onSample, s) {
    try {
        Promise.resolve(onSample(s)).catch(() => {})
    }
    catch (err) {}
}


/**
 * 開始定時取樣整機之CPU使用率與記憶體用量，直至呼叫stop
 *
 * 第一筆於開始後interval毫秒取得，各筆之CPU使用率為自上一筆(第一筆為自開始)起之平均。前一筆未完成時該次略過不另起，下一筆之CPU使用率即含略過之期間；取樣失敗者該筆不列入。
 * 取樣期間計時器使行程不會自行結束，用畢須呼叫stop。
 * 未給keep為false時全部樣本留於記憶體，長時間取樣者宜給onSample並以keep為false不保留。
 * CPU與記憶體之範圍與限制同createCpuSampler與getMemUsage，於容器內為主機之值；macOS每筆各執行一次vm_stat與sysctl。
 *
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer} [opt.interval=1000] 輸入取樣間隔數字，單位ms，須為1至2147483647之整數(數字字串亦可)，非預期之輸入(含超過上限者)視為未給而用預設，預設1000
 * @param {Function} [opt.onSample=null] 輸入每取得一筆樣本時呼叫之函數，格式為(sample)=>{}，傳入者為複本，不等待其完成，拋錯或回傳之Promise拒絕皆不影響取樣，預設null
 * @param {Boolean} [opt.keep=true] 輸入是否保留全部樣本供stop回傳布林值，給false時stop回傳空陣列，非布林值視為未給，預設true
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(ev)=>{}，ev為凍結物件，type為'start'(開始，含interval)、'sample'(取得一筆，含該筆樣本之各欄位)、'skip'(前一筆未完成而略過)、'fail'(取樣失敗，含msg)、'stop'(停止，含所保留之樣本數n)，停止後不再呼叫，拋錯或回傳之Promise拒絕皆不影響取樣，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt出現非預期之輸入時輸出警告布林值，須恰為true才生效，同一鍵每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給或非函數則用console.warn，預設null
 * @returns {Object} 回傳取樣物件，含函數stop，stop()停止取樣並回傳全部樣本陣列，未完成之一筆捨棄，重複呼叫回傳相同內容；各樣本含t(時刻，自1970年起之ms)、cpuRatio(0至1，累計時間未增加而無從計算時為null)、memUsed與memTotal(單位皆為byte)
 * @example
 *
 * import wsm from 'w-sysmonitor'
 *
 * let sampler = wsm.startSysSampler({ interval: 500 })
 * await new Promise((resolve) => setTimeout(resolve, 1800)) //執行待量測之工作
 * let samples = sampler.stop()
 * console.log(samples)
 * // => [
 * //   { t: 1767160800500, cpuRatio: 0.25, memUsed: 11093159936, memTotal: 16968257536 },
 * //   { t: 1767160801000, cpuRatio: 0.21, memUsed: 11094200320, memTotal: 16968257536 },
 * //   { t: 1767160801500, cpuRatio: 0.23, memUsed: 11093831680, memTotal: 16968257536 }
 * // ]
 *
 */
function startSysSampler(opt = {}) {

    //rd
    let rd = getOptReader('w-sysmonitor startSysSampler', opt, { keys: ['interval', 'onSample', 'keep', 'onTrace'] })

    //interval, onSample, keep, trace
    let interval = rd.int('interval', 1000, msSpec, msDesc)
    let onSample = rd('onSample', null, isfun, 'a function', 'null')
    let keep = rd('keep', true, isbol, 'a boolean', 'true')
    let trace = getTrace({ onTrace: rd('onTrace', null, isfun, 'a function', 'null') })

    let samples = []
    let stopped = false
    let busy = false
    let last = getCpuTimes(os.cpus()) //上一筆之累計時間

    async function take() {
        let t = Date.now()
        let times = getCpuTimes(os.cpus())
        let cpuRatio = getCpuRatio(last, times)
        last = times
        let { used, total } = await getMemUsage()
        return { t, cpuRatio, memUsed: used, memTotal: total }
    }

    async function tick() {
        if (busy) {
            if (trace) {
                trace('skip')
            }
            return
        }
        busy = true
        try {
            let s = await take()
            if (stopped) {
                return //停止時未完成者捨棄, 使stop之回傳內容固定
            }
            if (keep) {
                samples.push(s)
            }
            if (trace) {
                trace('sample', s)
            }
            if (onSample) {
                callOnSample(onSample, { ...s })
            }
        }
        catch (err) {
            if (trace) { //只於讀取累計時間與總量時同步拋錯, 尚未停止
                trace('fail', { msg: String(err) })
            }
        }
        finally {
            busy = false
        }
    }

    if (trace) {
        trace('start', { interval })
    }
    let timer = setInterval(tick, interval)

    function stop() {
        if (!stopped) {
            stopped = true
            clearInterval(timer)
            if (trace) {
                trace('stop', { n: samples.length })
            }
        }
        return samples.map((s) => ({ ...s }))
    }

    return { stop }
}


export default startSysSampler
