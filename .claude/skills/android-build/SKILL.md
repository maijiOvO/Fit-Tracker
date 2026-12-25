---
name: android-build
description: 把 fitlog 装到安卓手机上验证 —— 选路（静态包 / live reload / 只重装 / 造假数据用的测试包）、装机前预检、失败对照诊断。用户说「装到手机上」「打个包」「真机看看」「live 调界面」「隧道断了」「手机上怎么不更新」时用；gradle 构建报错、adb 装不上、APK 白屏也走这里。
---

# 装到安卓手机上

打包链路已经是脚本了 —— `scripts/deploy-android.ps1`（静态包）和 `scripts/live-android.ps1`
（live reload），里面有三道闸门：环境戳、live 残留、隧道残留。

**别绕过脚本手敲 `npx cap sync` + `gradlew`。** 闸门挡的正是那几种「构建全绿、装上去也能开，
但其实是坏包」的情况 —— 拿 dev / demo 的 dist 打出来的包缺 release 配置；带 `server.url` 的包离开
数据线纯白屏、不报错、不回落本地资源。这些从界面上根本看不出原因。

这份文档负责脚本装不下的部分：选哪条路、动手前查什么、报错了是哪个坑。

## 1. 先选路

| 想干什么 | 跑 |
|---|---|
| 要个离开数据线也能用的包（默认） | `npm run android` |
| 调界面，想改代码手机上秒刷 | `npm run android:live`（另一个终端得跑着 `npm run dev`）。装的是独立包名的测试包，和正式版并存；数据环境锁 prod，别拿它造假数据 |
| 拔插过数据线，live 不刷新了 | `npm run android:live -- -TunnelOnly` |
| 不插线（adb 走 tailscale），之后各条照常 | `npm run android:connect`（手机重启后要插一次线再跑） |
| 不占手机屏幕，在电脑窗口里操作 App | `npm run android:screen`（虚拟屏，关窗口 App 一起退） |
| APK 没变，只想重装一遍 | `npm run android:reinstall` |
| 要造假数据 / 不想碰真实记录 | **单机版测试包**，见第 5 节末「独立测试包」（已没有 `android:dev`，见下） |
| 手机上是正式签名包，想真机试一个分支 | **同上，单机版测试包**，和正式版并存；别卸正式版去装 `npm run android` 的 debug 包 |
| 把当前代码装进正式 App | 设好 `GYM_NOTE` 跑 `npm run gym:ship`（打 personal 正式包并换掉内网下载页上的包），再 `adb install -r` 同一个 APK 覆盖，不卸载 |

用户不在电脑旁（人在健身房、手机没插线）要装新版：走 `gym-hotfix` skill，`npm run gym:ship` 把包发到 tailnet 下载页。

**往手机上装正式 App 时，内网下载页的包必须一起换成同一个**（2026-11-23 用户定）：手机上装的和
下载页上放的永远是同一份代码，不出现「线装了新版、下载页还是旧包」。所以这条路只走 `gym:ship`，
不单独跑 `apk:personal`；`GYM_NOTE` 写用户看得懂的改动（见 gym-hotfix skill）。装完核对
`D:\Users\30257\fitlog-data\gym` 里那个 APK 和 `android\app\build\outputs\apk\personal\release\app-personal-release.apk` 哈希一致。
手机没连上线时照样发布，把下载页地址给用户，让他在手机上下载覆盖安装。
测试包（soloDebug / live）不是正式 App，不动下载页。

`npm run android` 打的是 **prod 数据环境**的静态包，连 NAS 真实数据。

⚠️ **原来的 `android:dev` 装到手机上照样是 prod、照样连真实 NAS。** 构建戳是 dev，但运行时
`services/appEnv.ts` 的 `isEnvLocked()` 对任何原生 App 都返回 true（2026-08-27 起），
`getDataEnv()` 直接给 prod，`window.__fitlog.env()` 读出来是 `{ env: 'prod', locked: true }`。
2026-10-20 备份验证时据此往「dev 包」里灌了 4 场假训练，差一点推进真实数据（及时 force-stop，NAS 核对未污染）。
**要在手机上造假数据，只能用没有 INTERNET 权限的 solo 测试包。**

所以 `android:dev` 已经删了，`deploy-android.ps1 -Dev` 会直接报错并指到这里。原生 App 锁 prod 是故意的，
不开「戳成 dev 就放行」的口子 —— 理由写在 `services/appEnv.ts` 文件头。

