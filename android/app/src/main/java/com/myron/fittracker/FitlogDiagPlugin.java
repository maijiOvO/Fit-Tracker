package com.myron.fittracker;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 诊断日志（DiagLog）的 JS 出口：只读，导出由 services/fitlogDiag.ts 走 saveTextFile */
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
}
