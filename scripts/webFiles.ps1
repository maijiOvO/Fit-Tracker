# 打包脚本共用：核对「两处的 web 文件是不是同一次构建」，读 .env.local 里的一个值。由 build-apk.ps1 点引用。

# 目录里的全部文件，相对路径，用 / 分隔
function Get-WebFiles([string]$Dir) {
    $root = (Resolve-Path $Dir).Path
    @(Get-ChildItem $root -Recurse -File -Force | ForEach-Object { $_.FullName.Substring($root.Length + 1).Replace('\', '/') })
}

# APK 里 assets/public/ 下的全部文件
function Get-ApkWebFiles([string]$Apk) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead($Apk)
    try {
        @($zip.Entries |
            Where-Object { $_.FullName -like 'assets/public/*' -and -not $_.FullName.EndsWith('/') } |
            ForEach-Object { $_.FullName.Substring('assets/public/'.Length) })
    } finally { $zip.Dispose() }
}

# 清单一样返回 $true；不一样就把差的那几个打出来。
# 三个差异是固定的：前两个由 Capacitor 注入，点文件被 aapt 排除在 APK 外
function Test-SameWebFiles($Files, $DistFiles) {
    $expected = @('cordova.js', 'cordova_plugins.js', 'fonts/.charset-hash')
    $odd = Compare-Object @($Files) @($DistFiles) | Where-Object { $expected -notcontains $_.InputObject }
    foreach ($o in $odd) { Write-Host "    $($o.InputObject) $($o.SideIndicator)" -ForegroundColor Red }
    return -not $odd
}

# 和 Vite 一样：等号两边可以有空格，值可以用单 / 双引号包着；注释掉的行不算
function Read-EnvLocal([string]$Name, [string]$File = '.env.local') {
    if (-not (Test-Path $File)) { return '' }
    foreach ($line in (Get-Content $File -Encoding utf8)) {
        if ($line -match "^\s*$Name\s*=\s*(.*?)\s*$") {
            $v = $matches[1]
            if ($v -match '^"(.*?)"' -or $v -match "^'(.*?)'") { return $matches[1] }
            return ($v -replace '\s+#.*$', '')
        }
    }
    return ''
}
