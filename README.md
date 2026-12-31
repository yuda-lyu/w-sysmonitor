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
- 適用:啟動工作前詢問整機 CPU 使用率與記憶體,或於一段工作期間定時取樣兩者
- 不適用:依程序名稱查詢個別程序,請用 `w-process-status`(僅 Windows)
- 不適用:排程任務之狀態紀錄、逾時判定與告警,請用 `w-sysstate`
- 不適用:常駐監控、歷史趨勢或網路流量統計

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WSysmonitor | [opt], [opt.timeCpuUsage], [opt.timeoutDisk], [opt.timeoutDiskDrive], [opt.debug], [opt.funLog] | 系統資訊監控 |
| createCpuSampler | [opt], [opt.windowMs], [opt.reuseMinGapMs], [opt.reuseMaxAgeMs], [opt.cpus], [opt.sleep], [opt.now], [opt.debug], [opt.funLog] | 建立整機CPU使用率之取樣器，供不定時詢問目前使用率者使用，各次詢問依距上次取樣之間隔決定重用、取差或重新取窗 |
| getDiskIo | [opt], [opt.timeout], [opt.debug], [opt.funLog] | 取得各磁碟之讀寫速率，只支援Windows，經PowerShell之Get-Counter取樣約1秒 |
| getDisksInfo | [opt], [opt.timeout], [opt.timeoutDrive], [opt.platform], [opt.statfs], [opt.execFile], [opt.debug], [opt.funLog] | 取得各磁碟容量資訊，Windows以fs.statfs逐一查詢A:至Z:磁碟代號(需Node.js>=18.15.0)，其他平台以df -kP取得，皆不依賴wmic |
| getMemUsage | [opt], [opt.timeout], [opt.platform], [opt.execFile], [opt.debug], [opt.funLog] | 取得整機記憶體之總量、可用量、已用量與使用率 |
| startSysSampler | [opt], [opt.interval], [opt.onSample], [opt.keep], [opt.onTrace], [opt.debug], [opt.funLog] | 開始定時取樣整機之CPU使用率與記憶體用量，直至呼叫stop |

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

### 其他函數
下列函數掛於主函數之屬性.容量一律為 byte,比例一律為 0 至 1.

| 函數 | 用途 | 結果 |
| --- | --- | --- |
| `wsm.createCpuSampler(opt)` | 不定時詢問整機 CPU 使用率 | 取樣器,`await sample()` 得 0 至 1,無從計算時為 `null` |
| `wsm.getMemUsage(opt)` | 查詢整機記憶體 | Promise,`{ total, free, used, usedRatio }` |
| `wsm.startSysSampler(opt)` | 於一段期間定時取樣整機 CPU 與記憶體 | 取樣器,`stop()` 得 `[{ t, cpuRatio, memUsed, memTotal }, …]` |
| `wsm.getDisksInfo(opt)` | 只查詢磁碟容量 | Promise,`[{ name, display, total, free, used }, …]` |
| `wsm.getDiskIo(opt)` | 查詢各磁碟之讀寫速率,只支援 Windows | Promise,`{ physical, logical }`;其他平台以 `spawn powershell.exe ENOENT` 拒絕 |

```alias
import wsm from 'w-sysmonitor'

//啟動工作前詢問整機使用率
let cpu = wsm.createCpuSampler()
let ratio = await cpu.sample() //首次等待1秒
let mem = await wsm.getMemUsage()
console.log('cpu', ratio, 'mem', mem.usedRatio)
// => cpu 0.1234 mem 0.6537595573677108

//工作期間每500毫秒取樣一次
let sampler = wsm.startSysSampler({ interval: 500 })
await new Promise((resolve) => setTimeout(resolve, 1800)) //執行工作
let samples = sampler.stop()
console.log(samples.length, samples[0])
// => 3 { t: 1767160800500, cpuRatio: 0.25, memUsed: 11093159936, memTotal: 16968257536 }
```

`createCpuSampler` 依距上次取樣之間隔決定如何取值:

| 間隔 | 結果 |
| --- | --- |
| 不足 `reuseMinGapMs`(預設 300 毫秒) | 重用上次之值 |
| `reuseMinGapMs` 至 `reuseMaxAgeMs`(預設 10000 毫秒) | 自上次取樣起之平均,不等待 |
| 首次、超過 `reuseMaxAgeMs`、系統時鐘倒退,或上次之值為 `null` | 等待 `windowMs`(預設 1000 毫秒),取該段時間之平均 |

`startSysSampler` 之使用要點:

- 每 `interval`(預設 1000)毫秒取一筆,第一筆於開始後一個間隔取得;`cpuRatio` 為自上一筆起之平均.前一筆未完成時該次略過.
- 給 `onSample` 者每筆以 `(sample) => {}` 呼叫一次,其拋錯或拒絕不影響取樣.
- 樣本預設全部留於記憶體供 `stop()` 回傳;長時間取樣者給 `onSample` 與 `keep: false`,此時 `stop()` 回傳空陣列.
- 取樣期間行程不會自行結束,用畢須呼叫 `stop()`.

## 已知限制
- CPU 與記憶體為整機之值.於容器內為主機之值,不反映容器之 CPU 與記憶體上限.
- Windows 以 `subst` 或網路磁碟對應,使同一磁碟出現於多個代號者,加總重複計入.
- 非 `/dev/` 之來源(如 NFS、`overlay`、ZFS 同一儲存池之各資料集)掛載多處者,加總重複計入.
- 同一裝置以不同名稱掛載者視為不同裝置;同一裝置各列之容量不同(如目錄配額)者,以總量最大之列計.
- macOS 同容器之卷宗於查詢當下所列之可用量不同者,分別計入.
- macOS 同一碟號之非 APFS 分割區,總量與可用量皆相同者視為同一容器而只計一次;`df` 不列檔案系統種類,無從分辨.
- 掛載點名稱含換行者只取得換行前之部分,結尾之 CR 會略去.
- 裝置名與掛載點以 UTF-8 解讀,非 UTF-8 之位元組顯示為 `U+FFFD`.

## Breaking changes

### 晚於 1.0.40

| 改前 | 改後 | 使用端須做之事 |
| --- | --- | --- |
| 取樣期間 CPU 累計時間未增加(如 `timeCpuUsage` 過短)或取不到核心時,`cpuUsedPercentage` 為 `NaN` | 為空字串,同其他取不到之欄位 | 以 `Number.isNaN` 判斷者改用 `typeof r.cpuUsedPercentage === 'number'`;直接比大小者先做此判斷,空字串會轉為 0 |
| macOS 取記憶體所執行之 `vm_stat`、`sysctl` 沒有時限;`vm_stat` 執行失敗時 `memInfo` 為空字串而其他記憶體欄位為 0,輸出缺少所需欄位時各值為 `NaN` | 10 秒未完成、執行失敗或缺少所需欄位時,以 `os.freemem()` 為可用量 | 無;此時已用量含可回收之快取,較平常大 |
| 相依套件含 `node-os-utils` | 移除 | 未自行安裝而直接匯入 `node-os-utils` 者,於自己之專案安裝 |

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