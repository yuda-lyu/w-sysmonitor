# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

盤點指令皆於套件根執行,以 Git Bash 之 `grep` 表示.

## R-OPT-1 毫秒類選項之有效範圍

- **規則**:毫秒類選項一律以 wsemi `getOptReader` 之 `rd.int(鍵, 預設, { use: 'timer', min: 1 }, 說明)` 讀取.有效值為 1 至 2147483647 之整數,含數字字串;其他值(含超過上限者)改用預設,不報錯、不截斷為上限.`opt.debug` 恰為 `true` 時提示,訊息不含傳入之值.
- **不得**:以 `Number()`、`isNumber`、`Math.round`、`Math.min` 自行轉換或截斷選項值.
- **盤點**:`grep -nE "rd\.int\(" src/*.mjs`,應得 11 列.

| 站點 | 鍵 | 預設 | 狀態 |
|---|---|---|---|
| `src/WSysmonitor.mjs` | `timeCpuUsage` | 200 | 已套 |
| `src/WSysmonitor.mjs` | `timeoutDisk` | 10000 | 已套 |
| `src/WSysmonitor.mjs` | `timeoutDiskDrive` | 3000 | 已套 |
| `src/getDisksInfo.mjs` | `timeout` | 10000 | 已套 |
| `src/getDisksInfo.mjs` | `timeoutDrive` | 3000 | 已套 |
| `src/getDiskIo.mjs` | `timeout` | 10000 | 已套 |
| `src/createCpuSampler.mjs` | `windowMs` | 1000 | 已套 |
| `src/createCpuSampler.mjs` | `reuseMinGapMs` | 300 | 已套 |
| `src/createCpuSampler.mjs` | `reuseMaxAgeMs` | 10000 | 已套 |
| `src/getMemUsage.mjs` | `timeout` | 10000 | 已套 |
| `src/startSysSampler.mjs` | `interval` | 1000 | 已套 |

- **刻意不套**:`src/` 其餘之 `Number(` 用於作業系統回傳之數值與 `df`、`vm_stat`、`sysctl` 之輸出(`grep -nE "\bNumber\(" src/*.mjs`,應得 8 列),不是選項.
- **測試**:`test/unit-opt.test.mjs`、`test/unit-getDiskIo.test.mjs`〈timeout: …〉、`test/unit-WSysmonitor-disk.test.mjs`〈df逾時(timeoutDisk)…〉、`test/unit-getDisksInfo.test.mjs`〈未給timeout或給…〉、`test/unit-createCpuSampler.test.mjs`〈毫秒類選項…〉、`test/unit-getMemUsage.test.mjs`〈timeout: …〉、`test/unit-startSysSampler.test.mjs`〈interval: …〉.

## R-OPT-2 選項於呼叫當下讀畢

- **規則**:各公開函數於第一個 `await` 之前讀畢全部鍵,每鍵只讀一次,`keys` 列出全部鍵使 `debug`、`funLog` 最後讀.呼叫後改動 `opt` 不影響該次呼叫.`opt` 須為一般物件,只讀自有屬性.非毫秒類之鍵(`platform`、`statfs`、`execFile`、`cpus`、`sleep`、`now`、`onSample`、`keep`、`onTrace`)以 `rd(鍵, 預設, 檢查, 說明, 預設之說明)` 讀取,型別不合者用預設.
- **例外**:`getDisksInfo` 之 `statfs` 給 `null` 者保留為不可用,供測試模擬舊版 Node.js.
- **盤點**:`grep -nE "getOptReader\(|get\(opt" src/*.mjs`,應得 6 列,皆為 `getOptReader(`;出現 `get(opt` 即違反.
- **新增選項時**:同時加入該函數之 `keys` 與該函數測試檔〈各鍵…只讀一次〉之清單(`WSysmonitor`、`getDisksInfo` 在 `test/unit-opt.test.mjs`,其餘在各自之測試檔).
- **測試**:`test/unit-opt.test.mjs`〈呼叫後改動opt…〉〈各鍵…〉〈opt為null、陣列…〉〈debug為true…〉、`test/unit-getDiskIo.test.mjs`〈呼叫後改動opt…〉〈各鍵…〉、`test/unit-createCpuSampler.test.mjs`、`test/unit-getMemUsage.test.mjs`、`test/unit-startSysSampler.test.mjs` 各〈各鍵…〉.讀取次序須於呼叫當下、尚未 `await` 時即核對,等待後才核對者分辨不出是否於第一個 `await` 之前讀畢.