手机平时不插线也能装机验证：adb 走 tailscale（`scripts/phone-connect.ps1`），预检里 `adb devices` 没设备就先跑 `npm run android:connect`。
手机重启后网络调试会关掉，要插一次线再跑它。

### 反模式：live 模式下别跑 `npm run android`

正在用 live 调界面时，为了「看一眼新图标 / 新启动图」跑一次 `npm run android`，会**把 live 顶掉**：
装上去的是静态包，代码固化在 APK 里。而隧道还在、dev server 也还活着，于是现象是
**「一切看起来都正常，手机上就是不更新」** —— 极难往这个方向想。踩过一次。

live 包和静态包是从**同一份 `android/app/src/main/res/`** 编出来的，图标、启动图、原生配置照样
在里面。要看图标，`npm run android:live` 就够了。

装静态包前先看预检第 2 条；如果用户正在 live 开发，先问一句再装。

## 2. 动手前的三条预检

adb 不在 PATH 上，用全路径：`$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"`

1. **设备在不在** —— `& $adb devices`，要看到一行以 `device` 结尾。
   没有：先跑 `npm run android:connect`（无线，adb 走 tailscale）。还连不上多半是手机重启过或 Tailscale 没开，
   插上线再跑一次；插着线也没有，就看「开发者选项 → USB 调试」开了吗、弹的「允许调试」点了吗。
   （没设备也能出 APK，只是装不上；`deploy-android.ps1` 会把文件路径打出来。）
2. **当前是不是 live 态** —— `& $adb reverse --list`，出现 `tcp:3000` 说明隧道还在，
   多半正在 live 开发。这时要装静态包，先跟用户确认（见上面的反模式）。
3. **`CAP_LIVE_RELOAD` 有没有残留** —— 看 `$env:CAP_LIVE_RELOAD`。
   非空时跑 `npm run android` 会打出带 `server.url` 的包。`deploy-android.ps1` 的闸门会拦住并
   报错，但提前清掉能省一整轮构建：`$env:CAP_LIVE_RELOAD = $null`

## 3. 失败对照表

**`JAVA_HOME is not set`**
这台机器没独立装 JDK，用 Android Studio 自带的 `D:\tools\Android_studio\install\jbr`（JDK 21）。
Android Studio 装在非默认路径 `D:\tools\Android_studio\install`。
两个脚本都会自动探测这个位置，只有手敲 `gradlew` 才会撞到 → 走脚本。

**`Warning: Failed to read or create install properties file`**
这句话**极具误导性**。真实含义是「SDK 组件下载失败」，**不是权限问题** —— SDK 目录完全可写，
别再去查目录权限，这条路已经排除过了。
根因：Gradle 下载 SDK 走 `dl.google.com`，国内不通；项目里配的阿里云 maven 镜像**只对 Maven
依赖生效，管不到 SDK 下载**。本机也没装 `cmdline-tools`，所以连 `sdkmanager` CLI 都没有。
已装的组件只有 `platforms/android-36` + `build-tools/35.0.0`、`36.1.0`，版本正是照着它们钉的：
`compileSdk` 36 在 `android/variables.gradle`，build-tools 35.0.0 在 `android/build.gradle` 的 `subprojects` 块（管各插件模块）
和 `android/app/build.gradle`。正常构建一个字节都不用下。
所以看到这条错 = **有什么东西在要求下载新组件**。去查是谁动了 SDK 版本，别去修网络。

**`INSTALL_FAILED_UPDATE_INCOMPATIBLE`**
签名不一致：手机上那个包不是这台机器的 debug keystore 打的。
**先看手机上是不是正式签名的 personal 包**（2.1.0 起常态如此）：是的话**别卸**，试分支改打单机版测试包（第 1 节选路表）。
卸载会丢没同步上去的本地改动，试完还得把正式版装回去。2026-10-21 在这里提议卸载，被用户纠正。
只有手机上是**别台机器打的 debug 包**时，卸载重装才是安全的：`& $adb uninstall com.myron.fittracker`，然后重跑装机命令。
训练记录在 NAS 上，`src/hooks/useFitlogSync.ts` 启动时自动拉远端，`mergeByIdPreferNewer`
是并集合并、空本地删不掉远端。只存在本机的东西会丢，自动备份的文件夹要重新选，清单在 `docs/release-signing.md`「第一次装 personal 包会报签名不一致」。
（换一台机器构建会再次撞到这堵墙，同样处理。）

