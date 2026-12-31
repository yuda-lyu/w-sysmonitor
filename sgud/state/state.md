# 現況

只記現況;過程寫入 `sgud/exp/experience.md`.現行版號 1.0.40,下列行為晚於 1.0.40.

| 功能 | 狀態 | 規則帳本 | 測試 |
|---|---|---|---|
| 系統資訊快照 `WSysmonitor`(主入口) | 完成 | R-OPT-1、R-OPT-2、R-SYS-1 | `test/WSysmonitor.test.mjs`、`test/unit-opt.test.mjs`、`test/unit-WSysmonitor-disk.test.mjs`、`test/unit-WSysmonitor-os.test.mjs` |
| 整機 CPU 使用率之取樣器 `createCpuSampler` | 完成 | R-SAMPLER-1、R-SYS-1、R-OPT-1、R-OPT-2 | `test/unit-createCpuSampler.test.mjs` |
| 整機記憶體 `getMemUsage` | 完成;macOS 未以實機驗證 | R-SYS-1、R-EXEC-1、R-OPT-1、R-OPT-2 | `test/unit-getMemUsage.test.mjs` |
| 整機定時取樣 `startSysSampler` | 完成 | R-SAMPLER-1、R-SYS-1、R-OPT-1、R-OPT-2 | `test/unit-startSysSampler.test.mjs` |
| 磁碟加總(同一實體只計一次) | 完成 | R-DISK-1 | `test/unit-WSysmonitor-diskTotal.test.mjs` |
| 磁碟容量 `getDisksInfo`(Windows 用 `fs.statfs`,其他平台用 `df -kP`) | 完成 | R-OPT-1、R-OPT-2、R-EXEC-1 | `test/unit-getDisksInfo.test.mjs`、`test/unit-opt.test.mjs` |
| 磁碟讀寫速率 `getDiskIo`(僅 Windows,經 PowerShell) | 完成 | R-OPT-1、R-OPT-2、R-EXEC-1 | `test/unit-getDiskIo.test.mjs` |
| 選項之讀取與提示(`opt.debug`、`opt.funLog`) | 完成 | R-OPT-1、R-OPT-2 | `test/unit-opt.test.mjs` 與各函數之測試檔 |

上列函數皆掛於主函數之屬性,亦可深層匯入.

## 實測過之環境

- `getDiskIo`:於繁體中文 Windows 11 實測可用(2026-12-29).程式所用之英文計數器路徑在該語系可取得實體與邏輯磁碟之資料,不必另做語系處理.其他語系未測.
- `getDisksInfo`:Windows 為實跑;Linux、macOS、BusyBox、illumos 以實際之 `df` 輸出為夾具,出處寫於測試檔頭.
- `getMemUsage`、`createCpuSampler`、`startSysSampler`:Windows 為實跑.Linux 之 `os.freemem()` 等於 `MemAvailable` 於 Node.js 24 之容器實測.macOS 沒有實機可測,`vm_stat` 與 `sysctl` 之夾具數值為合成,結果與 `node-os-utils` 1.3.7 之算法相同;欄位名與輸出格式已對照 Apple 公開之原始碼(2026-12-31,`apple-oss-distributions` 之 `system_cmds/vm_stat/vm_stat.c` 與 `xnu/bsd/vm/vm_unix.c`),相符.
- Node.js 26.15 為測試所用之版本.較舊之版本未測;`wsemi` 之 `engines` 為 Node.js 24 以上.

## 相依

- 執行期只有 `wsemi` 與由其帶入之 `lodash-es`.CPU 與記憶體取自 Node.js 內建之 `os`,只有 macOS 之記憶體另執行 `vm_stat` 與 `sysctl`.

## 已知限制與待辦

- 已知限制見 README〈已知限制〉與帳本末節.
- 待辦:無.

## sm1972(2026-12-31)

CPU 與記憶體改以 Node.js 內建之 `os` 取得並移除 `node-os-utils`;新增 `createCpuSampler`、`getMemUsage`、`startSysSampler`;`getDiskIo`、`getDisksInfo` 改為公開.行為改變見 README〈晚於 1.0.40〉;規則見帳本 R-SYS-1、R-SAMPLER-1、R-EXEC-1.全套結果:於 Windows 執行 155 passing、1 pending(只適用非 Windows 之案)、0 failing.

## fc1928(2026-12-31)

外審發現之修正輪:卷宗裝置名須整個相符、已用量不小於 0、空字串之錯誤訊息亦記錄、同步回呼不殘留計時器;選項讀取時點之測試改於呼叫當下核對.行為改變見 README〈晚於 1.0.39〉;規則見帳本 R-DISK-1、R-EXEC-1、R-OPT-2.全套於 Windows 執行:96 passing、1 pending(只適用非 Windows 之案)、0 failing.

## sm1823(2026-12-29)

外審發現之修正輪:選項讀取改用 wsemi `getOptReader`,磁碟加總以實體去重,`getDiskIo` 補時限,測試補強.行為改變見 README〈Breaking changes〉;規則見帳本 R-OPT-1、R-OPT-2、R-DISK-1、R-EXEC-1.全套於 Windows 執行:91 passing、1 pending(只適用非 Windows 之案)、0 failing.
