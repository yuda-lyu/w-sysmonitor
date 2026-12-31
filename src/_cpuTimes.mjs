
//各核心累計時間之計算, 供WSysmonitor、createCpuSampler、startSysSampler共用


//getCpuTimes, 由os.cpus()之各核心累計時間(ms)得全部核心之閒置與總時間, 及其每核心平均
function getCpuTimes(cpus) {
    let totalIdle = 0
    let totalTick = 0
    for (let { times } of cpus) {
        for (let k in times) {
            totalTick += times[k]
        }
        totalIdle += times.idle
    }
    return {
        totalIdle,
        totalTick,
        avgIdle: totalIdle / cpus.length,
        avgTotal: totalTick / cpus.length,
    }
}


//getCpuRatio, 由前後兩次getCpuTimes之差得使用率0至1; 總時間差不大於0(未推進、累計倒退或取不到核心)時無從計算, 回傳null
function getCpuRatio(a, b) {
    let total = b.totalTick - a.totalTick
    if (!(total > 0)) {
        return null
    }
    let r = 1 - (b.totalIdle - a.totalIdle) / total
    return Math.min(1, Math.max(0, r)) //個別核心或種類之累計倒退時會超出0至1
}


//getCpuPercentage, 由前後兩次getCpuTimes之差得使用率百分比(兩位小數); 總時間差為0或取不到核心(平均為NaN)時回傳空字串
function getCpuPercentage(a, b) {
    let total = b.avgTotal - a.avgTotal
    if (!total) {
        return ''
    }
    return (10000 - Math.round(10000 * (b.avgIdle - a.avgIdle) / total)) / 100
}


export { getCpuTimes, getCpuRatio, getCpuPercentage }
