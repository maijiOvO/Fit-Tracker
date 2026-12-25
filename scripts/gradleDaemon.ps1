# 跑 gradle 之前的两件事：定好 JAVA_HOME；在调用方的输出管道之外先把 Gradle 守护进程拉起来。
# 由 build-apk / deploy-android / live-android 点引用，先 Use-JavaHome 再 Start-GradleDaemonDetached。

# 这台机器没独立装 JDK，用 Android Studio 自带的那个（JDK 21）。找不到就结束调用方脚本（退出码 1）。
function Use-JavaHome {
    if (-not $env:JAVA_HOME -or -not (Test-Path "$env:JAVA_HOME\bin\java.exe")) {
        $candidates = @(
            "D:\tools\Android_studio\install\jbr",
            "C:\Program Files\Android\Android Studio\jbr",
            "$env:LOCALAPPDATA\Programs\Android Studio\jbr"
        )
        $found = $candidates | Where-Object { Test-Path "$_\bin\java.exe" } | Select-Object -First 1
        if (-not $found) {
            Write-Host "[X] 找不到 JDK" -ForegroundColor Red
            Write-Host "    设置 JAVA_HOME，或改 scripts\gradleDaemon.ps1 里的 candidates 列表" -ForegroundColor Yellow
            exit 1
        }
        $env:JAVA_HOME = $found
    }
    Write-Host "[i] JAVA_HOME = $env:JAVA_HOME" -ForegroundColor DarkGray
}

# 为什么：守护进程若由本次构建新起，会继承调用方 stdout 管道的写端，构建完它常驻（默认空闲 3 小时），
# 管道永远不关。凡是「把输出接进管道再读到底」的调用方 —— `npm run apk:personal *> log`、
# Claude 的 Bash / PowerShell 工具、CI —— 都会在打印「完成。」之后无限挂住。
# 守护进程已经在跑时构建只是复用它，不挂。所以这里先在独立进程里起一个，后面的构建去复用。
#
# 注意 `Start-Process -Wait` 在 PowerShell 5.1 会连子孙进程一起等（守护进程正是子孙），
# 必须 -PassThru + WaitForExit()，只等 gradlew 本身。
# 调用前要已设好 JAVA_HOME（守护进程按 JDK 和 jvmargs 匹配，不一致构建时会另起一个，又会挂）。
function Start-GradleDaemonDetached([string]$AndroidDir) {
    $p = Start-Process -FilePath (Join-Path $AndroidDir 'gradlew.bat') -ArgumentList 'help', '-q' `
        -WorkingDirectory $AndroidDir -WindowStyle Hidden -PassThru
    $p.WaitForExit()
}
