# adb 装机的公共部分：认哪台手机、装 APK、装不上时说人话。
# 由 deploy-android / live-android / phone-connect / phone-install-latest / phone-gray-diag 点引用。
#
# 选好一台之后，对它的 adb 调用一律带 -s：线插着、无线也连着时是两台设备，不带就报 more than one device。
#
# ⚠️ 本文件必须存成 UTF-8 with BOM（PowerShell 5.1 否则按 ANSI 读中文）。

$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"

# 已授权在线的设备序列号；走网络的那种是「地址:端口」
function Get-AdbSerials {
    & $adb devices | Select-String -Pattern "^(\S+)\tdevice$" | ForEach-Object { $_.Matches[0].Groups[1].Value }
}

function Get-UsbSerials { Get-AdbSerials | Where-Object { $_ -notmatch ':\d+$' } }

# 挑一台：插着线的优先，没有就用网络连着的；一台都没有返回 $null。
# 同一类里不止一台就停下，不替人猜装到哪台上。
function Get-AdbTarget {
    $serials = @(Get-UsbSerials)
    if (-not $serials) { $serials = @(Get-AdbSerials) }
    if ($serials.Count -gt 1) {
        Write-Host "[X] 连着 $($serials.Count) 台设备（$($serials -join '，')），不知道该用哪台。断开多余的再跑。" -ForegroundColor Red
        exit 1
    }
    return $serials | Select-Object -First 1
}

# 覆盖安装（-r，保留数据）。adb 的原话照样打出来；装不上就按它的错误码说明怎么办，返回 $false。
function Install-PhoneApk([string]$Serial, [string]$Apk, [string]$Package) {
    # 调用方设了 Stop：PS 5.1 把 adb 写到 stderr 的那句失败原因包成 ErrorRecord，会在打出来之前就中止脚本
    $ErrorActionPreference = 'Continue'
    $lines = @(& $adb -s $Serial install -r $Apk 2>&1 | ForEach-Object { "$_" })
    $ok = $LASTEXITCODE -eq 0 -and ($lines -match 'Success')
    $lines | Where-Object { $_.Trim() } | ForEach-Object { Write-Host "    $_" }
    if (-not $ok) { Show-InstallAdvice ($lines -join "`n") $Serial $Package }
    return $ok
}

# 不把「卸载重装」当出路：单机版的数据只在手机里，卸载就没了。签名不一致时才说到卸载，并先说清会丢什么。
function Show-InstallAdvice([string]$AdbOutput, [string]$Serial, [string]$Package) {
    $m = [regex]::Match($AdbOutput, 'INSTALL_(?:PARSE_)?FAILED_\w+')
    $code = $m.Value
    Write-Host "`n[X] 没装上$(if ($code) { "（$code）" })，上面是 adb 的原话。手机上原来的数据没动。" -ForegroundColor Red
    $advice = switch -Regex ("$code`n$AdbOutput") {
        '^INSTALL_FAILED_UPDATE_INCOMPATIBLE|^INSTALL_PARSE_FAILED_INCONSISTENT_CERTIFICATES' {
            if ($Package -like '*.backuptest') {
                "手机上的测试包是用别的签名打的，没法覆盖。"
                "要换成这个包只能先卸掉测试包，里面的测试数据会全部删掉，要留的先在测试包里导出；正式版和它的数据不受影响："
                "    adb -s $Serial uninstall $Package"
            } else {
                "手机上的 App 和这个包签名不一样。先别卸载："
                "  - 手机上是正式签名的包：要更新就用正式签名打包（自用版 npm run gym:ship，单机版 npm run apk:solo），覆盖安装那个包。"
                "  - 只想试代码：打独立包名的测试包，和它并存（.claude\skills\android-build\SKILL.md 第 5 节末）。"
                "确定要换成这个签名，就只能先卸载，手机里这个 App 的数据会全部删掉："
                "  - 单机版：训练记录只存在手机里，没有备份就再也找不回来。"
                "  - NAS 版：没同步上去的改动、草稿、外观设置和备份文件夹的授权会丢。"
                "卸载前先在 App 里导出「完整备份（JSON）」，确认文件已经存到 App 外面、打得开，再动手。"
            }
            break
        }
        '^INSTALL_FAILED_VERSION_DOWNGRADE' {
            "手机上的版本比这个包新。这个包多半是旧代码打的：更新代码重新打包再装。"
            break
        }
        '^INSTALL_FAILED_(USER_RESTRICTED|ABORTED)' {
            "手机没放行这次安装。小米手机每次都要在手机上点「继续安装」：点亮并解锁屏幕，再跑一遍，弹窗出来就点。"
            "没弹窗的话，看开发者选项里的「USB 安装」开着没有。"
            break
        }
        '^INSTALL_FAILED_INSUFFICIENT_STORAGE' {
            "手机空间不够。清掉些别的东西再装，别清 fitlog 自己的数据。"
            break
        }
        '^INSTALL_FAILED_OLDER_SDK' {
            "手机的安卓版本太低，这个包装不了。"
            break
        }
        '^INSTALL_FAILED_INVALID_APK|^INSTALL_PARSE_FAILED_' {
            "APK 文件本身有问题（没打完、没签名或传坏了）。重新打包再装。"
            break
        }
        'device .*not found|device offline|device unauthorized|no devices|closed|protocol fault' {
            "和手机的连接断了。插着线就看手机上有没有弹「允许调试」；走无线就跑 npm run android:connect，再装一遍。"
            break
        }
        default { "这个错误没有现成的办法，按 adb 的原话查。别用卸载重装去试：卸载会删掉手机里这个 App 的数据。" }
    }
    $advice | ForEach-Object { Write-Host "    $_" -ForegroundColor Yellow }
}
