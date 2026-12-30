import assert from 'assert/strict'
import fs from 'fs'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import osu from 'node-os-utils'
import wsm from '../src/WSysmonitor.mjs'


//磁碟加總以實體為單位(規則帳本R-DISK-1): 同一裝置或同一APFS容器只計一次, disksInfo與diskCount仍逐掛載點
//
//測試資料來源:
//  [實跑BusyBox] Docker Desktop之docker-desktop WSL distro(BusyBox v1.37.0), 2026-10-02於本機實跑之df -kP(同unit-getDisksInfo.test.mjs)
//  [macOS 15]    https://github.com/HorlogeSkynet/archey4/issues/170 留言中之df -P -k原文(同unit-getDisksInfo.test.mjs)
//  [合成]        欄位依POSIX df -P之六欄(檔案系統、總量、已用、可用、使用率、掛載點), 數值為虛構; 各案註明取自何處


let gb = (n) => n * 1024 / 1024 ** 3 //KB -> GB


describe('WSysmonitor: 磁碟加總以實體為單位', function() {

    let platformDesc = Object.getOwnPropertyDescriptor(process, 'platform')
    let realUsage = osu.cpu.usage
    let realExecFile = cp.execFile
    let realStatfs = fs.promises.statfs

    async function run(platform, rows) {
        Object.defineProperty(process, 'platform', { ...platformDesc, value: platform })
        cp.execFile = (...a) => {
            if (a[0] !== 'df') {
                return realExecFile(...a)
            }
            let head = 'Filesystem           1024-blocks    Used Available Capacity Mounted on'
            setImmediate(() => a[3](null, [head, ...rows].join('\n') + '\n', ''))
        }
        syncBuiltinESMExports()
        return wsm()
    }

    //total、free、used單位為KB
    function check(r, count, total, free, used) {
        assert.equal(r.diskCount, count)
        assert.equal(r.disksInfo.length, count)
        let near = (a, b, k) => assert.ok(Math.abs(a - b) < 1e-9, `${k}: ${a} !== ${b}`)
        near(r.diskTotal, gb(total), 'diskTotal')
        near(r.diskFree, gb(free), 'diskFree')
        near(r.diskUsed, gb(used), 'diskUsed')
        near(r.diskUsedPercentage, used / total * 100, 'diskUsedPercentage')
    }

    beforeEach(function() {
        osu.cpu.usage = async () => 1
    })

    afterEach(function() {
        Object.defineProperty(process, 'platform', platformDesc)
        osu.cpu.usage = realUsage
        cp.execFile = realExecFile
        syncBuiltinESMExports()
        fs.promises.statfs = realStatfs
    })

    it('[實跑BusyBox] 同一裝置多處掛載只計一次, 來源非裝置路徑者(none、drivers、C:\\)逐列計入', async function() {
        let r = await run('linux', [
            'none                   5091132         4   5091128   0% /mnt/host/wsl',
            'drivers              200133628 166070568  34063060  83% /usr/lib/wsl/drivers',
            '/dev/sdd                129661     64388     55165  54% /',
            'none                   5091132        12   5091120   0% /mnt/host/wslg',
            '/dev/sdd                129661     64388     55165  54% /mnt/host/wslg/distro',
            'none                   5085376         0   5085376   0% /dev',
            'C:\\                  200133628 166070572  34063056  83% /mnt/host/c',
        ])
        check(r, 7,
            5091132 + 200133628 + 129661 + 5091132 + 5085376 + 200133628,
            5091128 + 34063060 + 55165 + 5091120 + 5085376 + 34063056,
            4 + 166070568 + 64388 + 12 + 0 + 166070572)
        assert.deepEqual(r.disksInfo.map((v) => v.name).filter((v) => v === '/' || v === '/mnt/host/wslg/distro'), ['/', '/mnt/host/wslg/distro'])
    })

    it('[macOS 15] 同一APFS容器之各卷宗只計一次, 已用量為總量減可用量', async function() {
        let r = await run('darwin', [
            '/dev/disk1s2s1   976797816  12257768 242017456     5%    /',
            'devfs                  199       199         0   100%    /dev',
            '/dev/disk1s3     976797816   3299756 242017456     2%    /System/Volumes/Preboot',
            '/dev/disk1s5     976797816        24 242017456     1%    /System/Volumes/VM',
            '/dev/disk1s6     976797816      2248 242017456     1%    /System/Volumes/Update',
            '/dev/disk1s1     976797816 717599228 242017456    75%    /System/Volumes/Data',
            'map auto_home            0         0         0   100%    /System/Volumes/Data/home',
        ])
        check(r, 6, 976797816 + 199, 242017456, 976797816 - 242017456 + 199)
        assert.ok(Math.abs(r.disksInfo[0].used - gb(12257768)) < 1e-9) //逐列之值不變
    })

    it('[合成: 各列取自macOS 15原文, 本機快照之可用量改為同次查詢之值] 本機快照與其容器只計一次, 其他磁碟各計一次, 單獨一列之已用量照df', async function() {
        let r = await run('darwin', [
            '/dev/disk1s1     976797816 717599228 242017456    75%    /System/Volumes/Data',
            '//kndol@mahanaim/G                                          3907016000 2717261372 1189754628    70%    /Volumes/mahanaim',
            '/dev/disk3s1                                                     66520      51364      14380    79%    /Volumes/Mercury 3.4.8',
            '/dev/disk6s2                                                2929930672 2757675568  172255104    95%    /Volumes/Time Machine',
            'com.apple.TimeMachine.2026-05-03-185423.local@/dev/disk1s1   976797816  717334928  242017456    75%    /Volumes/snap',
        ])
        check(r, 5,
            976797816 + 3907016000 + 66520 + 2929930672,
            242017456 + 1189754628 + 14380 + 172255104,
            976797816 - 242017456 + 2717261372 + 51364 + 2757675568)
    })

    it('[合成: 裝置名同macOS 15原文之形式] 碟號相同而總量或可用量不同者為各自之分割區; 碟號不同者各計一次', async function() {
        let r = await run('darwin', [
            '/dev/disk4s1     1000     400       600      40%    /Volumes/a',
            '/dev/disk4s2     2000     400      1600      20%    /Volumes/b',
            '/dev/disk4s3     2000     900      1100      45%    /Volumes/c',
            '/dev/disk4s4     3000    1400      1600      47%    /Volumes/f', //可用量同disk4s2而總量不同
            '/dev/disk5s2     2000     300      1600      15%    /Volumes/d',
            '/dev/disk14s1    1000     350       600      35%    /Volumes/e',
        ])
        check(r, 6, 11000, 7100, 3750)
    })

    it('[合成] 只收卷宗之裝置名: 編號之後另有文字、多於兩段編號、@之前無快照名者不屬該容器, 各自計入', async function() {
        let r = await run('darwin', [
            '/dev/disk4s1          1000     100       900      10%    /Volumes/a',
            '/dev/disk4s12s34      1000     300       900      30%    /Volumes/b',
            'snap@2@/dev/disk4s2   1000     200       900      20%    /Volumes/c',
            '/dev/disk4s1_bak      1000      70       900       7%    /Volumes/d',
            '/dev/disk4s1s2s3      1000      60       900       6%    /Volumes/e',
            '@/dev/disk4s1         1000      50       900       5%    /Volumes/f',
            '/mnt/dev/disk4s1      1000      40       900       4%    /Volumes/g',
        ])
        //前3列為同一容器(已用量為總量減可用量), 其餘4列照df
        check(r, 7, 5000, 4500, 100 + 70 + 60 + 50 + 40)
    })

    it('[合成] 同一APFS容器之可用量大於總量時, 已用量為0', async function() {
        let r = await run('darwin', [
            '/dev/disk1s1     100      -5       105       -    /',
            '/dev/disk1s2     100      -5       105       -    /System/Volumes/Data',
        ])
        check(r, 2, 100, 105, 0)
    })

    it('[合成] bind mount(掛載點含空白)只計一次且已用量照df; overlay、tmpfs、NFS、未命名之FUSE逐列計入', async function() {
        //來源之寫法: 裝置為'/dev/…', overlay與tmpfs為檔案系統類型名, NFS為'主機:路徑', 未給名稱之FUSE為'/dev/fuse'
        let r = await run('linux', [
            '/dev/mapper/vg-root  100000   40000     55000  43% /',
            '/dev/mapper/vg-root  100000   40000     55000  43% /srv/bind mount',
            '/dev/sdb1             20000   10000      9000  53% /data',
            'overlay              100000   40000     55000  43% /var/lib/a/merged',
            'overlay              100000   40000     55000  43% /var/lib/b/merged',
            'tmpfs                  5000       0      5000   0% /run',
            'tmpfs                  5000       0      5000   0% /dev/shm',
            'nas:/export          700000  100000    600000  15% /mnt/nas a',
            'nas:/export          700000  100000    600000  15% /mnt/nas b',
            '/dev/fuse              3000    1000      2000  34% /mnt/f1',
            '/dev/fuse              3000    1000      2000  34% /mnt/f2',
        ])
        check(r, 11,
            100000 + 20000 + 200000 + 10000 + 1400000 + 6000,
            55000 + 9000 + 110000 + 10000 + 1200000 + 4000,
            40000 + 10000 + 80000 + 0 + 200000 + 2000)
        assert.equal(r.disksInfo[1].name, '/srv/bind mount')
    })

    it('[合成] 同一裝置各列容量不同(如目錄配額)時取總量最大者, 總量相同時已用量取最大、可用量取最小; 結果不受列序影響', async function() {
        let rows = [
            '/dev/sda1   2000     100      1900   5% /quota',
            '/dev/sda1 100000   40000     55000  43% /',
            '/dev/sda1   5000     300      4700   6% /quota2',
            '/dev/sdb1  20000    9000     10000  48% /b1',
            '/dev/sdb1  20000    9500      9500  50% /b2', //兩列之間有寫入
            '/dev/sdc1   3000    1000      1900  35% /c1',
            '/dev/sdc1   3000    1000      1800  36% /c2',
            '/dev/disk1s1 1000     400       500  45% /v1',
            '/dev/disk1s2 1000      50       500  10% /v2',
        ]
        for (let vs of [rows, [...rows].reverse(), [...rows.slice(3), ...rows.slice(0, 3)]]) {
            check(await run('linux', vs), 9, 100000 + 20000 + 3000 + 1000, 55000 + 9500 + 1800 + 500, 40000 + 9500 + 1000 + 500)
        }
    })

    it('[合成: 將實跑BusyBox之長裝置名列於裝置名後斷行] 裝置名換行者無從得知裝置, 逐列計入', async function() {
        let r = await run('linux', [
            'a_very_long_device_name_over_20_chars',
            '                          2048         0      2048   0% /tmp/wf_long',
            'a_very_long_device_name_over_20_chars',
            '                          2048         0      2048   0% /tmp/wf_long2',
        ])
        check(r, 2, 4096, 4096, 0)
        assert.deepEqual(r.disksInfo.map((v) => [v.name, v.display]), [['/tmp/wf_long', ''], ['/tmp/wf_long2', '']])
    })

    it('Windows: 各磁碟代號逐一計入, 容量相同者亦然', async function() {
        fs.promises.statfs = (p) => {
            if (p === 'C:\\' || p === 'D:\\') {
                return Promise.resolve({ type: 0, bsize: 4096, blocks: 1000, bfree: 600, bavail: 600 })
            }
            return Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }))
        }
        let r = await run('win32', [])
        check(r, 2, 8000, 4800, 3200)
    })

})
