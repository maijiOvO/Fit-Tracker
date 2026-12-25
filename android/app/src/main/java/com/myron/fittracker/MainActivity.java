package com.myron.fittracker;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.PixelCopy;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.webkit.WebViewRenderProcess;

import androidx.lifecycle.Lifecycle;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

import org.json.JSONTokener;

import java.util.List;

public class MainActivity extends BridgeActivity {
    /**
     * 锁屏回来整屏发灰的看门狗（上架审查 C93）。
     *
     * 现象：练到一半锁屏，解锁后整屏灰，点一下屏幕才恢复。灰的是原生窗口的底色（深色模式 #303030），也就是 WebView 没画进窗口。
     * 日志坐实四次（2026-12-01 20:49、12-04 20:03、12-04 20:45、12-07 17:50，HyperOS 3 / WebView 158）：网页照常出帧、回话，
     * 窗口截图整片底色，invalidate 和藏显 WebView 都救不回；前三次是下一次手指按下的瞬间恢复，第四次是 heal 第一档（补一次触摸）救回的。
     * 都发生在锁屏时手指还按着之后，但这样锁屏多数时候没事；为什么 WebView 回来就不画，根因未定。
     * closeTouch 没见到收益：加上它之后 12-07 仍灰了一次、点不动一次。
     * 调查全文（证据、排除过的假设、下一步取证）在仓库外 fitlog-audit-2026-12-08/gray/gray-research.md。
     * 另一种没取到证的可能：小米在后台用 cgroup 冻结渲染进程，解冻后不出帧 —— 下面的看门狗防的是这种。
     * 做法：回前台后第一次拿到焦点时向 WebView 要一帧（postVisualStateCallback），6 秒没回话就结束渲染进程，
     * onRenderProcessGone 里重建 Activity —— 页面冷加载，进行中的训练从本机库接回（services/workbenchPersist）。
     * 防误救：只在回前台后第一次拿到焦点时上弦，以及回前台 2 分钟内焦点被系统浮层抢走又拿回来时（冷启动首屏、平时下拉通知栏不算；
     * 不用 onResume，它可能在锁屏界面后面就被调到）；
     * 60 秒内只救一次 / 只重建一次，防「崩溃 → 重建」死循环。
     *
     * 另一种：画面在、点不动（2026-11-30、12-07 17:58）。12-07 那次触摸进了网页（touchstart / touchend 照收），浏览器却不再出 click，
     * 换页面也一样，清后台才好；前一次进后台是手掌压着左边缘锁的屏。11-30 那次还没有网页侧计数，触摸进没进网页不知道。根因未定，两种猜测：
     * - 残留触点（可能性大）：锁屏时有一个触点网页没收到它的结束，之后单指点网页都看到两指，index.html 的多指拦截把 click 吃掉。
     *   原生记 stale touch 就是取这个证；只记，不自救 —— DEAD_TAP_JS 数不到这种（只认单指），unstick 不会出手。
     * - WebView 把触摸认成手势的那一层卡住：对策见 DEAD_TAP_JS / unstick。
     *
     * 取证：生命周期、看门狗结论、回前台 15 秒内每秒一次的页面探测（之后到 2 分钟内每次按下补探一次）、触摸 / 返回键、
     * 主线程卡住 / 整个进程被冻结（心跳线程）、窗口截图采样（画面是不是一片单色）、音量键标记、上一个进程的退出原因，
     * 全部写进本机诊断日志（DiagLog），事后在首选项里导出，用 scripts/diag-read.mjs 按「每次回前台」切段读。
     */
    private static final String TAG = "FitlogWebView";
    private static final long FRAME_TIMEOUT_MS = 6000;
    private static final long COOLDOWN_MS = 60_000;
    /** 回前台后探测几秒、这段时间里的触摸逐条记 */
    private static final int PROBE_COUNT = 15;
    private static final long EPISODE_MS = 120_000;
    /** 15 次定时探测之后，按下后隔多久补探（等这次触摸进了网页再看计数），两次补探至少隔多久 */
    private static final long TOUCH_PROBE_DELAY_MS = 300;
    private static final long TOUCH_PROBE_GAP_MS = 1000;
    /**
     * 心跳线程多久醒一次；自己睡过头超过 STALL_MS = 整个进程停过（uptime 不含深睡，前台时不会深睡），
     * 主线程超过 MAIN_BLOCK_MS 没处理消息 = 主线程卡住
     */
    private static final long HEARTBEAT_MS = 500;
    private static final long STALL_MS = 2500;
    private static final long MAIN_BLOCK_MS = 2000;
    /**
     * 窗口截图采样：回前台后头几秒密采（灰屏人只看得到最后几秒、起点不知道，得 App 自己判断那一刻是不是灰），之后跟着每次探测采。
     * 缩成 SNAP_W×SNAP_H 只看颜色分布：网页在画但人眼是灰的，截图是正常内容 → 系统合成那层；截图就是一片单色 → App 窗口没把 WebView 画进去。
     */
    private static final long[] SNAP_EARLY_MS = {100, 300, 600, 1500, 2500};
    private static final int SNAP_W = 48;
    private static final int SNAP_H = 106;
    /**
     * 自救：回前台头 HEAL_WINDOW_MS 内截图单色占比 ≥ FLAT_UNI（和 scripts/diag-read.mjs 的 SNAP_UNI 同一个数），就按 heal() 的三档依次试，
     * 两档之间至少隔 HEAL_CHECK_MS、中间截一张看上一档救没救回来，日志里才分得清是哪一档起的作用。
     */
    private static final int FLAT_UNI = 97;
    private static final long HEAL_WINDOW_MS = 3000;
    private static final int HEAL_MAX = 3;
    private static final long HEAL_CHECK_MS = 300;
    /** 整页不透明度抖一下再还原：页面没变化时渲染进程不会交新帧，这样逼它交一帧 */
    private static final String REPAINT_JS = "(function(){var s=document.documentElement.style,o=s.opacity;s.opacity='0.999';"
        + "requestAnimationFrame(function(){requestAnimationFrame(function(){s.opacity=o})})})()";
    /** 静态的：recreate 之后也记得 */
    private static long lastRescueAt = -COOLDOWN_MS;
    private static long lastRecreateAt = -COOLDOWN_MS;

