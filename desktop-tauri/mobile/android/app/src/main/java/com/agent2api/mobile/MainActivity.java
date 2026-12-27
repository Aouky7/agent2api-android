package com.agent2api.mobile;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final int REQUEST_POST_NOTIFICATIONS = 1001;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkUpdaterPlugin.class);
        registerPlugin(ImageSaverPlugin.class);
        registerPlugin(ExternalUrlPlugin.class);
        registerPlugin(LocalGatewayPlugin.class);
        registerPlugin(KeepAlivePlugin.class);
        registerPlugin(BackupFilePlugin.class);
        super.onCreate(savedInstanceState);
        ensureNotificationPermission();
        maybeStartGateway();
    }

    /**
     * Android 13 起前台服务的常驻通知需要 POST_NOTIFICATIONS 授权，否则用户看不到
     * “本机网关运行中”的提示（服务本身仍能跑）。这里只在首次进入时请求一次。
     */
    private void ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) {
            return;
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        ActivityCompat.requestPermissions(this,
                new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_POST_NOTIFICATIONS);
    }

    /**
     * 打开 App 即拉起本机网关。用户可以在设置里关掉“自动启动”；即使关掉，
     * 服务一旦被系统回收，也会因 START_STICKY 由系统重新拉起。
     */
    private void maybeStartGateway() {
        boolean autostart = GatewayService.prefs(this).getBoolean("autostart", true);
        if (autostart) {
            GatewayService.start(this);
        }
    }
}
