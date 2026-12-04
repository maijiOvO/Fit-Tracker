# 不插线连手机：adb 走 tailscale。连上之后 android / android:live / gym:ship 照常用。
#
#   .\scripts\phone-connect.ps1          # 连；连不上且插着线，就先把手机切到网络调试再连
#   .\scripts\phone-connect.ps1 -Screen  # 连上后开虚拟屏，在电脑窗口里操作 App
#
# 手机重启后网络调试会关掉，需要再插一次线跑本脚本（adb tcpip 是 adbd 的运行时状态，不落盘）。
# 5555 对手机所在的任何网络都开着，但没授权过的电脑连上来手机会弹「允许调试」——别点允许。

param(
    [string]$Phone = 'xiaomi-15-ultra-1',  # tailscale 设备名
    [switch]$Screen,                       # 连上后在电脑上开一块虚拟屏跑 App
    [string]$App = 'com.myron.fittracker'  # 虚拟屏里开哪个包；测试包是 com.myron.fittracker.backuptest
)

$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$port = 5555

$ip = (& tailscale ip -4 $Phone 2>$null | Select-Object -First 1)
if (-not $ip) {
    Write-Host "[X] tailscale 里找不到设备 $Phone（tailscale status 看设备名）" -ForegroundColor Red
    exit 1
}
$target = "${ip}:$port"

function Test-Port {
    $c = New-Object System.Net.Sockets.TcpClient
    try { return $c.BeginConnect($ip, $port, $null, $null).AsyncWaitHandle.WaitOne(4000) -and $c.Connected }
    finally { $c.Close() }
}

function Test-Online {
    return ((& $adb -s $target get-state 2>$null) -eq 'device')
}

if (Test-Port) { & $adb connect $target | Out-Null }

if (-not (Test-Online)) {
    # 端口不通：要么手机没开 tailscale，要么重启过、网络调试关了。后者只能靠 USB 重新打开。
    $usb = & $adb devices | Select-String -Pattern "\tdevice$" | Where-Object { $_ -notmatch ':\d+\s' }
    if (-not $usb) {
        Write-Host "[X] 连不上 $target，也没有插着线的设备。" -ForegroundColor Red
        Write-Host "    1) 手机上打开 Tailscale 并确认已连接" -ForegroundColor Yellow
        Write-Host "    2) 手机重启过的话：插一次线，再跑一遍本脚本" -ForegroundColor Yellow
        exit 1
    }
    Write-Host "==> 经 USB 把手机切到网络调试（端口 $port）..." -ForegroundColor Cyan
    & $adb -d tcpip $port | Out-Null
    # adbd 重启要一两秒，等端口真的起来，不按固定时间睡
    $deadline = (Get-Date).AddSeconds(15)
    while (-not (Test-Port) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
    & $adb connect $target | Out-Null
    if (-not (Test-Online)) {
        Write-Host "[X] 已切到网络调试，但 $target 还是连不上：手机上的 Tailscale 开着吗？" -ForegroundColor Red
        exit 1
    }
    Write-Host "[!] 现在可以拔线。不拔的话 adb 会看到两台设备，装机脚本会报 more than one device。" -ForegroundColor Yellow
}

Write-Host "[OK] 已连上 $target（$Phone）" -ForegroundColor Green

if ($Screen) {
    # 虚拟屏：App 跑在手机上一块看不见的屏里，画面只在电脑窗口，手机本身照常用。
    # 关掉窗口，虚拟屏和里面的 App 进程一起收掉。
    $scrcpy = (Get-Command scrcpy -ErrorAction SilentlyContinue).Source
    if (-not $scrcpy) {
        $scrcpy = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\Genymobile.scrcpy*" -Recurse -Filter scrcpy.exe |
            Select-Object -First 1 -ExpandProperty FullName
    }
    if (-not $scrcpy) {
        Write-Host "[X] 找不到 scrcpy：winget install Genymobile.scrcpy" -ForegroundColor Red
        exit 1
    }
    # scrcpy 自带一份 adb，版本和 SDK 的不一致时会把正在跑的 adb server 杀掉重启，隧道和连接全断。
    $env:ADB = $adb
    # 1080x2400/450 与真机 1440x3200/600 同为 384x853dp，布局一致。
    # --no-audio：scrcpy 默认把整台手机的声音转到电脑上放，手机自己就没声了。
    & $scrcpy -s $target --no-audio --new-display=1080x2400/450 --start-app=$App --window-title=$App
}
