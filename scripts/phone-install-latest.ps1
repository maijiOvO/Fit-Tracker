# 一键把当前代码的 NAS 包（personal 签名）装到手机。桌面上的「装 fitlog 最新版.cmd」调用本脚本。
#
# 下载页上的包已经是当前代码就直接装；不是就先跑 gym-ship.ps1 打包发布（下载页一起更新），再装同一个包。
# 「是当前代码」的判据：下载页记的代码指纹（codeTree.ps1，docs 除外、含没提交的改动）和现在的一样。
# 只比内容：打完包原样提交不算新代码。旧下载页没有指纹时退回老判据：构建戳里的 commit 等于 HEAD、且没有未提交改动比包新。
#
# 插着线就走 USB；没插线就走 phone-connect.ps1 的 tailscale 无线 adb。
# 签名不符（INSTALL_FAILED_UPDATE_INCOMPATIBLE）时只报错，不卸载：卸载会清掉手机上的本地数据。
#
# ⚠️ 本文件必须存成 UTF-8 with BOM（PowerShell 5.1 否则按 ANSI 读中文）。

$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$drop = 'D:\Users\30257\fitlog-data\gym'

$repo = Split-Path -Parent $PSScriptRoot

function Fail($msg) { Write-Host "[X] $msg" -ForegroundColor Red; exit 1 }

function Get-Latest {
    $apk = Get-ChildItem $drop -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(fit-tracker|fitlog)-.*\.apk$' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    # 下载页上写着构建戳，格式「MMdd-HHmm <commit>[+]」
    $stamp = ''
    $tree = ''
    $page = Join-Path $drop 'index.html'
    if (Test-Path $page) {
        $m = [regex]::Match([IO.File]::ReadAllText($page), '<code>([^<]+)</code>')
        if ($m.Success) { $stamp = $m.Groups[1].Value }
        $t = [regex]::Match([IO.File]::ReadAllText($page), '<!-- code-tree: (\w+) -->')
        if ($t.Success) { $tree = $t.Groups[1].Value }
    }
    return @{ Apk = $apk; Stamp = $stamp; Tree = $tree }
}

$latest = Get-Latest
. "$PSScriptRoot\codeTree.ps1"
$head = (& git -C $repo rev-parse --short HEAD).Trim()
$changed = @(& git -C $repo status --porcelain -- . ':!docs' | ForEach-Object { $_.Substring(3).Trim('"') })

$why = ''
if (-not $latest.Apk -or -not $latest.Stamp) { $why = '下载页上还没有包' }
else {
    $builtCommit = ($latest.Stamp -split ' ')[1].TrimEnd('+')
    if ($latest.Tree) {
        if ($latest.Tree -ne (Get-CodeTree $repo)) { $why = if ($builtCommit -ne $head) { "下载页的包是 $builtCommit，代码已到 $head" } else { '打包之后代码又改过' } }
    }
    elseif ($builtCommit -ne $head) { $why = "下载页的包是 $builtCommit，代码已到 $head" }
    else {
        $newer = $changed | Where-Object { (Test-Path (Join-Path $repo $_)) -and (Get-Item (Join-Path $repo $_)).LastWriteTime -gt $latest.Apk.LastWriteTime }
        if ($newer) { $why = "打包之后又改了 $(@($newer).Count) 个文件（$(@($newer)[0]) 等）" }
    }
}

if ($why) {
    Write-Host "==> $why，先打包（要几分钟）..." -ForegroundColor Cyan
    # 下载页上的改动说明：打包前那个 commit 之后的提交标题，加上有没有未提交改动
    $lines = @()
    if ($builtCommit -and $builtCommit -ne $head) { $lines += @(& git -C $repo log --format=%s "$builtCommit..HEAD" 2>$null) }
    if (-not $lines) { $lines += @(& git -C $repo log -1 --format=%s) }
    if ($changed) { $lines += '含未提交的改动' }
    $env:GYM_NOTE = ($lines | Select-Object -First 8) -join "`n"
    & powershell -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\gym-ship.ps1"
    if ($LASTEXITCODE -ne 0) { Fail "打包失败，没装。上面是 gym-ship 的报错" }
    $latest = Get-Latest
} else {
    Write-Host "==> 下载页上的包已经是当前代码，直接装" -ForegroundColor Cyan
}
$apk = $latest.Apk
$stamp = $latest.Stamp
Write-Host "==> 要装的包：$($apk.Name)  （$($apk.LastWriteTime.ToString('M 月 d 日 HH:mm')) 打包）" -ForegroundColor Cyan

$usb = & $adb devices | Select-String -Pattern "^(\S+)\tdevice$" | Where-Object { $_ -notmatch ':\d+\s' } | Select-Object -First 1
if ($usb) {
    $target = $usb.Matches[0].Groups[1].Value
    Write-Host "==> 走 USB（$target）"
} else {
    & "$PSScriptRoot\phone-connect.ps1"
    if ($LASTEXITCODE -ne 0) { exit 1 }
    $ip = (& tailscale ip -4 'xiaomi-15-ultra-1' 2>$null | Select-Object -First 1)
    $target = "${ip}:5555"
}

Write-Host "==> 安装中..."
$out = (& $adb -s $target install -r $apk.FullName 2>&1 | Out-String)
if ($out -notmatch 'Success') {
    Write-Host $out
    if ($out -match 'UPDATE_INCOMPATIBLE') { Fail "手机上的 App 签名和这个包不一样，没装。别卸载重装（会丢本地数据），先找 Claude 看看。" }
    Fail "安装失败，上面是 adb 的原话"
}
Write-Host "[OK] 装好了。" -ForegroundColor Green
if ($stamp) { Write-Host "    到「我的 › 首选项」最底下，看到 $stamp 就是这一版。" }
