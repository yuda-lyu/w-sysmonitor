# 回饋

任務結束時對自有套件、全域技能、全域設定之調整提案,一條一列;只增不改,處置結果另記一列並寫明承接哪一列.

| 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|
| 2026-12-29 | 自有套件 | w-sysmonitor | #1 建議日後移除 `node-os-utils`,CPU 與記憶體改以 Node.js 內建之 `os` 自取;不升該套件之 3.x | 3.1.0 之 `cpu.usage()` 不收取樣時間且有快取,`cpu.average()` 已棄用而缺 `cpuInfo` 之四個欄位,Windows 取記憶體時另起 PowerShell |
| 2026-12-29 | 自有套件 | w-sysmonitor | #2 建議提供整機取樣函數(CPU 使用率 0~1、記憶體),供其他自有套件取代各自之實作;行程級之取樣不收 | w-dispatch-ai `src/cliSpawnGate.mjs` 之 `createCpuSampler`、w-scan-stress `src/procStat.mjs` 之 `startSampler` 皆以 `os.cpus()` 兩次之差自算,單位與除以零之處置不同 |
| 2026-12-29 | 自有套件 | w-sysmonitor | #3 `getDiskIo` 不由主入口匯出,README 之 API 一覽亦未列,但隨包發布其 `src` 與 `dist`;建議定為公開(掛於主函數之屬性並寫 JSDoc)或移除 | `src/WSysmonitor.mjs` 無引用;`dist/get-disk-io.umd.js` |
