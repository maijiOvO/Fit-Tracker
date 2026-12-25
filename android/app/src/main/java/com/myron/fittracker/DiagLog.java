package com.myron.fittracker;

import android.content.Context;
import android.util.Log;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 锁屏回来灰屏的本机诊断日志：logcat 几分钟就被冲掉、还得插线才读得到，灰屏又只在健身房里出现，
 * 所以原生层自己往 App 私有目录写一份，事后在首选项里导出（FitlogDiagPlugin）。读法见 scripts/diag-read.mjs。
 * 两个文件轮换，各 2 MB 封顶；写盘走单线程，不占主线程。
 * 单机版不写盘（资源 diag_log 为 false）：那版没有导出入口，用户看不到也清不掉；只剩 logcat。
 */
final class DiagLog {
    private static final String TAG = "FitlogDiag";
    private static final long MAX_BYTES = 2 * 1024 * 1024;
    private static final ExecutorService io = Executors.newSingleThreadExecutor();
    private static File dir;

    private DiagLog() {}

    static synchronized void init(Context ctx) {
        if (dir != null) return;
        final File d = new File(ctx.getFilesDir(), "diag");
        if (!ctx.getResources().getBoolean(R.bool.diag_log)) {
            // 旧版攒下的一并删掉
            io.execute(() -> {
                //noinspection ResultOfMethodCallIgnored
                new File(d, "diag-0.txt").delete();
                //noinspection ResultOfMethodCallIgnored
                new File(d, "diag-1.txt").delete();
                //noinspection ResultOfMethodCallIgnored
                d.delete();
            });
            return;
        }
        dir = d;
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
    }

    static void log(String msg) {
        // 时间在调用时取，不在写盘线程里取：写盘排队不该挪动事件时刻
        final String line = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US).format(new Date()) + " " + msg + "\n";
        Log.i(TAG, msg);
        final File d = dir;
        if (d == null) return;
        io.execute(() -> {
            File cur = new File(d, "diag-0.txt");
            try {
                if (cur.length() > MAX_BYTES) {
                    File old = new File(d, "diag-1.txt");
                    //noinspection ResultOfMethodCallIgnored
                    old.delete();
                    //noinspection ResultOfMethodCallIgnored
                    cur.renameTo(old);
                }
                try (FileOutputStream out = new FileOutputStream(cur, true)) {
                    out.write(line.getBytes(StandardCharsets.UTF_8));
                }
            } catch (IOException e) {
                Log.w(TAG, "write failed", e);
            }
        });
    }

    /** 旧的在前、新的在后，拼成一份；在写盘线程里读，排在已提交的写入之后 */
    static String readAll() throws Exception {
        final File d = dir;
        if (d == null) return "";
        return io.submit(() -> read(new File(d, "diag-1.txt")) + read(new File(d, "diag-0.txt"))).get();
    }

    private static String read(File f) throws IOException {
        if (!f.exists()) return "";
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            return buf.toString("UTF-8");
        }
    }
}
