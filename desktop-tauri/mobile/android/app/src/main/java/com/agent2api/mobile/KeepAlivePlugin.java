package com.agent2api.mobile;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 「后台运行」页的 JS 桥：
 *   · status()：电池优化、悬浮窗、通知权限、前台服务、唤醒锁、悬浮球状态；
 *   · configure()：保存「悬浮窗保活」开关与样式（状态悬浮球 / 隐藏窗口）并立即生效；
 *   · requestOverlayPermission() / requestIgnoreBatteryOptimization() /
 *     requestNotificationPermission() / openAppSettings()：跳到对应系统页面。
 *
 * 悬浮球本身不在这里实现：它跟随 {@link GatewayService} 的生命周期，由
 * {@link GatewayService#applyFloating(Context)} 统一显示/隐藏。
 */
@CapacitorPlugin(name = "KeepAlive")
public class KeepAlivePlugin extends Plugin {

    private static final String TAG = "Agent2ApiGateway";
    private static final int REQUEST_POST_NOTIFICATIONS = 1002;

    @Override
    public void load() {
        try {
            GatewayService.applyFloating(getContext());
        } catch (Exception e) {
            android.util.Log.e(TAG, "KeepAlive 初始化失败", e);
        }
    }

    private JSObject snapshot() {
        Context context = getContext();
        try {
            // 用户刚在系统设置里授权/收回权限时，轮询到这里即可立即同步悬浮球
            GatewayService.applyFloating(context);
        } catch (Exception e) {
            android.util.Log.e(TAG, "同步悬浮球状态失败", e);
        }
        SharedPreferences sp = GatewayService.prefs(context);
        JSObject ret = new JSObject();
        ret.put("batteryIgnoring", isIgnoringBattery(context));
        ret.put("overlayGranted", canDrawOverlays(context));
        ret.put("notificationGranted", hasNotificationPermission(context));
        ret.put("floatingEnabled", sp.getBoolean("floating", false));
        String style = sp.getString("floatingStyle", "ball");
        ret.put("floatingStyle", "ghost".equals(style) ? "ghost" : "ball");
        ret.put("floatingVisible", GatewayService.isFloatingVisible());
        ret.put("gatewayRunning", GatewayService.isRunning());
        ret.put("gatewayReady", GatewayService.isReady());
        ret.put("gatewayPhase", GatewayService.getPhase());
        ret.put("wakeLockHeld", GatewayService.isWakeLockHeld());
        ret.put("autostart", sp.getBoolean("autostart", true));
        ret.put("manufacturer", Build.MANUFACTURER == null ? "" : Build.MANUFACTURER);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        return ret;
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(snapshot());
    }

    @PluginMethod
    public void configure(PluginCall call) {
        SharedPreferences.Editor editor = GatewayService.prefs(getContext()).edit();
        Boolean floating = call.getBoolean("floating");
        if (floating != null) {
            editor.putBoolean("floating", floating);
        }
        String style = call.getString("style");
        if ("ball".equals(style) || "ghost".equals(style)) {
            editor.putString("floatingStyle", style);
        }
        editor.apply();
        call.resolve(snapshot());
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        Context context = getContext();
        if (canDrawOverlays(context)) {
            call.resolve(snapshot());
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + context.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
            } catch (Exception e2) {
                call.reject("无法打开悬浮窗权限设置：" + e2);
                return;
            }
        }
        call.resolve(snapshot());
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimization(PluginCall call) {
        Context context = getContext();
        // 已豁免：打开「电池优化」列表，方便用户查看或改回
        if (isIgnoringBattery(context)) {
            try {
                Intent list = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                list.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(list);
                call.resolve(snapshot());
                return;
            } catch (Exception ignored) {
                // 打不开列表就继续尝试直接弹框
            }
        }
        try {
            Intent request = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + context.getPackageName()));
            request.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(request);
        } catch (Exception e) {
            try {
                Intent list = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                list.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(list);
            } catch (Exception e2) {
                call.reject("无法打开电池优化设置：" + e2);
                return;
            }
        }
        call.resolve(snapshot());
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT < 33 || hasNotificationPermission(context)) {
            call.resolve(snapshot());
            return;
        }
        // 与 LocalGatewayPlugin 一致：反射取 Activity，避免把 FragmentActivity 依赖拖进手工编译
        try {
            Object activity = getClass().getMethod("getActivity").invoke(this);
            if (activity instanceof android.app.Activity) {
                ((android.app.Activity) activity).requestPermissions(
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQUEST_POST_NOTIFICATIONS);
            }
        } catch (Exception e) {
            android.util.Log.e(TAG, "申请通知权限失败", e);
        }
        call.resolve(snapshot());
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context context = getContext();
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + context.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve(snapshot());
        } catch (Exception e) {
            call.reject("无法打开应用设置：" + e);
        }
    }

    private static boolean canDrawOverlays(Context context) {
        try {
            return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(context);
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isIgnoringBattery(Context context) {
        try {
            if (Build.VERSION.SDK_INT < 23) {
                return true;
            }
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean hasNotificationPermission(Context context) {
        if (Build.VERSION.SDK_INT < 33) {
            return true;
        }
        try {
            return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED;
        } catch (Exception e) {
            return true;
        }
    }
}