## R-DISK-1 磁碟加總以實體為單位

- **規則**:`disksInfo` 逐掛載點列出,`diskCount` 為其列數;`diskTotal`、`diskFree`、`diskUsed`、`diskUsedPercentage` 由 `sumDisks` 以實體去重後加總.只有 `getDiskKey` 判定何者為同一實體.加總結果不得隨 `df` 之列序改變.

| 來源(`display`) | 判定 |
|---|---|
| macOS 卷宗 `/dev/diskNsM`、開機快照 `/dev/diskNsMsK`、本機快照 `<名稱>@/dev/diskNsM` | 碟號、總量、可用量皆同者為同一 APFS 容器;兩列以上時已用量為總量減可用量(不小於 0),只有一列時照 `df`.裝置名須整個相符:編號之後另有文字、多於兩段編號、`@` 之前無快照名者不是卷宗,依下列各列判定 |
| 其他 `/dev/…` | 名稱相同者為同一裝置;各列容量不同(如目錄配額)時取總量最大者,總量相同時已用量取最大、可用量取最小 |
| `/dev/fuse` | 逐列計入.它是未命名之 FUSE 掛載共用之來源名,不代表同一磁碟 |
| 其他(`tmpfs`、`overlay`、網路磁碟、ZFS、空字串) | 逐列計入 |
| Windows(`display` 為空字串) | 各磁碟代號逐列計入 |

- **盤點**:`grep -nE "getDiskKey\(|sumDisks\(" src/*.mjs`,應得 4 列(定義 2、使用 2).
- **測試**:`test/unit-WSysmonitor-diskTotal.test.mjs`.夾具之出處寫於檔頭;新增夾具時註明實跑、公開原文或合成.
- **改判準時**:須由實際之 `df` 輸出或作業系統文件佐證,並補夾具.

## R-SYS-1 整機 CPU 與記憶體之單一來源

- **規則**:CPU 只由 `os.cpus()` 之累計時間計算,記憶體只由 `getMemUsage` 取得.累計時間之加總與使用率公式只寫於 `src/_cpuTimes.mjs`,各函數不自行計算.對外之新函數比例一律 0 至 1、容量一律 byte;`WSysmonitor` 之欄位沿用百分比、MB、GB.

| 公式 | 使用者 | 無從計算時 |
|---|---|---|
| `getCpuRatio`(0 至 1,夾於範圍內) | `createCpuSampler`、`startSysSampler` | 總時間差不大於 0 者為 `null` |
| `getCpuPercentage`(百分比,兩位小數,以每核心平均計而不夾範圍) | `WSysmonitor` 之 `cpuUsedPercentage` | 總時間差為 0 或取不到核心者為空字串 |

- **Linux**:可用記憶體取 `os.freemem()`,其值即 `/proc/meminfo` 之 `MemAvailable`(Node.js 24 實測),不自行讀檔.
- **macOS**:已用量為(`vm.page_pageable_internal_count` - `Pages purgeable` + `Pages wired down` + `Pages occupied by compressor`)乘以頁大小,可用量為總量減已用量.逾時、失敗、任一欄位(含頁大小)缺漏,或算得之已用量不在 0 至總量之間時,可用量改取 `os.freemem()`.
- **不收**:行程層級之取樣;cgroup 之上限(於容器內為主機之值,寫於 README).
- **盤點**:`grep -nE "times\.idle" src/*.mjs` 應得 1 列(`_cpuTimes.mjs`);`grep -nE "= os\.(totalmem|freemem)\(" src/*.mjs` 應得 2 列(`getMemUsage.mjs`).
- **測試**:`test/unit-WSysmonitor-os.test.mjs`、`test/unit-createCpuSampler.test.mjs`、`test/unit-getMemUsage.test.mjs`.`vm_stat`、`sysctl` 之夾具數值為合成,欄位名與格式同 Apple 公開之原始碼(出處見 `test/unit-getMemUsage.test.mjs` 檔頭);取得實機輸出時補入並註明出處.

