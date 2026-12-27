package com.agent2api.mobile;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * WebPanelBridge：从 App 原生壳启动 WebPanelActivity 打开 Web 面板设置，
 * 页面关闭时把（可能被 Web 端续期轮换过的）最新面板令牌回传给 JS 侧。
 */
@CapacitorPlugin(name = "WebPanelBridge")
public class WebPanelPlugin extends Plugin {
    private static final int REQ_WEB_PANEL = 4701;

    @PluginMethod
    public void open(PluginCall call) {
        String baseUrl = call.getString("baseUrl");
        if (baseUrl == null || !(baseUrl.trim().startsWith("http://") || baseUrl.trim().startsWith("https://"))) {
            call.reject("Invalid baseUrl");
            return;
        }
        Intent intent = new Intent(getContext(), WebPanelActivity.class);
        intent.putExtra(WebPanelActivity.EXTRA_BASE_URL, baseUrl.trim());
        intent.putExtra(WebPanelActivity.EXTRA_ACCESS, call.getString("accessToken", ""));
        intent.putExtra(WebPanelActivity.EXTRA_REFRESH, call.getString("refreshToken", ""));
        Long expiresAt = call.getLong("expiresAt");
        intent.putExtra(WebPanelActivity.EXTRA_EXPIRES_AT, expiresAt != null ? expiresAt : 0L);
        intent.putExtra(WebPanelActivity.EXTRA_API_KEY, call.getString("apiKey", ""));
        intent.putExtra(WebPanelActivity.EXTRA_CATEGORY, call.getString("category", ""));
        intent.putExtra(WebPanelActivity.EXTRA_TITLE, call.getString("title", ""));
        Boolean dark = call.getBoolean("dark", false);
        intent.putExtra(WebPanelActivity.EXTRA_DARK, dark != null && dark);

        try {
            startActivityForResult(call, intent, REQ_WEB_PANEL);
        } catch (ActivityNotFoundException | SecurityException err) {
            call.reject("无法打开 Web 设置页面", err);
        }
    }

    @Override
    protected void handleOnActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_WEB_PANEL) {
            PluginCall savedCall = getSavedCall();
            if (savedCall != null) {
                JSObject ret = new JSObject();
                if (data != null) {
                    String access = data.getStringExtra(WebPanelActivity.EXTRA_ACCESS);
                    String refresh = data.getStringExtra(WebPanelActivity.EXTRA_REFRESH);
                    long expiresAt = data.getLongExtra(WebPanelActivity.EXTRA_EXPIRES_AT, 0L);
                    if (access != null && !access.isEmpty()) ret.put("accessToken", access);
                    if (refresh != null && !refresh.isEmpty()) ret.put("refreshToken", refresh);
                    if (expiresAt > 0) ret.put("expiresAt", expiresAt);
                }
                savedCall.resolve(ret);
                freeSavedCall();
            }
            return;
        }
        super.handleOnActivityResult(requestCode, resultCode, data);
    }
}
