package com.agent2api.mobile;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;

/**
 * 后台保活看门狗：
 *   · 每 15 分钟自检一次，网关服务被系统清理后重新拉起；
 *   · 用户从最近任务划掉 App（onTaskRemoved）后 3 秒再补一次，防 OEM 顺手清理；
 *   · 用户手动「停止」后不复活（GatewayService.PREF_MANUAL_STOP），下次手动启动恢复。
 *
 * 注意：从 Android 12 起，后台启动前台服务需要豁免条件。我们这条链路依赖：
 *   · 关闭电池优化（用户在本页点了「设置电池优化」并允许），或
 *   · 已开启悬浮窗保活且悬浮窗当前可见（Android 15+ 的要求），或
 *   · 精确闹钟 / 开机广播等系统豁免（开机广播由 BootReceiver 直接拉起）。
 * 不满足时 startForegroundService 会抛 ForegroundServiceStartNotAllowedException，
 * 这里捕获并记录，不会让 App 崩溃。
 */
public class KeepAliveReceiver extends BroadcastReceiver {

    static final String ACTION_CHECK = "com.agent2api.mobile.action.KEEPALIVE_CHECK";
    static final String ACTION_REVIVE = "com.agent2api.mobile.action.KEEPALIVE_REVIVE";
    private static final String TAG = "Agent2ApiGateway";
    /** 15 分钟自检一次；setAndAllowWhileIdle 在 Doze 下也受限频，15 分钟是安全值。 */
    private static final long CHECK_INTERVAL_MS = 15L * 60L * 1000L;
    private static final long REVIVE_DELAY_MS = 3000L;
    private static final int REQUEST_CHECK = 6101;
    private static final int REQUEST_REVIVE = 6102;

    /** 安排下一次 15 分钟自检（覆盖已有的一次）。 */
    public static void schedule(Context context) {
        scheduleIn(context, ACTION_CHECK, REQUEST_CHECK, CHECK_INTERVAL_MS);
    }

    /** 任务被划掉后 3 秒补一次复活检查。 */
    public static void scheduleRevive(Context context) {
        scheduleIn(context, ACTION_REVIVE, REQUEST_REVIVE, REVIVE_DELAY_MS);
    }

    public static void cancel(Context context) {
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) {
                return;
            }
            am.cancel(pending(context, ACTION_CHECK, REQUEST_CHECK));
            am.cancel(pending(context, ACTION_REVIVE, REQUEST_REVIVE));
        } catch (Exception e) {
            android.util.Log.e(TAG, "取消保活闹钟失败", e);
        }
    }

    private static void scheduleIn(Context context, String action, int requestCode, long delayMs) {
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) {
                return;
            }
            PendingIntent pi = pending(context, action, requestCode);
            long at = System.currentTimeMillis() + delayMs;
            if (Build.VERSION.SDK_INT >= 23) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, at, pi);
            }
        } catch (Exception e) {
            android.util.Log.e(TAG, "安排保活闹钟失败", e);
        }
    }

    private static PendingIntent pending(Context context, String action, int requestCode) {
        Intent intent = new Intent(context, KeepAliveReceiver.class).setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, requestCode, intent, flags);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? "" : String.valueOf(intent.getAction());
        SharedPreferences sp = GatewayService.prefs(context);
        boolean autostart = sp.getBoolean("autostart", true);
        boolean manualStop = sp.getBoolean(GatewayService.PREF_MANUAL_STOP, false);
        boolean revive = ACTION_REVIVE.equals(action) || ACTION_CHECK.equals(action);
        if (autostart && !manualStop && revive) {
            String phase = GatewayService.getPhase();
            boolean needsStart = !GatewayService.isRunning()
                    || "failed".equals(phase)
                    || "stopped".equals(phase);
            if (needsStart) {
                try {
                    GatewayService.appendLog("[保活] "
                            + (ACTION_REVIVE.equals(action) ? "任务被划掉后的复活检查" : "定时自检")
                            + "：网关未运行，尝试重新拉起");
                    GatewayService.start(context);
                } catch (Exception e) {
                    // Android 12+ 后台启动前台服务被拒（缺少豁免条件）时走到这里
                    GatewayService.appendLog("[保活] 重新拉起被系统拒绝：" + e);
                }
            }
            if (ACTION_REVIVE.equals(action)) {
                // 常规自检继续排期（在 startGateway 里也会排一次，这里兜底）
                schedule(context);
            } else {
                schedule(context);
            }
        }
    }
}
