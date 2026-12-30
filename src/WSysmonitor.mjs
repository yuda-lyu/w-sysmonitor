import v8 from 'v8'
import os from 'node:os'
// import process from 'node:process'
import osu from 'node-os-utils'
import get from 'lodash-es/get.js'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import getDisksInfo from './getDisksInfo.mjs'


let cv = 1024 * 1024 * 1024 //byte -> g


//毫秒類選項之有效範圍與說明: 大於0之整數, 上限為Node計時器之2147483647ms(超過會被改為1ms而立即觸發)
let msSpec = { use: 'timer', min: 1 }
let msDesc = 'an integer from 1 to 2147483647'


//macOS之卷宗裝置名: '/dev/disk3s1', 開機快照'/dev/disk3s1s1', 本機快照'<快照名>@/dev/disk3s1'; 擷取者為碟號, 各APFS容器有各自之碟號; 其後另有文字者不是卷宗裝置名
let regMacVolume = /^(?:.+@)?\/dev\/disk(\d+)s\d+(?:s\d+)?$/


let lastDiskErrMsg = null //磁碟資訊上次記錄之錯誤訊息(尚無者為null, 空字串亦為訊息), 同一錯誤持續發生時只記錄一次, 避免輪詢時洗版; 程序內共用不分呼叫設定, 任一次查詢成功即重置


//getDiskKey, 取得一列磁碟所屬實體之鍵, 供加總時去重; 回傳空字串代表無從判定是否為同一實體, 該列照計
function getDiskKey(v) {
    let m = v.display.match(regMacVolume)
    if (m) {
        return `apfs:${m[1]}:${v.total}:${v.free}` //同容器之卷宗共用空間, df所列總量與可用量皆為整個容器者; 同碟號而容量不同者為各自獨立之分割區
    }
    if (v.display.startsWith('/dev/') && v.display !== '/dev/fuse') { //'/dev/fuse'為未命名之FUSE掛載共用之來源名, 非同一磁碟
        return v.display
    }
    return ''
}


//sumDisks, 加總各磁碟之total、free、used: 同一實體(重複掛載、bind mount、同一APFS容器之卷宗)只計一次
function sumDisks(disks) {
    let gs = new Map()
    disks.forEach((v, k) => {
        let key = getDiskKey(v) || `${k}` //無從判定者以列號為鍵, 各自成組
        let g = gs.get(key)
        if (!g || v.total > g.total) {
            gs.set(key, { total: v.total, free: v.free, used: v.used }) //同一裝置各列容量不同(如目錄配額)時取總量最大者, 不受列序影響
        }
        else if (key.startsWith('apfs:')) {
            g.used = Math.max(0, g.total - g.free) //各卷宗之used只含該卷宗, 容器之已用量為總量減可用量; 可用量多於總量時為0
        }
        else if (v.total === g.total) {
            g.free = Math.min(g.free, v.free) //總量相同而用量不同(查詢期間有寫入), 取較保守之值, 不受列序影響
            g.used = Math.max(g.used, v.used)
        }
    })
    let r = { total: 0, free: 0, used: 0 }
    for (let g of gs.values()) {
        r.total += g.total
        r.free += g.free
        r.used += g.used
    }
    return r
}