    /**
     * 页面探测：可见性、上一次探测之后 rAF 跑没跑（-1 = 第一次，没有上一次）、屏幕中心是谁、它外面最近的 fixed 层、弹窗个数。
     * 区分「遮罩残留」（中心落在一层 fixed 上）和「页面没在画」（rAF 不跑 / 不回话）。
     */
    private static final String PROBE_JS = "(function(){var r=window.__fdRaf===undefined?-1:window.__fdRaf;window.__fdRaf=0;"
        + "requestAnimationFrame(function(){window.__fdRaf=1});"
        + "function d(x){if(!x)return'null';var s=x.tagName.toLowerCase(),t=x.getAttribute('data-testid');if(t)s+='#'+t;"
        + "var c=typeof x.className==='string'?x.className.trim().split(/\\s+/).slice(0,3).join('.'):'';if(c)s+='.'+c;return s}"
        + "var w=innerWidth,h=innerHeight,e=document.elementFromPoint(w/2,h/2),f=e;"
        + "while(f&&f!==document.body&&getComputedStyle(f).position!=='fixed')f=f.parentElement;"
        + "return JSON.stringify({v:document.visibilityState,raf:r,c:d(e),fx:f&&f!==document.body?d(f):'',"
        + "dlg:document.querySelectorAll('[role=dialog],[aria-modal=true]').length,w:w,h:h,"
        + "t:window.__fdT||null,lt:window.__fdLt?d(window.__fdLt):''})})()";

    /**
     * 这一下短按浏览器该出 click 却没出，dd 加一；来一次 click 清零（在 TOUCH_COUNT_JS 里）。mt = 同时按着的手指数见过的最大值
     *（单指点却是 2 = 上一次触摸没收尾、还挂在网页里；这种短按不数，见 st）。
     * 只数没有别的解释的：单指、300ms 内抬起、位移 6px 内（比浏览器约 8px 的触摸容差紧）、touchstart / touchend 都没被页面
     * preventDefault（useTap 的控件自己判点击，本来就不出 click）、不在禁用控件上（禁用的按钮不发 click）、
     * 按下前半秒到判定时页面都没滚（点一下停住惯性滚动不出 click）。
     * 挂在冒泡阶段：页面的处理函数先跑完，defaultPrevented 才是最后的结果。抬手后等 500ms 看 click 来不来。
     */
    private static final String DEAD_TAP_JS = "var s=null,sc=0;"
        + "window.addEventListener('scroll',function(){sc=Date.now()},{capture:true,passive:true});"
        + "window.addEventListener('touchstart',function(e){var t=e.touches,T=window.__fdT;if(t.length>T.mt)T.mt=t.length;"
        + "s=t.length===1?{x:t[0].clientX,y:t[0].clientY,at:Date.now(),pv:e.defaultPrevented,el:e.target}:null},{passive:true});"
        + "window.addEventListener('touchend',function(e){var a=s,c=e.changedTouches[0],T=window.__fdT;s=null;"
        + "if(!a||!c||e.touches.length||a.pv||e.defaultPrevented)return;"
        + "if(Date.now()-a.at>300||Math.abs(c.clientX-a.x)>6||Math.abs(c.clientY-a.y)>6||a.at-sc<500)return;"
        + "if(a.el&&a.el.closest&&a.el.closest(':disabled'))return;"
        + "var k=T.ck;setTimeout(function(){if(window.__fdT===T&&T.ck===k&&sc<a.at)T.dd++},500)},{passive:true});";

