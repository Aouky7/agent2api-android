package com.agent2api.mobile;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;

/**
 * 备份文件落盘插件：把数据库导出的二进制备份（base64）写入手机
 * 「下载 / Agent2API」目录（Android 10+ 走 MediaStore.Downloads 免存储权限），
 * Android 9 及以下用系统文件创建框（ACTION_CREATE_DOCUMENT，SAF 同样免权限）。
 *
 * 不用 WebView <a download> 的原因：Capacitor WebView 没有内建处理 blob: URL 下载的
 * DownloadListener，点击大 blob 下载会静默无反应；原生写盘结果确定且给用户明确路径。
 */
@CapacitorPlugin(name = "BackupFile")
public class BackupFilePlugin extends Plugin {
    private static final int REQ_SAVE_BACKUP = 4712;
    private static final long MAX_BYTES = 64L * 1024 * 1024;

    @PluginMethod
    public void save(PluginCall call) {
        String data = call.getString("data", "");
        String rawName = call.getString("name", "");
        String name = sanitizeName(rawName);
        if (data.isEmpty() || name.isEmpty()) {
            call.reject("备份文件名或内容为空");
            return;
        }
        final byte[] bytes;
        try {
            bytes = Base64.decode(data, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("备份内容解码失败");
            return;
        }
        if (bytes.length == 0 || bytes.length > MAX_BYTES) {
            call.reject("备份文件体积超出支持范围（0–64MB）");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveViaMediaStore(call, name, bytes);
        } else {
            saveViaSaf(call, name, bytes);
        }
    }

    private void saveViaMediaStore(PluginCall call, String name, byte[] bytes) {
        Uri uri = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream");
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Agent2API");
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new Exception("无法创建下载文件");
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
                if (out == null) throw new Exception("无法写入下载文件");
                out.write(bytes);
                out.flush();
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Downloads.IS_PENDING, 0);
            getContext().getContentResolver().update(uri, done, null, null);

            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("path", "内部存储/Download/Agent2API/" + name);
            call.resolve(ret);
        } catch (Exception e) {
            if (uri != null) getContext().getContentResolver().delete(uri, null, null);
            call.reject("保存备份失败：" + e.getMessage());
        }
    }

    private void saveViaSaf(PluginCall call, String name, byte[] bytes) {
        try {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/octet-stream");
            intent.putExtra(Intent.EXTRA_TITLE, name);
            // 暂存待写入字节，SAF 回调里按回调 id 取回（同时只有一个导出任务）
            pendingBytes = bytes;
            startActivityForResult(call, intent, REQ_SAVE_BACKUP);
        } catch (Exception e) {
            call.reject("无法打开系统文件保存窗口：" + e.getMessage());
        }
    }

    private static volatile byte[] pendingBytes = null;

    @Override
    protected void handleOnActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_SAVE_BACKUP) {
            PluginCall savedCall = getSavedCall();
            byte[] bytes = pendingBytes;
            pendingBytes = null;
            if (savedCall != null) {
                Uri uri = data != null ? data.getData() : null;
                if (uri == null || bytes == null) {
                    JSObject canceled = new JSObject();
                    canceled.put("saved", false);
                    canceled.put("canceled", true);
                    savedCall.resolve(canceled);
                } else {
                    try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
                        if (out == null) throw new Exception("无法打开目标文件");
                        out.write(bytes);
                        out.flush();
                        JSObject ret = new JSObject();
                        ret.put("saved", true);
                        ret.put("path", uri.toString());
                        savedCall.resolve(ret);
                    } catch (Exception e) {
                        savedCall.reject("写入备份文件失败：" + e.getMessage());
                    }
                }
                freeSavedCall();
            }
            return;
        }
        super.handleOnActivityResult(requestCode, resultCode, data);
    }

    private static String sanitizeName(String raw) {
        if (raw == null) return "";
        String cleaned = raw.trim().replaceAll("[^A-Za-z0-9._-]", "_");
        if (cleaned.length() > 120) cleaned = cleaned.substring(cleaned.length() - 120);
        if (!cleaned.endsWith(".a2ab") && !cleaned.endsWith(".sql") && !cleaned.endsWith(".db")) {
            cleaned = cleaned + ".a2ab";
        }
        return cleaned;
    }
}