/**
 * 系統資訊監控
 *
 * 磁碟資訊於Windows以fs.statfs取得(需Node.js>=18.15.0)，其他平台以df -kP取得，皆不依賴wmic，細節與限制見getDisksInfo。
 * disksInfo各磁碟之display於Windows為空字串，其他平台為檔案系統名稱；total、free、used單位為GB(1024^3 byte)。
 * disksInfo逐掛載點列出，diskCount為其列數；diskTotal、diskFree、diskUsed、diskUsedPercentage以實體為單位加總，同一裝置(/dev/…)重複掛載或bind mount者只計一次(各列容量不同時取總量最大者)，macOS同一APFS容器之各卷宗(碟號、總量、可用量皆相同)只計一次，兩列以上時已用量以總量減可用量計(不小於0)，只有一列時照df；來源非裝置路徑者(如tmpfs、overlay、網路磁碟、ZFS)與Windows各磁碟代號無從判定是否為同一實體，逐列計入。
 * 磁碟查詢逾時預設為Windows每個磁碟代號3秒、其他平台df 10秒，可由opt.timeoutDiskDrive、opt.timeoutDisk調整；查詢失敗時disksInfo為''且磁碟數值皆為0，同一錯誤持續發生時只記錄一次(依程序內上次記錄之訊息判斷，不分呼叫設定，任一次查詢成功即重置)。
 *
 * @class
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer} [opt.timeCpuUsage=200] 輸入偵測CPU使用率時取樣時間數字，單位ms，須為1至2147483647之整數(數字字串亦可)，非預期之輸入(含超過上限者)視為未給而用預設，預設200
 * @param {Integer} [opt.timeoutDisk=10000] 輸入非Windows平台執行df取得磁碟資訊之逾時時間數字，單位ms，Windows不適用，須為1至2147483647之整數(數字字串亦可)，非預期之輸入(含超過上限者)視為未給而用預設，預設10000
 * @param {Integer} [opt.timeoutDiskDrive=3000] 輸入Windows平台查詢單一磁碟代號之逾時時間數字，單位ms，逾時之磁碟略過，其他平台不適用，須為1至2147483647之整數(數字字串亦可)，非預期之輸入(含超過上限者)視為未給而用預設，預設3000
 * @param {Boolean} [opt.debug=false] 輸入是否於opt出現非預期之輸入時輸出警告布林值，須恰為true才生效，同一鍵每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給或非函數則用console.warn，預設null
 * @returns {Object} 回傳系統資訊物件
 * @example
 *
 * import wsm from 'w-sysmonitor'
 *
 * wsm()
 *     .then((r) => {
 *         console.log(r)
 *         // => {
 *         //   cpuInfo: {
 *         //     totalIdle: 619133495,
 *         //     totalTick: 725060735,
 *         //     avgIdle: 77391686.875,
 *         //     avgTotal: 90632591.875
 *         //   },
 *         //   cpuCount: 8,
 *         //   cpuUsedPercentage: 3.87,
 *         //   cpuModel: 'Intel(R) Core(TM) i7-10510U CPU @ 1.80GHz',
 *         //   disksInfo: [
 *         //     {
 *         //       name: 'C:',
 *         //       display: '',
 *         //       total: 292.30057525634766,
 *         //       free: 105.25997543334961,
 *         //       used: 187.04059982299805,
 *         //       usedPercentage: 63.9891316186988
 *         //     },
 *         //     {
 *         //       name: 'D:',
 *         //       display: '',
 *         //       total: 660.8984336853027,
 *         //       free: 124.43569946289062,
 *         //       used: 536.4627342224121,
 *         //       usedPercentage: 81.17173636363275
 *         //     },
 *         //     {
 *         //       name: 'G:',
 *         //       display: '',
 *         //       total: 102,
 *         //       free: 83.06204223632812,
 *         //       used: 18.937957763671875,
 *         //       usedPercentage: 18.566625258501837
 *         //     }
 *         //   ],
 *         //   diskCount: 3,
 *         //   diskTotal: 1055.1990089416504,
 *         //   diskFree: 312.75771713256836,
 *         //   diskUsed: 742.441291809082,
 *         //   diskUsedPercentage: 70.36030981053896,
 *         //   memInfo: {
 *         //     totalMemMb: 16182.2,
 *         //     usedMemMb: 10579.27,
 *         //     freeMemMb: 5602.93,
 *         //     usedMemPercentage: 65.38,
 *         //     freeMemPercentage: 34.62
 *         //   },
 *         //   memFree: 5.471611328125,
 *         //   memTotal: 15.8029296875,
 *         //   memUsed: 10.331318359375,
 *         //   memUsedPercentage: 65.38,
 *         //   heapInfo: {
 *         //     total_heap_size: 7385088,
 *         //     total_heap_size_executable: 524288,
 *         //     total_physical_size: 7385088,
 *         //     total_available_size: 4339566408,
 *         //     used_heap_size: 5561400,
 *         //     heap_size_limit: 4345298944,
 *         //     malloced_memory: 262256,
 *         //     peak_malloced_memory: 7010040,
 *         //     does_zap_garbage: 0,
 *         //     number_of_native_contexts: 2,
 *         //     number_of_detached_contexts: 0,
 *         //     total_global_handles_size: 8192,
 *         //     used_global_handles_size: 5856,
 *         //     external_memory: 666592
 *         //   },
 *         //   heapTotal: 4.046875,
 *         //   heapFree: 4.041536159813404,
 *         //   heapUsed: 0.005338840186595917,
 *         //   heapUsedPercentage: 0.1319250084718682,
 *         //   netsInfo: {
 *         //     'Wi-Fi': [ [Object], [Object] ],
 *         //   },
 *         //   osPlatform: 'win32',
 *         //   osUptime: 153059,
 *         //   osHostname: 'DESKTOP-6R7USAO',
 *         //   osType: 'Windows_NT',
 *         //   osArch: 'x64',
 *         //   osMachine: 'x86_64',
 *         //   userInfo: {
 *         //     uid: -1,
 *         //     gid: -1,
 *         //     username: 'username',
 *         //     homedir: 'C:\\Users\\username',
 *         //     shell: null
 *         //   }
 *         // }
 *     })
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
async function WSysmonitor(opt = {}) {

    //rd, 於第一個await之前讀畢全部鍵, 呼叫後改動opt不影響本次呼叫
    let rd = getOptReader('w-sysmonitor WSysmonitor', opt, { keys: ['timeCpuUsage', 'timeoutDisk', 'timeoutDiskDrive'] })

    //timeCpuUsage, timeoutDisk, timeoutDiskDrive
    let timeCpuUsage = rd.int('timeCpuUsage', 200, msSpec, msDesc)
    let timeoutDisk = rd.int('timeoutDisk', 10000, msSpec, msDesc)
    let timeoutDiskDrive = rd.int('timeoutDiskDrive', 3000, msSpec, msDesc)

    // let cpuUsage = process.cpuUsage()

    //cpu
    let cpu = ''
    try {
        cpu = osu.cpu
    }
    catch (err) {}

    //cpuInfo
    let cpuInfo = {
        totalIdle: '',
        totalTick: '',
        avgIdle: '',
        avgTotal: '',
    }
    try {
        cpuInfo = cpu.average()
    }
    catch (err) {}
    //   cpuInfo: {
    //     totalIdle: 619133495,
    //     totalTick: 725060735,
    //     avgIdle: 77391686.875,
    //     avgTotal: 90632591.875
    //   },

    //cpuCount
    let cpuCount = ''
    try {
        cpuCount = cpu.count()
    }
    catch (err) {}
    //   cpuCount: 8,

    //cpuUsedPercentage
    let cpuUsedPercentage = ''
    await cpu.usage(timeCpuUsage) //interval是等待回應ms, 故得要考慮呼叫頻率再設定
        .then((r) => {
            cpuUsedPercentage = r
        })
        .catch((err) => {
            console.log('catch cpu.usage', err)
        })
    //   cpuUsedPercentage: 3.87,

    // let cpuLoadavg = cpu.loadavg()
    // let cpuLoadavgTime = cpu.loadavgTime(1)
    // let cpuLoadavg = os.loadavg() //windows無效

    //cpuModel
    let cpuModel = ''
    try {
        cpuModel = cpu.model()
    }
    catch (err) {}
    //   cpuModel: 'Intel(R) Core(TM) i7-10510U CPU @ 1.80GHz',

    //disksInfo, diskCount, diskTotal, diskFree, diskUsed, diskUsedPercentage
    let disksInfo = ''
    let diskCount = 0
    let diskTotal = 0
    let diskFree = 0
    let diskUsed = 0
    let diskUsedPercentage = 0
    await getDisksInfo({ //Windows用fs.statfs, 其他平台用df, 不依賴wmic
        timeout: timeoutDisk,
        timeoutDrive: timeoutDiskDrive,
    })
        .then((r) => {
            lastDiskErrMsg = null
            disksInfo = r.map((v, k) => {
            // console.log(k, v)
            // 0 {
            //   name: 'C:',
            //   display: '',
            //   total: 204936835072,
            //   free: 34902945792,
            //   used: 170033889280
            // }
                return {
                    name: v.name,
                    display: v.display,
                    total: v.total / cv, //g
                    free: v.free / cv, //g
                    used: v.used / cv, //g
                    usedPercentage: v.total > 0 ? v.used / v.total * 100 : 0,
                }
            })
            diskCount = disksInfo.length
            let s = sumDisks(disksInfo)
            diskTotal = s.total
            diskFree = s.free
            diskUsed = s.used
            diskUsedPercentage = diskTotal > 0 ? diskUsed / diskTotal * 100 : 0
        })
        .catch((err) => {
            let msg = String(get(err, 'message', err))
            if (msg !== lastDiskErrMsg) {
                lastDiskErrMsg = msg
                console.log('catch getDisksInfo', err)
            }
        })
    //   disksInfo: [
    //     {
    //       name: 'C:',
    //       display: '',
    //       total: 292.30057525634766,
    //       free: 105.25997543334961,
    //       used: 187.04059982299805,
    //       usedPercentage: 63.9891316186988
    //     },
    //     {
    //       name: 'D:',
    //       display: '',
    //       total: 660.8984336853027,
    //       free: 124.43569946289062,
    //       used: 536.4627342224121,
    //       usedPercentage: 81.17173636363275
    //     },
    //     {
    //       name: 'G:',
    //       display: '',
    //       total: 102,
    //       free: 83.06204223632812,
    //       used: 18.937957763671875,
    //       usedPercentage: 18.566625258501837
    //     }
    //   ],
    //   diskCount: 3,
    //   diskTotal: 1055.1990089416504,
    //   diskFree: 312.75771713256836,
    //   diskUsed: 742.441291809082,
    //   diskUsedPercentage: 70.36030981053896,

    //mem
    let mem = ''
    try {
        mem = osu.mem
    }
    catch (err) {}

    //memInfo, memFree, memTotal, memUsed, memUsedPercentage
    let memInfo = ''
    let memFree = 0
    // let memFreePercentage = 0
    let memTotal = 0
    let memUsed = 0
    let memUsedPercentage = 0
    await mem.info()
        .then((r) => {
            memInfo = r
            memFree = r.freeMemMb / 1024 //mb -> g
            memTotal = r.totalMemMb / 1024 //mb -> g
            memUsed = r.usedMemMb / 1024 //mb -> g
            // memFreePercentage = r.freeMemPercentage
            memUsedPercentage = r.usedMemPercentage
        })
        .catch((err) => {
            console.log('catch mem.info', err)
        })
    //   memInfo: {
    //     totalMemMb: 16182.2,
    //     usedMemMb: 10579.27,
    //     freeMemMb: 5602.93,
    //     usedMemPercentage: 65.38,
    //     freeMemPercentage: 34.62
    //   },
    //   memFree: 5.471611328125,
    //   memTotal: 15.8029296875,
    //   memUsed: 10.331318359375,
    //   memUsedPercentage: 65.38,

    //heapInfo
    let heapInfo = ''
    try {
        heapInfo = v8.getHeapStatistics()
        // total_heap_size: Number of bytes V8 has allocated for the heap. This can grow if usedHeap needs more.
        // used_heap_size: Number of bytes in used by application data
        // total_heap_size_executable: Number of bytes for compiled bytecode and JITed code
        // heap_size_limit: The absolute limit the heap cannot exceed (default limit or --max_old_space_size)
    }
    catch (err) {}
    //   heapInfo: {
    //     total_heap_size: 7385088,
    //     total_heap_size_executable: 524288,
    //     total_physical_size: 7385088, // total_physical_size: Committed size
    //     total_available_size: 4339566408,
    //     used_heap_size: 5561400,
    //     heap_size_limit: 4345298944,
    //     malloced_memory: 262256,
    //     peak_malloced_memory: 7010040,
    //     does_zap_garbage: 0,
    //     number_of_native_contexts: 2,
    //     number_of_detached_contexts: 0,
    //     total_global_handles_size: 8192,
    //     used_global_handles_size: 5856,
    //     external_memory: 666592
    //   },

    // heapTotal, heapFree, heapUsed, heapUsedPercentage
    let heapTotal = ''
    try {
        heapTotal = heapInfo.heap_size_limit / cv //g
    }
    catch (err) {}
    let heapFree = ''
    try {
        heapFree = heapInfo.total_available_size / cv //g
    }
    catch (err) {}
    let heapUsed = ''
    try {
        heapUsed = heapTotal - heapFree //g
    }
    catch (err) {}
    let heapUsedPercentage = ''
    try {
        heapUsedPercentage = heapUsed / heapTotal * 100
    }
    catch (err) {}
    //   heapTotal: 4.046875,
    //   heapFree: 4.041536159813404,
    //   heapUsed: 0.005338840186595917,
    //   heapUsedPercentage: 0.1319250084718682,

    //netsInfo
    let netsInfo = ''
    try {
        netsInfo = os.networkInterfaces()
    }
    catch (err) {}
    //   netsInfo: {
    //     'Wi-Fi': [ [Object], [Object] ],
    //   },

    // let os = osu.os

    // let osOos = ''
    // await os.oos()
    //     .then((r) => {
    //         osOos = r
    //     })
    //     .catch((err) => {
    //         console.log('catch os.oos', err)
    //     })

    //osPlatform, osUptime, osHostname, osType, osArch, osMachine
    let osPlatform = ''
    try {
        osPlatform = os.platform()
    }
    catch (err) {}
    let osUptime = ''
    try {
        osUptime = os.uptime()
    }
    catch (err) {}
    // let osIp = os.ip()
    let osHostname = ''
    try {
        osHostname = os.hostname()
    }
    catch (err) {}
    let osType = ''
    try {
        osType = os.type()
    }
    catch (err) {}
    let osArch = ''
    try {
        osArch = os.arch()
    }
    catch (err) {}
    let osMachine = ''
    try {
        osMachine = os.machine()
    }
    catch (err) {}
    //   osPlatform: 'win32',
    //   osUptime: 153059,
    //   osHostname: 'DESKTOP-6R7USAO',
    //   osType: 'Windows_NT',
    //   osArch: 'x64',
    //   osMachine: 'x86_64',

    // let drive = osu.drive

    // let driveInfo = ''
    // await drive.info()
    //     .then((r) => {
    //         driveInfo = r
    //     })
    //     .catch((err) => {
    //         console.log('catch drive.info', err)
    //     })

    // let netstat = osu.netstat

    // let netstatStats = ''
    // await netstat.stats()
    //     .then((r) => {
    //         netstatStats = r
    //     })
    //     .catch((err) => {
    //         console.log('catch netstat.stats', err)
    //     })
    // let netstatInOut = ''
    // await netstat.inOut()
    //     .then((r) => {
    //         netstatInOut = r
    //     })
    //     .catch((err) => {
    //         console.log('catch netstat.inOut', err)
    //     })

    //userInfo
    let userInfo = {
        uid: '',
        gid: '',
        username: '',
        homedir: '',
        shell: '',
    }
    try {
        userInfo = os.userInfo()
    }
    catch (err) {}
    //   userInfo: {
    //     uid: -1,
    //     gid: -1,
    //     username: 'username',
    //     homedir: 'C:\\Users\\username',
    //     shell: null
    //   }

    // let osCmd = osu.osCmd

    // let userName = ''
    // await osCmd.whoami()
    //     .then((r) => {
    //         userName = r
    //     })
    //     .catch((err) => {
    //         console.log('catch osCmd.whoami', err)
    //     })

    //rr
    let rr = {
        cpuInfo,
        cpuCount,
        // cpuUsage,
        // cpuLoadavg,
        cpuUsedPercentage,
        cpuModel,
        // cpuLoadavg,
        // cpuLoadavgTime,
        // driveInfo,
        disksInfo,
        diskCount,
        diskTotal,
        diskFree,
        diskUsed,
        diskUsedPercentage,
        memInfo,
        memFree,
        // memFreePercentage,
        memTotal,
        memUsed,
        memUsedPercentage,
        heapInfo,
        heapTotal,
        heapFree,
        heapUsed,
        heapUsedPercentage,
        netsInfo,
        // netstatStats,
        // netstatInOut,
        // osOos,
        osPlatform,
        osUptime,
        // osIp,
        osHostname,
        osType,
        osArch,
        osMachine,
        userInfo,
        // userName,
    }

    return rr
}


export default WSysmonitor