    /**
     * 回前台时装上（只装一次）并清零网页侧的触摸计数，探测把它带回来：原生记到的触摸网页收到了几次、变没变成 click。
     * 2026-11-30 那次「画面在、JS 回话、触摸全无反应」分不清触摸是没进网页，还是进了网页没起作用，补的就是这一刀。
     * st = 最近一次抬起 / 取消之后网页还认为按着的触点数，和原生「手指全抬起了」对照，见 deadCheck。
     */
    private static final String TOUCH_COUNT_JS = "(function(){if(!window.__fdT){"
        + "['touchstart','touchend','touchcancel','click'].forEach(function(n,i){var k=['ts','te','tc','ck'][i];"
        + "window.addEventListener(n,function(e){window.__fdT[k]++;if(i===0)window.__fdLt=e.target;"
        + "if(i===1||i===2)window.__fdT.st=e.touches.length;if(i===3)window.__fdT.dd=0},"
        + "{capture:true,passive:true})});"
        + DEAD_TAP_JS + "}"
        + "window.__fdT={ts:0,te:0,tc:0,ck:0,mt:0,dd:0,st:0};window.__fdLt=null})()";

    /**
     * 点不动自救：页面数「连着几下短按没出 click」（dd，见 DEAD_TAP_JS），抬手后 DEAD_CHECK_MS 来读，到 DEAD_TAPS 下就按 unstick() 的三档试，
     * 一档之后清零重数，两档之间至少隔 UNSTICK_GAP_MS。只在回前台后的观察窗口（EPISODE_MS）里管：两次都是一回来就点不动。
     */
    private static final int DEAD_TAPS = 2;
    private static final long DEAD_CHECK_MS = 700;
    private static final long UNSTICK_GAP_MS = 1500;
    /** 回「dd,ck,st」：ck 用来看上一档之后 click 回来没有，st 只进日志 */
    private static final String DEAD_READ_JS = "(function(){var t=window.__fdT;return t?t.dd+','+t.ck+','+t.st:'0,0,0'})()";
    private static final String DEAD_RESET_JS = "(function(){if(window.__fdT)window.__fdT.dd=0})()";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean wasPaused = false;
    private boolean recreatePending = false;
    private long armedAt = 0;
    private Runnable watchdog;
    /** 当前这次回前台的起点（uptime）；0 = 不在回前台后的观察窗口里 */
    private long episodeAt = 0;
    private int probeSeq = 0;
    /** 本次回前台的探测编号（定时和补探共用），上一次发探测的时刻 */
    private int probeN = 0;
    private long lastProbeAt = 0;
    private Thread heartbeat;
    /** 主线程最近一次处理心跳消息的时刻；心跳消息还在排队就不再投 */
    private volatile long mainBeatAt = 0;
    private volatile boolean mainPingQueued = false;
    /** 截图回调和像素统计放这条线程，不占主线程 */
    private HandlerThread snapThread;
    private Handler snapHandler;
    /** 本次回前台已经自救了几次、上一次是什么时候 */
    private int healN = 0;
    private long lastHealAt = 0;
    /** 本次回前台点不动已经救了几档、上一档是什么时候、那时网页的 click 计数（之后涨了 = 救回来了，档位归零） */
    private int unstickN = 0;
    private long lastUnstickAt = 0;
    private int ckAtUnstick = 0;
    /** 手指按下了还没收到 UP / CANCEL：锁屏那一刻要是还开着，记一笔（怀疑没收尾的触摸把 WebView 的输入卡住） */
    private boolean touchOpen = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        DiagLog.init(getApplicationContext());
        String ver;
        try {
            // AGP 8 默认不生成 BuildConfig，从包信息取
            ver = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            ver = "?";
        }
        DiagLog.log("create v=" + ver + " api=" + Build.VERSION.SDK_INT + " " + Build.MANUFACTURER + " " + Build.MODEL
            + " restored=" + (savedInstanceState != null) + " taskRoot=" + isTaskRoot());
        logExitReasons();
        // 本地插件（不在 node_modules 里）要在 super.onCreate 之前注册
        registerPlugin(FitlogFolderPlugin.class);
        registerPlugin(FitlogDiagPlugin.class);
        super.onCreate(savedInstanceState);
        // 没有可用的 WebView 时 BridgeActivity 换成提示布局提前返回，bridge 为空
        if (bridge == null) {
            DiagLog.log("no bridge (no usable WebView)");
            return;
        }
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                Log.w(TAG, "render process gone, didCrash=" + detail.didCrash());
                DiagLog.log("render gone crash=" + detail.didCrash() + " prio=" + detail.rendererPriorityAtExit());
                long now = SystemClock.elapsedRealtime();
                // 60 秒内已经因此重建过：交还系统默认处理（杀掉整个 App，下次冷启动），不再循环
                if (now - lastRecreateAt < COOLDOWN_MS) {
                    DiagLog.log("render gone within cooldown, let system kill app");
                    return false;
                }
                lastRecreateAt = now;
                if (getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
                    DiagLog.log("recreate");
                    recreate();
                } else {
                    DiagLog.log("recreate pending until resume");
                    recreatePending = true;
                }
                return true;
            }
        });
    }

    /**
     * 清单是 singleTop：先在安装器里点「打开」（实例落在安装器的任务里）、再点桌面图标，系统会在 App 的任务里再起一个
     * MainActivity —— 两个 WebView 同时写 IndexedDB。不是任务根、又是桌面图标那种 MAIN + LAUNCHER 启动的，直接结束，不建 Bridge。
     * BridgeActivity 的各个生命周期方法都判了 bridge 为空，跳过 load 是安全的。
     */
    @Override
    protected void load() {
        Intent intent = getIntent();
        if (!isTaskRoot() && intent != null && Intent.ACTION_MAIN.equals(intent.getAction()) && intent.hasCategory(Intent.CATEGORY_LAUNCHER)) {
            DiagLog.log("duplicate launcher instance, finish");
            finish();
            return;
        }
        super.load();
    }

    @Override
    public void onStart() {
        super.onStart();
        DiagLog.log("start");
        startHeartbeat();
    }

    @Override
    public void onResume() {
        super.onResume();
        DiagLog.log("resume");
        // 恢复到拿到焦点之间有一两百毫秒，arm() 的第一张截图在拿到焦点之后：这一段灰不灰以前看不到（记成 snap -）
        snap();
        if (recreatePending) {
            recreatePending = false;
            DiagLog.log("recreate (pending)");
            recreate();
        }
    }

    @Override
    public void onPause() {
        DiagLog.log(touchOpen ? "pause touch-open" : "pause");
        if (touchOpen) closeTouch();
        super.onPause();
        wasPaused = true;
        disarm();
        episodeAt = 0;
    }

    @Override
    public void onStop() {
        super.onStop();
        DiagLog.log("stop");
        disarm();
        stopHeartbeat();
    }

    @Override
    public void onDestroy() {
        DiagLog.log("destroy finishing=" + isFinishing());
        disarm();
        if (snapThread != null) snapThread.quitSafely();
        super.onDestroy();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        DiagLog.log("trim " + level);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        DiagLog.log(hasFocus ? "focus+" : "focus-");
        if (!hasFocus) {
            disarm();
            return;
        }
        if (wasPaused) {
            wasPaused = false;
            arm(false);
            return;
        }
        // 回前台后又被通知栏 / 控制中心 / 系统浮层抢走焦点、收起后拿回来：这段正是最可能灰的时候，接着探，不然日志一片空白
        if (episodeAt != 0 && SystemClock.uptimeMillis() - episodeAt < EPISODE_MS) arm(true);
    }

    /**
     * 回前台后的按下 / 抬起 / 取消逐条记（灰屏时你戳屏幕就是时间标记），按下带 CSS 像素坐标；平时不记，免得日志被正常操作撑满。
     * 有没有收尾（touchOpen）任何时候都跟踪。
     */
    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        int a = ev.getActionMasked();
        if (a == MotionEvent.ACTION_DOWN) touchOpen = true;
        else if (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) touchOpen = false;
        if (episodeAt != 0 && SystemClock.uptimeMillis() - episodeAt < EPISODE_MS) {
            String at = "+" + (SystemClock.uptimeMillis() - episodeAt) + "ms";
            if (a == MotionEvent.ACTION_DOWN) {
                float dp = getResources().getDisplayMetrics().density;
                DiagLog.log("touch " + at + " @" + Math.round(ev.getX() / dp) + "," + Math.round(ev.getY() / dp));
                touchProbe();
            } else if (a == MotionEvent.ACTION_UP) {
                DiagLog.log("touch up " + at);
                deadCheck();
            }
            else if (a == MotionEvent.ACTION_CANCEL) DiagLog.log("touch cancel " + at);
        }
        return super.dispatchTouchEvent(ev);
    }

    /**
     * 进后台时手指还按着：趁窗口还没停，先给整棵视图树发一个取消，把 WebView 手里这次触摸收掉。
     * 不收的话窗口先停，后面的移动被系统丢掉、抬起变成取消才送到，12-04 两次灰屏前都是这样。
     * 没见到收益（见类注释），而且只取消 0 号手指：多指按着锁屏时，别的手指在网页里可能就没了结束。等 stale touch 的日志坐实再改。
     * 之后真的移动 / 抬起到了也找不到接收的视图，WebView 不会再收到。
     */
    private void closeTouch() {
        long t = SystemClock.uptimeMillis();
        MotionEvent ev = MotionEvent.obtain(t, t, MotionEvent.ACTION_CANCEL, 0, 0, 0);
        ev.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        getWindow().superDispatchTouchEvent(ev);
        ev.recycle();
        DiagLog.log("touch closed at pause");
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent ev) {
        int k = ev.getKeyCode();
        if (k == KeyEvent.KEYCODE_BACK && ev.getAction() == KeyEvent.ACTION_UP) DiagLog.log("key back");
        // 音量键 = 「我现在看到灰屏」的标记，顺手截一张；不拦，音量照常调
        if ((k == KeyEvent.KEYCODE_VOLUME_UP || k == KeyEvent.KEYCODE_VOLUME_DOWN)
            && ev.getAction() == KeyEvent.ACTION_DOWN && ev.getRepeatCount() == 0) {
            DiagLog.log("key vol");
            snap();
        }
        return super.dispatchKeyEvent(ev);
    }

    /** refocus：没进后台、只是焦点被抢走又回来；观察窗口顺延，看门狗照样上弦 */
    private void arm(boolean refocus) {
        if (bridge == null) return;
        final WebView wv = bridge.getWebView();
        if (wv == null) return;
        disarm();
        final long id = SystemClock.uptimeMillis();
        armedAt = id;
        episodeAt = id;
        DiagLog.log(refocus ? "refocus" : "back to front");
        // 2026-12-01 插着线怎么锁屏都复现不了，灰的那次电量 9%、没插线：每次回来记电量 / 充电 / 省电模式，攒几次对一下
        BatteryManager bm = (BatteryManager) getSystemService(Context.BATTERY_SERVICE);
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        DiagLog.log("env batt=" + bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            + " plug=" + (bm.isCharging() ? 1 : 0) + " save=" + (pm.isPowerSaveMode() ? 1 : 0));
        wv.evaluateJavascript(TOUCH_COUNT_JS, null);
        wv.postVisualStateCallback(id, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long requestId) {
                if (requestId != armedAt) return;
                long ms = SystemClock.uptimeMillis() - requestId;
                Log.i(TAG, "frame after resume: " + ms + "ms");
                DiagLog.log("frame " + ms + "ms");
                disarmWatchdog();
            }
        });
        watchdog = () -> {
            watchdog = null;
            if (!hasWindowFocus()) return;
            Log.w(TAG, "no frame " + FRAME_TIMEOUT_MS + "ms after resume");
            DiagLog.log("no frame " + FRAME_TIMEOUT_MS + "ms");
            rescue(wv);
        };
        handler.postDelayed(watchdog, FRAME_TIMEOUT_MS);
        probeSeq++;
        probeN = 0;
        healN = 0;
        lastHealAt = 0;
        // 焦点被抢走又回来不从头数：不然下拉一次通知栏就回到第一档。网页计数这时清零了，对照值跟着清
        if (!refocus) unstickN = 0;
        ckAtUnstick = 0;
        scheduleProbe(wv, probeSeq, 1);
        final int seq = probeSeq;
        for (long d : SNAP_EARLY_MS) {
            handler.postDelayed(() -> {
                if (seq == probeSeq && episodeAt != 0) snap();
            }, d);
        }
    }

    /** 每秒探一次页面，探 PROBE_COUNT 次；上一次没回话也照发，日志里看得出哪几次石沉大海 */
    private void scheduleProbe(final WebView wv, final int seq, final int n) {
        handler.postDelayed(() -> {
            if (seq != probeSeq || episodeAt == 0) return;
            sendProbe(wv, false);
            if (n < PROBE_COUNT) scheduleProbe(wv, seq, n + 1);
        }, 1000);
    }

    /**
     * 定时探测停了之后，回前台 2 分钟内每次按下补探一次：2026-12-01 那次灰屏正落在第 15 次探测之后，只记到触摸、不知道网页画没画。
     * 补探多要一帧：触摸后网页没出帧，就是渲染那头冻住了。
     */
    private void touchProbe() {
        if (bridge == null || probeN < PROBE_COUNT) return;
        final WebView wv = bridge.getWebView();
        if (wv == null || SystemClock.uptimeMillis() - lastProbeAt < TOUCH_PROBE_GAP_MS) return;
        lastProbeAt = SystemClock.uptimeMillis();
        final int seq = probeSeq;
        handler.postDelayed(() -> {
            if (seq == probeSeq && episodeAt != 0) sendProbe(wv, true);
        }, TOUCH_PROBE_DELAY_MS);
    }

    private void sendProbe(final WebView wv, boolean touch) {
        final int n = ++probeN;
        final long sent = SystemClock.uptimeMillis();
        lastProbeAt = sent;
        DiagLog.log("probe " + n + " sent +" + (sent - episodeAt) + "ms" + (touch ? " touch" : ""));
        wv.evaluateJavascript(PROBE_JS, result -> {
            String body = result;
            try {
                Object v = new JSONTokener(result).nextValue();
                if (v instanceof String) body = (String) v;
            } catch (Exception ignored) {
                // 原样记
            }
            DiagLog.log("probe " + n + " rtt=" + (SystemClock.uptimeMillis() - sent) + "ms " + body);
        });
        snap();
        if (touch) {
            wv.postVisualStateCallback(sent, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long requestId) {
                    DiagLog.log("probe " + n + " frame " + (SystemClock.uptimeMillis() - requestId) + "ms");
                }
            });
        }
    }

    /** 截一张窗口缩略图，记 snap +Nms uni=单色占比% dom=占比最多的颜色 mid=中心点颜色；截不到记 err=PixelCopy 结果码 */
    private void snap() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (snapThread == null) {
            snapThread = new HandlerThread("fitlog-snap");
            snapThread.start();
            snapHandler = new Handler(snapThread.getLooper());
        }
        final long since = episodeAt == 0 ? -1 : SystemClock.uptimeMillis() - episodeAt;
        final String at = since < 0 ? "-" : "+" + since + "ms";
        final int seq = probeSeq;
        final Bitmap bm = Bitmap.createBitmap(SNAP_W, SNAP_H, Bitmap.Config.ARGB_8888);
        try {
            PixelCopy.request(getWindow(), bm, r -> {
                if (r != PixelCopy.SUCCESS) {
                    DiagLog.log("snap " + at + " err=" + r);
                } else {
                    int[] st = stats(bm);
                    DiagLog.log("snap " + at + " uni=" + st[0] + " dom=#" + String.format("%03x", st[1])
                        + " mid=#" + String.format("%06x", st[2]));
                    if (st[0] >= FLAT_UNI && since >= 0 && since < HEAL_WINDOW_MS) handler.post(() -> heal(seq));
                }
                bm.recycle();
            }, snapHandler);
        } catch (IllegalArgumentException e) {
            // 窗口此刻没有 surface
            DiagLog.log("snap " + at + " no surface");
            bm.recycle();
        }
    }

    /**
     * 三档，一次比一次重：
     * 1 tap —— 往 WebView 左上角送一组按下 + 取消。前三次灰屏都是手指按下的瞬间恢复，这一档照着它做，第四次就是它救回的；取消不会变成点击。
     * 2 jsframe —— 让页面交一帧（REPAINT_JS）。
     * 3 wvresume —— WebView 走一遍 onPause / onResume，网页会收到一次 hidden → visible。
     * 手指正按着时不试：真的触摸自己就能救，再送一组假的会搅乱这次手势。
     * invalidate 和藏显 WebView 试过两次都没用（12-04），不再试。
     */
    private void heal(int seq) {
        long now = SystemClock.uptimeMillis();
        if (seq != probeSeq || episodeAt == 0 || healN >= HEAL_MAX || touchOpen || bridge == null) return;
        if (healN > 0 && now - lastHealAt < HEAL_CHECK_MS) return;
        final WebView wv = bridge.getWebView();
        if (wv == null) return;
        healN++;
        lastHealAt = now;
        if (healN == 1) {
            DiagLog.log("heal 1 tap");
            for (int action : new int[] {MotionEvent.ACTION_DOWN, MotionEvent.ACTION_CANCEL}) {
                MotionEvent ev = MotionEvent.obtain(now, now, action, 1f, 1f, 0);
                ev.setSource(InputDevice.SOURCE_TOUCHSCREEN);
                wv.dispatchTouchEvent(ev);
                ev.recycle();
            }
        } else if (healN == 2) {
            DiagLog.log("heal 2 jsframe");
            wv.evaluateJavascript(REPAINT_JS, null);
        } else {
            DiagLog.log("heal 3 wvresume");
            wv.onPause();
            wv.onResume();
        }
        handler.postDelayed(() -> {
            if (seq == probeSeq && episodeAt != 0) snap();
        }, HEAL_CHECK_MS);
    }

    /**
     * 最后一根手指抬起后读页面的计数。dd（连着几下短按没出 click）够数就救一档。
     * st > 0 = 原生这边手指全抬了、网页却还认为有触点按着，就是残留触点：只记一笔，不自救。
     * 手掌还压着屏幕时不会误记：那样抬手是 ACTION_POINTER_UP，不走这里。
     */
    private void deadCheck() {
        if (bridge == null) return;
        final WebView wv = bridge.getWebView();
        if (wv == null) return;
        final int seq = probeSeq;
        handler.postDelayed(() -> {
            if (seq != probeSeq || episodeAt == 0) return;
            wv.evaluateJavascript(DEAD_READ_JS, r -> {
                if (seq != probeSeq || episodeAt == 0) return;
                int dd, ck, st;
                try {
                    String[] p = r.replace("\"", "").split(",");
                    dd = Integer.parseInt(p[0]);
                    ck = Integer.parseInt(p[1]);
                    st = Integer.parseInt(p[2]);
                } catch (RuntimeException e) {
                    return;
                }
                // 等的这会儿又按下了就不比：网页看到的可能是新的这根手指
                if (st > 0 && !touchOpen) DiagLog.log("stale touch web=" + st + " ck=" + ck);
                if (unstickN > 0 && ck > ckAtUnstick) {
                    DiagLog.log("unstick ok after " + unstickN);
                    unstickN = 0;
                }
                if (dd >= DEAD_TAPS) unstick(wv, dd, ck);
            });
        }, DEAD_CHECK_MS);
    }

    /**
     * 三档，一次比一次重，哪一档之后 dd 不再涨就是哪一档起的作用：
     * 1 focus —— 让 WebView 以为窗口丢了一次焦点又拿回来（Chromium 丢焦点时会重置手势识别）。
     * 2 wvresume —— WebView 走一遍 onPause / onResume。
     * 3 recreate —— 重建 Activity，换一个新的 WebView：页面冷加载，进行中的训练从本机库接回。前两档没证实过，这一档一定管用。
     * 手指正按着时不动：等这次抬手之后的那次检查再说。
     */
    private void unstick(WebView wv, int dd, int ck) {
        long now = SystemClock.uptimeMillis();
        if (touchOpen || now - lastUnstickAt < UNSTICK_GAP_MS) return;
        lastUnstickAt = now;
        ckAtUnstick = ck;
        unstickN++;
        wv.evaluateJavascript(DEAD_RESET_JS, null);
        if (unstickN == 1) {
            DiagLog.log("unstick 1 focus dd=" + dd);
            wv.onWindowFocusChanged(false);
            wv.onWindowFocusChanged(true);
        } else if (unstickN == 2) {
            DiagLog.log("unstick 2 wvresume dd=" + dd);
            wv.onPause();
            wv.onResume();
        } else {
            long real = SystemClock.elapsedRealtime();
            if (real - lastRecreateAt < COOLDOWN_MS) {
                DiagLog.log("unstick 3 skipped, recreated " + (real - lastRecreateAt) + "ms ago");
                return;
            }
            lastRecreateAt = real;
            DiagLog.log("unstick 3 recreate dd=" + dd);
            recreate();
        }
    }

    /** {单色占比%, 占比最多的桶（每通道高 4 位）, 中心点颜色}：每通道取高 4 位归桶，数最多的那个桶占多少 */
    private static int[] stats(Bitmap bm) {
        int w = bm.getWidth(), h = bm.getHeight();
        int[] px = new int[w * h];
        bm.getPixels(px, 0, w, 0, 0, w, h);
        int[] count = new int[4096];
        int best = 0;
        for (int c : px) {
            int key = ((c >> 12) & 0xF00) | ((c >> 8) & 0xF0) | ((c >> 4) & 0xF);
            if (++count[key] > count[best]) best = key;
        }
        return new int[] {count[best] * 100 / px.length, best, px[(h / 2) * w + w / 2] & 0xFFFFFF};
    }

    /**
     * 心跳线程（onStart 到 onStop 之间跑）：页面探测和触摸日志都靠主线程，主线程卡住、或整个进程被系统冻结时一个字都记不下，
     * 跟「没人碰屏幕」分不出来。后台线程每 HEARTBEAT_MS 醒一次：
     * 自己睡过头 → 整个进程停过，解冻后记 stall；主线程迟迟不处理投过去的心跳消息 → 记 main blocked，恢复后记 main back。
     */
    private void startHeartbeat() {
        if (heartbeat != null) return;
        mainBeatAt = SystemClock.uptimeMillis();
        mainPingQueued = false;
        final Runnable ping = () -> {
            mainBeatAt = SystemClock.uptimeMillis();
            mainPingQueued = false;
        };
        heartbeat = new Thread(() -> {
            long prev = SystemClock.uptimeMillis();
            long blockedSince = 0;
            while (!Thread.currentThread().isInterrupted()) {
                try {
                    Thread.sleep(HEARTBEAT_MS);
                } catch (InterruptedException e) {
                    return;
                }
                long now = SystemClock.uptimeMillis();
                if (now - prev > STALL_MS) {
                    DiagLog.log("stall " + (now - prev) + "ms");
                    // 整个进程停过，主线程自然也没处理消息，不算它卡
                    mainBeatAt = now;
                }
                prev = now;
                long lag = now - mainBeatAt;
                if (blockedSince == 0 && lag > MAIN_BLOCK_MS) {
                    blockedSince = mainBeatAt;
                    DiagLog.log("main blocked " + lag + "ms");
                } else if (blockedSince != 0 && lag <= MAIN_BLOCK_MS) {
                    DiagLog.log("main back after " + (mainBeatAt - blockedSince) + "ms");
                    blockedSince = 0;
                }
                if (!mainPingQueued) {
                    mainPingQueued = true;
                    handler.post(ping);
                }
            }
        }, "fitlog-heartbeat");
        heartbeat.setDaemon(true);
        heartbeat.start();
    }

    private void stopHeartbeat() {
        if (heartbeat == null) return;
        heartbeat.interrupt();
        heartbeat = null;
    }

    /** 失焦 / 进后台：看门狗和探测一起停 */
    private void disarm() {
        disarmWatchdog();
        probeSeq++;
    }

    private void disarmWatchdog() {
        if (watchdog != null) handler.removeCallbacks(watchdog);
        watchdog = null;
        armedAt = 0;
    }

    /** 渲染进程冻住或卡死时，reload / 新建 WebView 用的还是同一个进程，没用：只能结束它，走 onRenderProcessGone 重建 */
    private void rescue(WebView wv) {
        long now = SystemClock.elapsedRealtime();
        if (now - lastRescueAt < COOLDOWN_MS) {
            Log.w(TAG, "rescued within " + COOLDOWN_MS + "ms, log only");
            DiagLog.log("rescue skipped (cooldown)");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            WebViewRenderProcess p = wv.getWebViewRenderProcess();
            if (p != null) {
                lastRescueAt = now;
                Log.w(TAG, "terminate render process");
                boolean ok = p.terminate();
                DiagLog.log("terminate render process ok=" + ok);
                return;
            }
        }
        Log.w(TAG, "no render process handle (API " + Build.VERSION.SDK_INT + "), log only");
        DiagLog.log("rescue skipped (no render process handle)");
    }

    /** 冷启动时记上一个（几个）进程是怎么结束的：被系统杀、ANR、崩溃、用户清后台；只记没记过的 */
    private void logExitReasons() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        try {
            ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
            List<ApplicationExitInfo> list = am.getHistoricalProcessExitReasons(null, 0, 5);
            SharedPreferences sp = getSharedPreferences("fitlog_diag", MODE_PRIVATE);
            long seen = sp.getLong("exitSeen", 0);
            long newest = seen;
            // 系统给的是新的在前；倒着记，日志里按时间顺序
            for (int i = list.size() - 1; i >= 0; i--) {
                ApplicationExitInfo e = list.get(i);
                if (e.getTimestamp() <= seen) continue;
                newest = Math.max(newest, e.getTimestamp());
                DiagLog.log("prev exit at=" + new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", java.util.Locale.US).format(new java.util.Date(e.getTimestamp()))
                    + " reason=" + e.getReason() + " status=" + e.getStatus() + " importance=" + e.getImportance()
                    + " pss=" + e.getPss() + "kB desc=" + e.getDescription());
            }
            if (newest != seen) sp.edit().putLong("exitSeen", newest).apply();
        } catch (Exception e) {
            DiagLog.log("exit reasons failed: " + e);
        }
    }
}
