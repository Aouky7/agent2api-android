package com.agent2api.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/**
 * 开机自启：BOOT_COMPLETED 后按设置拉起本机网关（specialUse 类型的前台服务
 * 不在 Android 15 的 BOOT_COMPLETED 限制名单内，可以起）。
 * 应用覆盖安装（MY_PACKAGE_REPLACED）后同样拉起并恢复保活看门狗。
 *
 * 注意：部分 ROM / Android 16 上从 BOOT_COMPLETED 启动 specialUse 前台服务
 * 仍可能被拒（ForegroundServiceStartNotAllowedException），这里捕获异常，
 * 由保活看门狗和用户下次打开 App 兜底。
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        boolean boot = Intent.ACTION_BOOT_COMPLETED.equals(action)
                || "android.intent.action.QUICKBOOT_POWERON".equals(action);
        boolean replaced = Intent.ACTION_MY_PACKAGE_REPLACED.equals(action);
        if (!boot && !replaced) {
            return;
        }
        SharedPreferences sp = GatewayService.prefs(context);
        boolean bootEnabled = sp.getBoolean("boot", true);
        boolean autostart = sp.getBoolean("autostart", true);
        if ((boot && bootEnabled && autostart) || (replaced && autostart)) {
            try {
                GatewayService.start(context);
            } catch (Exception e) {
                GatewayService.appendLog("[保活] 开机/更新后启动被系统拒绝：" + e);
            }
        }
    }
}
