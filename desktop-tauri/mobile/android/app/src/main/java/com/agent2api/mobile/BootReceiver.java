package com.agent2api.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/**
 * 开机自启：BOOT_COMPLETED 后按设置拉起本机网关（specialUse 类型的前台服务
 * 不在 Android 15 的 BOOT_COMPLETED 限制名单内，可以起）。
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !"android.intent.action.QUICKBOOT_POWERON".equals(action)) {
            return;
        }
        SharedPreferences sp = GatewayService.prefs(context);
        boolean boot = sp.getBoolean("boot", true);
        boolean autostart = sp.getBoolean("autostart", true);
        if (boot && autostart) {
            GatewayService.start(context);
        }
    }
}
