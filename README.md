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
| WSysmonitor | [opt], [opt.timeCpuUsage], [opt.timeoutDisk], [opt.timeoutDiskDrive], [opt.debug], [opt.funLog] | 系統資訊監控 |
| getDisksInfo | [opt], [opt.timeout], [opt.timeoutDrive], [opt.platform], [opt.statfs], [opt.execFile], [opt.debug], [opt.funLog] | 取得各磁碟容量資訊，Windows以fs.statfs逐一查詢A:至Z:磁碟代號(需Node.js>=18.15.0)，其他平台以df -kP取得，皆不依賴wmic |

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

### 選項

| 選項 | 預設 | 說明 |
| --- | --- | --- |
| `timeCpuUsage` | 200 | CPU 使用率之取樣時間(毫秒),呼叫至少等待此時間 |
| `timeoutDisk` | 10000 | 非 Windows 平台執行 `df` 之逾時(毫秒) |
| `timeoutDiskDrive` | 3000 | Windows 查詢單一磁碟代號之逾時(毫秒),逾時之磁碟略過 |
| `debug` | `false` | 須恰為 `true` 才生效:選項值不合而改用預設時輸出警告,同一選項每個行程只警告一次 |
| `funLog` | `console.warn` | 接收警告之函數,格式為 `(msg) => {}` |

- 三個毫秒選項須為 1 至 2147483647 之整數,數字字串亦可;其他值(含超過上限者)改用預設,不報錯.
- `opt` 須為一般物件,只讀其自有屬性;於呼叫當下讀畢,其後改動 `opt` 不影響該次呼叫.

### 磁碟欄位
`disksInfo` 逐掛載點列出(Windows 為磁碟代號),`diskCount` 為其列數.`diskTotal`、`diskFree`、`diskUsed`、`diskUsedPercentage` 以實體為單位加總:

- 同一裝置(`/dev/…`)掛載多處或 bind mount 者只計一次.
- macOS 同一 APFS 容器之各卷宗(碟號、總量、可用量皆相同)只計一次;兩列以上時已用量以總量減可用量計(不小於 0),只有一列時照 `df`.
- 其他來源(`tmpfs`、`overlay`、網路磁碟、ZFS 等)與 Windows 各磁碟代號無從判定是否為同一實體,逐列計入.

須以其他方式加總者,自行由 `disksInfo` 計算.查詢失敗時 `disksInfo` 為空字串,各加總為 0.

## 已知限制
- Windows 以 `subst` 或網路磁碟對應,使同一磁碟出現於多個代號者,加總重複計入.
- 非 `/dev/` 之來源(如 NFS、`overlay`、ZFS 同一儲存池之各資料集)掛載多處者,加總重複計入.
- 同一裝置以不同名稱掛載者視為不同裝置;同一裝置各列之容量不同(如目錄配額)者,以總量最大之列計.
- macOS 同容器之卷宗於查詢當下所列之可用量不同者,分別計入.
- macOS 同一碟號之非 APFS 分割區,總量與可用量皆相同者視為同一容器而只計一次;`df` 不列檔案系統種類,無從分辨.
- 掛載點名稱含換行者只取得換行前之部分,結尾之 CR 會略去.
- 裝置名與掛載點以 UTF-8 解讀,非 UTF-8 之位元組顯示為 `U+FFFD`.

## Breaking changes

### 晚於 1.0.39

| 改前 | 改後 | 使用端須做之事 |
| --- | --- | --- |
| macOS 卷宗之裝置名(`/dev/diskNsM`、`/dev/diskNsMsK`)之後另有文字者,與同碟號、同容量之卷宗合併計入 | 不視為卷宗,各自計入 | 無 |
| 同一 APFS 容器有兩列以上而可用量大於總量時,`diskUsed`、`diskUsedPercentage` 為負數 | 為 0 | 無 |
| 磁碟查詢之錯誤訊息為空字串時不記錄 | 比照其他訊息記錄一次 | 無 |

### 晚於 1.0.38

| 改前 | 改後 | 使用端須做之事 |
| --- | --- | --- |
| `diskTotal`、`diskFree`、`diskUsed`、`diskUsedPercentage` 為 `disksInfo` 逐列之和,同一裝置掛載多處或同一 APFS 容器之卷宗重複計入 | 同一實體只計一次(見〈磁碟欄位〉);`disksInfo` 與 `diskCount` 不變 | 依使用率設定告警者重新核對門檻;要原本之值者自行加總 `disksInfo` |
| `timeoutDisk`、`timeoutDiskDrive` 超過 2147483647 者以 2147483647 計 | 改用預設(10000、3000) | 給 1 至 2147483647 之整數 |
| `timeoutDisk`、`timeoutDiskDrive` 非整數者四捨五入,`true`、單一元素之陣列、十六進位字串、BigInt 轉為數值採用(`true` 為 1 毫秒);Symbol 使磁碟查詢失敗 | 改用預設 | 給整數或十進位之數字字串 |
| `timeCpuUsage` 為數字字串者改用預設 200 | 採用該值 | 原本給了字串者,取樣時間會改變 |
| `timeCpuUsage` 為 0 或 `NaN` 者取樣 1000 毫秒,為負數、`Infinity`、非整數或超過 2147483647 者直接交給計時器 | 改用預設 200 | 要取樣 1 秒者明給 `1000` |
| `opt` 可為類別實例,或由原型繼承選項 | 只接受一般物件之自有屬性,否則視為未給 | 改以一般物件給,如 `{ ...opt }` |
| `src/getDisksInfo.mjs` 之 `platform` 非字串者執行 `df`,`statfs` 非函數者以 Node.js 版本不足拒絕 | 視為未給而用預設;`statfs` 給 `null` 仍為不可用 | 給字串與函數 |
| `src/getDiskIo.mjs`(未由主入口匯出)沒有時限 | 10 秒未完成即結束子行程,以 `PowerShell timeout` 拒絕 | 要更久者給 `{ timeout: 毫秒 }` |
| 相依套件不含 `wsemi` | 新增 `wsemi`,其 `engines` 為 Node.js 24 以上 | 較舊之 Node.js 安裝時 npm 會警告;設 `engine-strict` 者無法安裝 |

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-sysmonitor/WSysmonitor.html).