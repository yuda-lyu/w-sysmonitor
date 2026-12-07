# w-sysmonitor
A system monitor in nodejs.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-sysmonitor.svg?style=flat)](https://npmjs.org/package/w-sysmonitor) 
[![license](https://img.shields.io/npm/l/w-sysmonitor.svg?style=flat)](https://npmjs.org/package/w-sysmonitor) 
[![npm download](https://img.shields.io/npm/dt/w-sysmonitor.svg)](https://npmjs.org/package/w-sysmonitor) 
[![npm download](https://img.shields.io/npm/dm/w-sysmonitor.svg)](https://npmjs.org/package/w-sysmonitor) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-sysmonitor.svg)](https://www.jsdelivr.com/package/npm/w-sysmonitor)

## 定位
查詢主機CPU、記憶體、磁碟與網路介面等系統資訊

## 何時用 / 不適用
- 適用:伺服器健康檢查或管理頁面顯示 CPU、記憶體、磁碟與作業系統資訊(呼叫當下之快照)
- 適用:大量作業前檢查磁碟剩餘空間
- 適用:於沒有 `wmic` 之 Windows 查詢磁碟容量
- 不適用:依程序名稱查詢個別程序,請用 `w-process-status`(僅 Windows)
- 不適用:排程任務之狀態紀錄、逾時判定與告警,請用 `w-sysstate`
- 不適用:常駐監控、歷史趨勢或網路流量統計

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WSysmonitor | [opt], [opt.timeCpuUsage], [opt.timeoutDisk], [opt.timeoutDiskDrive] | 系統資訊監控 |
| getDisksInfo | [opt], [opt.timeout], [opt.timeoutDrive], [opt.platform], [opt.statfs], [opt.execFile] | 取得各磁碟容量資訊，Windows以fs.statfs逐一查詢A:至Z:磁碟代號(需Node.js>=18.15.0)，其他平台以df -kP取得，皆不依賴wmic |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-sysmonitor
```

#### Example for collection
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-sysmonitor/blob/master/g.mjs)]
```alias
import wsm from 'w-sysmonitor'

wsm()
    .then((r) => {
        console.log(r)
        // => {
        //   cpuInfo: {
        //     totalIdle: 619133495,
        //     totalTick: 725060735,
        //     avgIdle: 77391686.875,
        //     avgTotal: 90632591.875
        //   },
        //   cpuCount: 8,
        //   cpuUsedPercentage: 3.87,
        //   cpuModel: 'Intel(R) Core(TM) i7-10510U CPU @ 1.80GHz',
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
        //   heapInfo: {
        //     total_heap_size: 7385088,
        //     total_heap_size_executable: 524288,
        //     total_physical_size: 7385088,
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
        //   heapTotal: 4.046875,
        //   heapFree: 4.041536159813404,
        //   heapUsed: 0.005338840186595917,
        //   heapUsedPercentage: 0.1319250084718682,
        //   netsInfo: {
        //     'Wi-Fi': [ [Object], [Object] ],
        //   },
        //   osPlatform: 'win32',
        //   osUptime: 153059,
        //   osHostname: 'DESKTOP-6R7USAO',
        //   osType: 'Windows_NT',
        //   osArch: 'x64',
        //   osMachine: 'x86_64',
        //   userInfo: {
        //     uid: -1,
        //     gid: -1,
        //     username: 'username',
        //     homedir: 'C:\\Users\\username',
        //     shell: null
        //   }
        // }
    })
    .catch((err) => {
        console.log(err)
    })
```

## 用法
Windows 查詢磁碟容量須 Node.js 18.15 以上。

```alias
import wsm from 'w-sysmonitor'

let r = await wsm()
console.log('cpu', r.cpuUsedPercentage, '% /', r.cpuCount, 'cores')
console.log('mem', r.memUsedPercentage, '% of', r.memTotal.toFixed(1), 'GB')
console.log('disk', (r.disksInfo || []).map((v) => `${v.name} ${v.usedPercentage.toFixed(1)}%`))
// => 各項數值隨主機而異
```

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-sysmonitor/WSysmonitor.html).