**装好了，手机上一片白**
- live 包：`npm run dev` 没起，或隧道断了 → `npm run android:live -- -TunnelOnly`
- 静态包：包里混进了 `server.url`（`CAP_LIVE_RELOAD` 残留），离开数据线必白 → 清变量重打

**日志已经打出「完成。」，命令却一直不返回**
本次构建新起的 Gradle 守护进程会让外层挂住，包其实已经打好。三个脚本都已在构建前调
`scripts/gradleDaemon.ps1` 预启动守护进程来避开；又挂了先查是不是谁绕过了它（比如手敲 `gradlew`）。
别为此杀进程重来，停掉挂着的命令、照样解包核对 APK 即可。

**「手机上就是不更新」**
先确认现在装的是哪种包。live 被静态包顶掉是最常见的原因，见第 1 节的反模式。

## 4. 不要做的事

- **不要动 `targetSdkVersion = 35`。** 它是刻意留的：`compileSdk` 只改可用 API，改 `target`
  才会真的改运行时行为（Android 15+ 强制 edge-to-edge），会打乱本项目的 safe-area 布局。
- **不要为了修构建去下 SDK 组件。** 国内下不动，而且当前版本组合本来就不需要下。
- **不要手敲 `cap sync` + `gradlew` 绕过脚本。** 等于自愿承担坏包风险。
- **不要手敲 `gradlew assemble*Release` 绕过 `npm run apk:*`。** 那五道闸门里有一道是
  解压 APK 扫凭据，它是唯一能证明「要发出去的这个文件没带 NAS 地址和 API key」的检查。

## 5. 正式签名包

调试装机走上面的 debug 路径。**要发出去的包**（`solo` / `personal` 两个变体、打包命令、五道闸门、
发版七步清单）只在 `docs/release-signing.md` 里维护，动手前读它。
别只跑打包命令就报完成：清单第 3 步（核对 APK 是当前代码构建的）和第 7 步（把工作区和手机恢复成 personal）最容易漏。

### 要在真机上验 solo 的行为，用 `soloDebug`

`soloRelease` 是 `debuggable=false`，**CDP 连不上**，界面驱动不了。
`soloDebug` 是同一个 flavor、同样没有 INTERNET 权限，但可调试：

```sh
cd android; .\gradlew.bat :app:assembleSoloDebug --console=plain
```

这是**验证专用的例外**——要发出去的包仍然只走 `npm run apk:solo`（闸门都在那条路上）。
装它会顶掉正式签名的 personal 包（签名不一致，先 `adb uninstall com.myron.fittracker`），
验完记得按清单第 7 步装回去。卸载会删掉手机里这个 App 的数据，所以默认用下面的独立测试包。

**独立测试包（不顶掉正式 App）**：设环境变量 `FITLOG_TEST_PKG=1` 再打 debug 包，applicationId 变成
`com.myron.fittracker.backuptest`，和正式 App 并存、数据完全分开 —— 卸载重装、灌假数据都碰不到真实记录。
配 solo 用（无联网权限，不会和 NAS 同步）：

```powershell
$env:JAVA_HOME = 'D:\tools\Android_studio\install\jbr'; $env:FITLOG_TEST_PKG = '1'; npm run build:solo; if ($?) { npx cap sync android }; if ($?) { cd android; .\gradlew.bat :app:assembleSoloDebug --console=plain }
```

验完 `adb uninstall com.myron.fittracker.backuptest`，并删掉它在公共目录留下的文件。
小米手机每次 USB 安装都要在手机上点「继续安装」，没人点会报 `INSTALL_FAILED_USER_RESTRICTED`。
worktree 里打包还要先从主仓拷 `android/local.properties`（否则 `SDK location not found`）。

solo 构建**不挂 `window.__fitlog` 探针**（`isOffline()` 时不挂），要读数据只能直接开
IndexedDB `FitLogDB-solo`。备份往返已于 2026-09-16 端到端验过，做法见知识库
`patterns\每一段都验过不等于整条验过.md`。

装新 Capacitor 插件之后必查一件事：

```sh
grep -n kotlin_version node_modules/@capacitor/<插件>/android/build.gradle
```

比 `android/variables.gradle` 里的 `kotlin_version` 高就必须抬上去 ——
低了是**运行时闪退、编译期无感**，而且普通 `adb logcat` 里没有，要 `adb logcat -b crash`。
