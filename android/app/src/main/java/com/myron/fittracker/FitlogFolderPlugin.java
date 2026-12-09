package com.myron.fittracker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * 备份文件夹：让用户用系统选择器选一次文件夹（存储访问框架），之后长期读写。
 *
 * 为什么自己写：社区插件（@capawesome / @capgo 的 file-picker）只发起选择，
 * 不调 takePersistableUriPermission —— 下次启动就没权限了，也不能在文件夹里读写。
 * 这里只用 DocumentsContract / ContentResolver，不需要任何存储权限声明，
 * 也不需要联网（单机发行版没有 INTERNET 权限，这条不能破）。
 *
 * 卸载后系统会收回授权，所以重装后必须让用户再选一次 —— 这是 Android 11+ 的规矩，
 * 不是这里能绕过的。选择器会直接打开在「文档/fitlog」，两下点击即可。
 */
@CapacitorPlugin(name = "FitlogFolder")
public class FitlogFolderPlugin extends Plugin {

    private static final String EXTERNAL_AUTHORITY = "com.android.externalstorage.documents";

    // ============ 选文件夹 ============

    /**
     * 参数：initial —— 选择器打开的位置（"Documents" / "Documents/fitlog"），只是提示，系统可能不认；
     *      subfolder —— 选中的文件夹不叫这个名字、里面也没有备份时，在里面建 / 复用这个子目录。
     *      purpose —— 'setup' / 'restore'，原样带回：选择器开着时进程被回收，结果走 appRestoredResult 补给 JS，
     *      那时 JS 侧原来等着的 Promise 早没了，只能靠它知道这是哪条流程（Bridge 恢复 PluginCall 时带着原参数）。
     * 返回：{ cancelled: true, purpose } 或 { treeUri, dirUri, dirDocId, purpose }。
     * reject 的 message 只是给 console 的英文诊断，界面按 code 出文案。
     */
    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        String initial = call.getString("initial");
        if (initial != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Uri initialUri = DocumentsContract.buildDocumentUri(EXTERNAL_AUTHORITY, "primary:" + initial);
            intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, initialUri);
        }
        // 不用 resolveActivity 先判空：targetSdk 35、清单没写 <queries>，装了 DocumentsUI 的机器也会被判成没有。
        // 起不来的异常漏到插件线程会被 Capacitor rethrow、整个 App 闪退，所以这里接住
        try {
            startActivityForResult(call, intent, "pickFolderResult");
        } catch (ActivityNotFoundException e) {
            call.reject("no activity handles ACTION_OPEN_DOCUMENT_TREE", "unsupported");
        } catch (RuntimeException e) {
            call.reject("could not open the folder picker: " + e, "open-failed");
        }
    }

    @ActivityCallback
    private void pickFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String purpose = call.getString("purpose");
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            ret.put("purpose", purpose);
            call.resolve(ret);
            return;
        }
        Uri treeUri = result.getData().getData();
        ContentResolver cr = getContext().getContentResolver();
        try {
            cr.takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            );
        } catch (SecurityException e) {
            call.reject("takePersistableUriPermission failed: " + e.getMessage(), "persist-failed");
            return;
        }

        try {
            String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
            String dirDocId = rootDocId;
            String sub = call.getString("subfolder");
            if (sub != null && !sub.isEmpty()) {
                String rootName = lastSegment(rootDocId);
                boolean useRoot = sub.equalsIgnoreCase(rootName) || hasBackupFiles(treeUri, rootDocId);
                if (!useRoot) {
                    String childId = findChildDir(treeUri, rootDocId, sub);
                    if (childId == null) {
                        Uri parent = DocumentsContract.buildDocumentUriUsingTree(treeUri, rootDocId);
                        Uri created = DocumentsContract.createDocument(cr, parent, DocumentsContract.Document.MIME_TYPE_DIR, sub);
                        if (created == null) {
                            call.reject("createDocument returned null for subfolder " + sub, "mkdir-failed");
                            return;
                        }
                        childId = DocumentsContract.getDocumentId(created);
                    }
                    dirDocId = childId;
                }
            }
            JSObject ret = new JSObject();
            ret.put("treeUri", treeUri.toString());
            ret.put("dirUri", DocumentsContract.buildDocumentUriUsingTree(treeUri, dirDocId).toString());
            ret.put("dirDocId", dirDocId);
            ret.put("purpose", purpose);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("opening the picked folder failed: " + e, "open-failed");
        }
    }

    // ============ 选位置保存 ============

    /**
     * 让用户在系统保存界面（ACTION_CREATE_DOCUMENT）里选位置、改文件名，把缓存目录里的一个文件存过去。
     * 走系统界面，不申请存储权限，单机发行版照旧没有 INTERNET。
     *
     * 参数：name —— 默认文件名；mimeType；cacheName —— 缓存目录（Filesystem 的 Directory.Cache）里那个文件的名字，内容由 JS 先写好。
     * 内容不放在调用参数里：保存界面开着时本 App 在后台，Capacitor 会把这次调用的参数连同 Activity 状态一起存下来，
     * 备份动辄几百 KB 到几 MB，超过 Binder 事务上限（约 1 MB）会让 App 在切后台时崩。
     * 返回：{ name }（用户最终起的文件名，可能为 null）。
     * reject：用户取消 → code 'cancelled'；写失败 → 'write-failed'（含写完后大小对不上）；起不来保存界面 → 'unsupported' / 'open-failed'。
     * 保存界面开着时进程被回收：回调拿不到调用就什么都不报（JS 侧那次导出按没成功算，不会报「已保存」）。
     */
    @PluginMethod
    public void saveDocument(PluginCall call) {
        String name = call.getString("name");
        String cacheName = call.getString("cacheName");
        String mime = call.getString("mimeType", "application/json");
        if (name == null || name.isEmpty() || cacheName == null || !cacheName.matches("[A-Za-z0-9._-]+") || cacheName.contains("..")) {
            call.reject("missing or bad name / cacheName", "bad-args");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(call, intent, "saveDocumentResult");
        } catch (ActivityNotFoundException e) {
            deleteCacheFile(cacheName);
            call.reject("no activity handles ACTION_CREATE_DOCUMENT", "unsupported");
        } catch (RuntimeException e) {
            deleteCacheFile(cacheName);
            call.reject("could not open the save dialog: " + e, "open-failed");
        }
    }

    @ActivityCallback
    private void saveDocumentResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String cacheName = call.getString("cacheName");
        if (cacheName == null || !cacheName.matches("[A-Za-z0-9._-]+")) {
            call.reject("missing cacheName", "bad-args");
            return;
        }
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            deleteCacheFile(cacheName);
            call.reject("user cancelled", "cancelled");
            return;
        }
        Uri dest = result.getData().getData();
        ContentResolver cr = getContext().getContentResolver();
        File src = new File(getContext().getCacheDir(), cacheName);
        boolean touched = false;
        try {
            long want = src.length();
            // "wt"：写之前截断。用户选了已有的同名文件时，不截断会留下旧内容的尾巴
            try (InputStream in = new FileInputStream(src); OutputStream out = cr.openOutputStream(dest, "wt")) {
                if (out == null) throw new IllegalStateException("openOutputStream returned null");
                touched = true;
                byte[] chunk = new byte[64 * 1024];
                int n;
                while ((n = in.read(chunk)) != -1) out.write(chunk, 0, n);
                out.flush();
            }
            // 写完核对大小：provider 报了大小又对不上，就是没写全，不能报已保存
            long got = querySize(dest);
            if (got >= 0 && got != want) throw new IllegalStateException("size mismatch: wrote " + want + ", provider reports " + got);
            JSObject ret = new JSObject();
            ret.put("name", queryName(dest));
            call.resolve(ret);
        } catch (Exception e) {
            // 已经开始写了才删：保存界面建出来的空壳 / 半截文件留着只会让人以为存成了。一个字节没写就失败的不动它（可能是用户选中的已有文件）
            if (touched) {
                try {
                    DocumentsContract.deleteDocument(cr, dest);
                } catch (Exception ignored) {
                    // 尽力而为
                }
            }
            call.reject("save failed: " + e, e instanceof SecurityException ? "no-access" : "write-failed");
        } finally {
            deleteCacheFile(cacheName);
        }
    }

    private void deleteCacheFile(String cacheName) {
        if (cacheName != null && cacheName.matches("[A-Za-z0-9._-]+")) new File(getContext().getCacheDir(), cacheName).delete();
    }

    // ============ 授权检查 ============

    @PluginMethod
    public void hasAccess(PluginCall call) {
        String tree = call.getString("treeUri");
        boolean ok = false;
        if (tree != null) {
            for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
                if (p.getUri().toString().equals(tree) && p.isReadPermission() && p.isWritePermission()) {
                    ok = true;
                    break;
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    // ============ 列 / 读 / 写 / 删 ============

    @PluginMethod
    public void list(PluginCall call) {
        String tree = call.getString("treeUri");
        String dir = call.getString("dirUri");
        if (tree == null || dir == null) {
            call.reject("missing treeUri / dirUri", "bad-args");
            return;
        }
        Uri treeUri = Uri.parse(tree);
        Uri dirUri = Uri.parse(dir);
        JSArray files = new JSArray();
        // getDocumentId 也在 try 里：uri 不对时它抛 IllegalArgumentException，漏出去会让 App 闪退
        try (Cursor c = getContext().getContentResolver().query(
            DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, DocumentsContract.getDocumentId(dirUri)),
            new String[] {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_SIZE,
                DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
            },
            null, null, null
        )) {
            // 目录被删 / 改名 / 存储卡拔了：DocumentsProvider 把 FileNotFoundException 吞成 null 游标，不抛
            if (c == null) throw new IllegalStateException("children query returned null");
            while (c.moveToNext()) {
                String mime = c.getString(4);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) continue;
                JSObject f = new JSObject();
                f.put("uri", DocumentsContract.buildDocumentUriUsingTree(treeUri, c.getString(0)).toString());
                f.put("name", c.getString(1));
                // -1 = provider 没报大小（未知）。不能报 0：保留规则把 0 字节当写坏的文件直接删
                f.put("size", c.isNull(2) ? -1 : c.getLong(2));
                f.put("modified", c.isNull(3) ? 0 : c.getLong(3));
                files.put(f);
            }
            JSObject ret = new JSObject();
            ret.put("files", files);
            call.resolve(ret);
        } catch (SecurityException e) {
            call.reject("no permission for this folder", "no-access");
        } catch (Exception e) {
            String why = dirPresent(dirUri);
            call.reject("list failed: " + e, why != null ? why : "list-failed");
        }
    }

    /** 永远新建文件（不覆盖已有的）。同名时系统会自动改名，返回实际文件名。写不成就删掉建了一半的那份 */
    @PluginMethod
    public void writeText(PluginCall call) {
        String dir = call.getString("dirUri");
        String name = call.getString("name");
        String text = call.getString("text");
        String mime = call.getString("mimeType", "application/json");
        if (dir == null || name == null || text == null) {
            call.reject("missing dirUri / name / text", "bad-args");
            return;
        }
        ContentResolver cr = getContext().getContentResolver();
        Uri dirUri = Uri.parse(dir);
        Uri created = null;
        try {
            created = DocumentsContract.createDocument(cr, dirUri, mime, name);
            if (created == null) throw new IllegalStateException("createDocument returned null");
            try (OutputStream out = cr.openOutputStream(created, "w")) {
                if (out == null) throw new IllegalStateException("openOutputStream returned null");
                out.write(text.getBytes(StandardCharsets.UTF_8));
                out.flush();
            }
            JSObject ret = new JSObject();
            ret.put("uri", created.toString());
            ret.put("name", queryName(created));
            call.resolve(ret);
        } catch (Exception e) {
            // 只删本次 createDocument 返回的那个 uri。进程在写的中途被杀时这里不会执行，由 JS 侧的写前标记下次清（fitlogAutoBackup）
            if (created != null) {
                try {
                    DocumentsContract.deleteDocument(cr, created);
                } catch (Exception ignored) {
                    // 尽力而为
                }
            }
            if (e instanceof SecurityException) {
                call.reject("no permission for this folder", "no-access");
                return;
            }
            String why = dirPresent(dirUri);
            call.reject("write failed: " + e, why != null ? why : created == null ? "create-failed" : "write-failed");
        }
    }

    @PluginMethod
    public void readText(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null) {
            call.reject("missing uri", "bad-args");
            return;
        }
        try (InputStream in = getContext().getContentResolver().openInputStream(Uri.parse(uri))) {
            if (in == null) throw new IllegalStateException("openInputStream returned null");
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[64 * 1024];
            int n;
            while ((n = in.read(chunk)) != -1) buf.write(chunk, 0, n);
            JSObject ret = new JSObject();
            ret.put("text", new String(buf.toByteArray(), StandardCharsets.UTF_8));
            call.resolve(ret);
        } catch (SecurityException e) {
            call.reject("no permission for this file", "no-access");
        } catch (Exception e) {
            call.reject("read failed: " + e, "read-failed");
        }
    }

    @PluginMethod
    public void delete(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null) {
            call.reject("missing uri", "bad-args");
            return;
        }
        try {
            boolean ok = DocumentsContract.deleteDocument(getContext().getContentResolver(), Uri.parse(uri));
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("delete failed: " + e, "delete-failed");
        }
    }

    // ============ 工具 ============

    /**
     * 目录文档本身还在不在：在返回 null；查不到行、MIME 不是目录、或查询抛错算 folder-missing，没权限算 no-access。
     * 只看授权（hasAccess）不够：目录被删 / 改名 / 存储卡拔了，授权照样列在 getPersistedUriPermissions 里。
     */
    private String dirPresent(Uri dirUri) {
        try (Cursor c = getContext().getContentResolver().query(
            dirUri, new String[] { DocumentsContract.Document.COLUMN_MIME_TYPE }, null, null, null
        )) {
            if (c != null && c.moveToFirst() && DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(0))) return null;
            return "folder-missing";
        } catch (SecurityException e) {
            return "no-access";
        } catch (Exception e) {
            return "folder-missing";
        }
    }

    private static String lastSegment(String docId) {
        int colon = docId.indexOf(':');
        String path = colon >= 0 ? docId.substring(colon + 1) : docId;
        int slash = path.lastIndexOf('/');
        return slash >= 0 ? path.substring(slash + 1) : path;
    }

    private boolean hasBackupFiles(Uri treeUri, String dirDocId) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, dirDocId);
        try (Cursor c = getContext().getContentResolver().query(
            children, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null
        )) {
            if (c == null) return false;
            while (c.moveToNext()) {
                String n = c.getString(0);
                if (n != null && n.toLowerCase().endsWith(".json")
                    && (n.startsWith("fitlog-") || n.startsWith("FitTracker_Backup_"))) return true;
            }
        } catch (Exception ignored) {
            // 列不出来就当没有，走建子目录那条路
        }
        return false;
    }

    private String findChildDir(Uri treeUri, String parentDocId, String name) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        try (Cursor c = getContext().getContentResolver().query(
            children,
            new String[] {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
            },
            null, null, null
        )) {
            if (c == null) return null;
            while (c.moveToNext()) {
                if (name.equalsIgnoreCase(c.getString(1)) && DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2))) {
                    return c.getString(0);
                }
            }
        }
        return null;
    }

    /** 文件大小；provider 没报返回 -1 */
    private long querySize(Uri doc) {
        try (Cursor c = getContext().getContentResolver().query(
            doc, new String[] { DocumentsContract.Document.COLUMN_SIZE }, null, null, null
        )) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getLong(0);
        } catch (Exception ignored) {
            // 查不到就不核对
        }
        return -1;
    }

    private String queryName(Uri doc) {
        try (Cursor c = getContext().getContentResolver().query(
            doc, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null
        )) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
            // 查不到名字不影响写入结果
        }
        return null;
    }
}