## R-SAMPLER-1 整機取樣函數

- **`createCpuSampler`**:間隔不足 `reuseMinGapMs` 重用;`reuseMinGapMs` 至 `reuseMaxAgeMs`(皆含)取差而不等待;其餘等待 `windowMs` 取窗.下列情形一律重新取窗:首次、時鐘倒退(間隔為負)、間隔不足而上次為 `null`、取差之總時間差不大於 0.窗之起點為各次呼叫之區域變數,同時呼叫者不共用.
- **`startSysSampler`**:前一筆未完成時不另起;樣本先列入再通知 `onTrace`、`onSample`;兩回調之拋錯與拒絕不影響取樣;`stop()` 清除計時器、捨棄未完成之一筆,每次回傳複本,內容固定;停止後不再通知.計時器不 `unref`,須由使用端停止.
- **測試**:以注入之 `cpus`、`sleep`、`now`,或 `node:test` 之 `mock.timers` 與 `opt.onTrace` 之事件同步,不以固定等待判定;不殘留計時器以子行程自行結束為證.
- **測試檔**:`test/unit-createCpuSampler.test.mjs`、`test/unit-startSysSampler.test.mjs`.

## R-EXEC-1 外部程式之時限

- **規則**:執行外部程式一律給 `timeout` 與 `killSignal: 'SIGKILL'`,另以計時器於期限拒絕,不倚賴子行程之回呼(子行程可能結束不了).逾時之錯誤訊息固定(`PowerShell timeout`、`df timeout`).計時器以 wsemi `pmTimeout`,或於 `Promise.race([結果, 逾時]).finally(…)` 清除,不在回呼內清除:回呼可能先於計時器建立(同步回呼).
- **盤點**:`grep -nE "execFile(Fn)?\($|execFileFn\(" src/*.mjs` 與 `grep -nE "killSignal" src/*.mjs`,各應得 3 列且逐一對應;另以 `grep -nE "spawn\(|exec\(|execSync|fork\(" src/*.mjs` 確認沒有以他法起子行程者(應得 0 列).

| 站點 | 程式 | 時限 | 狀態 |
|---|---|---|---|
| `src/getDisksInfo.mjs` 之 `runDf` | `df` | `opt.timeout`,預設 10000 | 已套(計時器在 `waitInFlight`) |
| `src/getDiskIo.mjs` 之 `runPowerShell` | `powershell.exe` | `opt.timeout`,預設 10000 | 已套(計時器在同函數) |
| `src/getMemUsage.mjs` 之 `runText` | `vm_stat`、`sysctl`(只於 macOS) | `opt.timeout`,預設 10000 | 已套(兩者共用一個 `pmTimeout`);逾時與失敗不拒絕,改以 `os.freemem()` 計 |

- **刻意不做**:`getDiskIo` 同時呼叫多次時各自執行,不共用結果.
- **測試**:`test/unit-getDiskIo.test.mjs`、`test/unit-getDisksInfo.test.mjs`〈逾時〉各案、`test/unit-getMemUsage.test.mjs`〈macOS…〉各案.

## 已知限制(不修,寫於 README〈已知限制〉)

- CPU 與記憶體於容器內為主機之值:裁定不讀 cgroup.
- 掛載點名稱含換行者只取得換行前之部分,結尾之 CR 會略去:`df` 之輸出以換行分列,無從還原.
- 非 UTF-8 之裝置名與掛載點顯示為 `U+FFFD`.
- Windows 以 `subst` 或網路磁碟對應使同一磁碟出現於多個代號者,加總重複計入.
- macOS 同一碟號之非 APFS 分割區,總量與可用量皆相同者視為同一容器而只計一次:`df` 不列檔案系統種類,無從分辨.
- `getDisksInfo` 之 `statfs` 只用於 Windows、`execFile` 只用於其他平台;測試須連同 `platform` 一起給(寫於 JSDoc).
