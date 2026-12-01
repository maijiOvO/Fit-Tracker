package com.myron.fittracker;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.KeyEvent;
import android.view.MotionEvent;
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
     * 现象：练到一半锁屏，解锁后整屏灰、点不动，有时十来秒自己恢复，有时要清后台。深色模式下灰的正是原生窗口的底色，
     * 也就是网页那层没在画（小米会在后台用 cgroup 冻结主进程和渲染进程，解冻后渲染进程没及时出帧）。根因没在真机上取到证。
     * 做法：回前台后第一次拿到焦点时向 WebView 要一帧（postVisualStateCallback），6 秒没回话就结束渲染进程，
     * onRenderProcessGone 里重建 Activity —— 页面冷加载，进行中的训练从本机库接回（services/workbenchPersist）。
     * 防误救：只在回前台后第一次拿到焦点时上弦，以及回前台 2 分钟内焦点被系统浮层抢走又拿回来时（冷启动首屏、平时下拉通知栏不算；
     * 不用 onResume，它可能在锁屏界面后面就被调到）；
     * 60 秒内只救一次 / 只重建一次，防「崩溃 → 重建」死循环。
     *
     * 取证：生命周期、看门狗结论、回前台 15 秒内每秒一次的页面探测、触摸 / 返回键、上一个进程的退出原因，
     * 全部写进本机诊断日志（DiagLog），事后在首选项里导出，用 scripts/diag-read.mjs 按「每次回前台」切段读。
     */
    private static final String TAG = "FitlogWebView";
    private static final long FRAME_TIMEOUT_MS = 6000;
    private static final long COOLDOWN_MS = 60_000;
    /** 回前台后探测几秒、这段时间里的触摸逐条记 */
    private static final int PROBE_COUNT = 15;
    private static final long EPISODE_MS = 120_000;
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
     * 回前台时装上（只装一次）并清零网页侧的触摸计数，探测把它带回来：原生记到的触摸网页收到了几次、变没变成 click。
     * 2026-11-30 那次「画面在、JS 回话、触摸全无反应」分不清触摸是没进网页，还是进了网页没起作用，补的就是这一刀。
     */
    private static final String TOUCH_COUNT_JS = "(function(){if(!window.__fdT){"
        + "['touchstart','touchend','touchcancel','click'].forEach(function(n,i){var k=['ts','te','tc','ck'][i];"
        + "window.addEventListener(n,function(e){window.__fdT[k]++;if(i===0)window.__fdLt=e.target},{capture:true,passive:true})})}"
        + "window.__fdT={ts:0,te:0,tc:0,ck:0};window.__fdLt=null})()";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean wasPaused = false;
    private boolean recreatePending = false;
    private long armedAt = 0;
    private Runnable watchdog;
    /** 当前这次回前台的起点（uptime）；0 = 不在回前台后的观察窗口里 */
    private long episodeAt = 0;
    private int probeSeq = 0;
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
    }

    @Override
    public void onResume() {
        super.onResume();
        DiagLog.log("resume");
        if (recreatePending) {
            recreatePending = false;
            DiagLog.log("recreate (pending)");
            recreate();
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        DiagLog.log(touchOpen ? "pause touch-open" : "pause");
        wasPaused = true;
        disarm();
        episodeAt = 0;
    }

    @Override
    public void onStop() {
        super.onStop();
        DiagLog.log("stop");
        disarm();
    }

    @Override
    public void onDestroy() {
        DiagLog.log("destroy finishing=" + isFinishing());
        disarm();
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
            } else if (a == MotionEvent.ACTION_UP) DiagLog.log("touch up " + at);
            else if (a == MotionEvent.ACTION_CANCEL) DiagLog.log("touch cancel " + at);
        }
        return super.dispatchTouchEvent(ev);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent ev) {
        if (ev.getKeyCode() == KeyEvent.KEYCODE_BACK && ev.getAction() == KeyEvent.ACTION_UP) DiagLog.log("key back");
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
        scheduleProbe(wv, probeSeq, 1);
    }

    /** 每秒探一次页面，探 PROBE_COUNT 次；上一次没回话也照发，日志里看得出哪几次石沉大海 */
    private void scheduleProbe(final WebView wv, final int seq, final int n) {
        handler.postDelayed(() -> {
            if (seq != probeSeq || episodeAt == 0) return;
            final long sent = SystemClock.uptimeMillis();
            final long since = sent - episodeAt;
            DiagLog.log("probe " + n + " sent +" + since + "ms");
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
            if (n < PROBE_COUNT) scheduleProbe(wv, seq, n + 1);
        }, 1000);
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
