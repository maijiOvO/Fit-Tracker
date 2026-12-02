package com.myron.fittracker;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 诊断日志（DiagLog）的 JS 出口：只读，导出由 services/fitlogDiag.ts 走 saveTextFile；copy 把它截好的最近一段放进剪贴板 */
@CapacitorPlugin(name = "FitlogDiag")
public class FitlogDiagPlugin extends Plugin {
    @PluginMethod
    public void read(PluginCall call) {
        try {
            JSObject ret = new JSObject();
            ret.put("text", DiagLog.readAll());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("read failed: " + e, "read-failed");
        }
    }

    /** 走原生剪贴板：网页的 navigator.clipboard 要求调用时还在用户手势里，前面等过一次读日志就不保证了 */
    @PluginMethod
    public void copy(PluginCall call) {
        try {
            ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            cm.setPrimaryClip(ClipData.newPlainText("fitlog-diag", call.getString("text", "")));
            call.resolve();
        } catch (Exception e) {
            // 太大（跨进程传不过去）或系统拒绝
            call.reject("copy failed: " + e, "copy-failed");
        }
    }
}
