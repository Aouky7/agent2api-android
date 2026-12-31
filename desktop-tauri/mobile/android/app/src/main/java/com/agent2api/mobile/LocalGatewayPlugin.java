package com.agent2api.mobile;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.content.SharedPreferences;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 本机网关的 JS 桥：网页 UI 通过 window.Capacitor.Plugins.LocalGateway 查询状态、
 * 启停服务、读取日志、修改端口/局域网开关。
 *
 * 本类同时承担「打开 App 即拉起网关」的职责：Capacitor 在创建桥时会调用
 * {@link #load()}，这里按偏好自动启动前台服务，并申请通知权限。这样不必改
 * 官方壳的 MainActivity（手工打包时 MainActivity 来自官方 dex，无法替换）。
 */
@CapacitorPlugin(name = "LocalGateway")
public class LocalGatewayPlugin extends Plugin {

    private static final int REQUEST_POST_NOTIFICATIONS = 1001;
    private static final String UPDATE_CHANNEL_ID = "agent2api-update";
    private static final int UPDATE_NOTIFICATION_ID = 4501;

    @Override
    public void load() {
        try {
            boolean autostart = GatewayService.prefs(getContext()).getBoolean("autostart", true);
            if (autostart) {
                GatewayService.start(getContext());
            }
        } catch (Exception e) {
            // 启动失败不能让插件本身加载失败，否则 JS 桥也不可用（设置页就看不到状态了）
            android.util.Log.e("Agent2ApiGateway", "自动启动失败", e);
        }
        ensureNotificationPermission();
    }

    /**
     * Android 13 起前台服务的常驻通知需要 POST_NOTIFICATIONS 授权，否则用户看不到
     * “本机网关运行中”的提示（服务本身仍能跑）。这里只在首次进入时请求一次。
     */
    private void ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) {
            return;
        }
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        // 反射取 Activity：Plugin.getActivity() 的返回类型是 FragmentActivity，
        // 直接调用会把 androidx.fragment / lifecycle 一大串类拖进编译期依赖。
        try {
            Object activity = getClass().getMethod("getActivity").invoke(this);
            if (activity instanceof android.app.Activity) {
                ((android.app.Activity) activity).requestPermissions(
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQUEST_POST_NOTIFICATIONS);
            }
        } catch (Exception ignored) {
            // 拿不到 Activity 就不申请；前台服务本身仍能运行
        }
    }

    private JSObject snapshot() {
        JSObject ret = new JSObject();
        int port = GatewayService.getPort();
        ret.put("running", GatewayService.isRunning());
        ret.put("ready", GatewayService.isReady());
        ret.put("port", port);
        ret.put("base", "http://127.0.0.1:" + port);
        ret.put("lastError", GatewayService.getLastError());
        ret.put("exitCode", GatewayService.getLastExitCode());
        ret.put("phase", GatewayService.getPhase());
        // 必须包成 JSArray：AOSP org.json 不会把普通 List 序列化成 JSON 数组，
        // 而是调用 List.toString() 变成字符串，导致前端 logs.join() 抛异常。
        ret.put("logs", new JSArray(GatewayService.getLogs()));
        SharedPreferences sp = GatewayService.prefs(getContext());
        ret.put("lan", sp.getBoolean("lan", false));
        ret.put("autostart", sp.getBoolean("autostart", true));
        return ret;
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(snapshot());
    }

    @PluginMethod
    public void start(PluginCall call) {
        GatewayService.start(getContext());
        call.resolve(snapshot());
    }

    @PluginMethod
    public void stop(PluginCall call) {
        GatewayService.stop(getContext());
        call.resolve(snapshot());
    }

    @PluginMethod
    public void configure(PluginCall call) {
        SharedPreferences prefs = GatewayService.prefs(getContext());
        SharedPreferences.Editor editor = prefs.edit();
        boolean restart = false;
        Integer port = call.getInt("port");
        if (port != null && port >= 1024 && port <= 65535) {
            if (prefs.getInt("port", 3066) != port) {
                restart = true;
            }
            editor.putInt("port", port);
        }
        Boolean lan = call.getBoolean("lan");
        if (lan != null) {
            if (prefs.getBoolean("lan", false) != lan) {
                restart = true;
            }
            editor.putBoolean("lan", lan);
        }
        Boolean autostart = call.getBoolean("autostart");
        if (autostart != null) {
            editor.putBoolean("autostart", autostart);
            // 关掉「打开应用时自动启动」后不再挂保活看门狗；重新打开时若服务在跑则恢复
            if (autostart) {
                if (GatewayService.isRunning() || !"stopped".equals(GatewayService.getPhase())) {
                    KeepAliveReceiver.schedule(getContext());
                }
            } else {
                KeepAliveReceiver.cancel(getContext());
            }
        }
        editor.apply();
        // 网关因端口占用等原因启动失败（failed）时，改端口同样要重启拉起；仅手动停止（stopped）保持关闭
        if (restart && !"stopped".equals(GatewayService.getPhase())) {
            GatewayService.restart(getContext());
        }
        call.resolve(snapshot());
    }

    @PluginMethod
    public void clearLogs(PluginCall call) {
        GatewayService.clearLogs();
        call.resolve(snapshot());
    }

    /**
     * 发现新版本时发一条系统通知（本地网关版的自有更新通道用）。
     * 同一版本只由 JS 侧通知一次；这里只负责把通知摆到通知栏。
     */
    @PluginMethod
    public void notifyUpdate(PluginCall call) {
        String title = call.getString("title", "Agent2API 有新版本");
        String text = call.getString("text", "");
        try {
            Context context = getContext();
            NotificationManager nm =
                    (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                if (Build.VERSION.SDK_INT >= 26) {
                    NotificationChannel channel = new NotificationChannel(UPDATE_CHANNEL_ID,
                            "应用更新", NotificationManager.IMPORTANCE_DEFAULT);
                    channel.setDescription("发现新版本时提醒");
                    nm.createNotificationChannel(channel);
                }
                Intent open = new Intent(context, MainActivity.class);
                open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= 23) {
                    flags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent pi = PendingIntent.getActivity(context, 0, open, flags);
                Notification notification = new NotificationCompat.Builder(context, UPDATE_CHANNEL_ID)
                        .setContentTitle(title)
                        .setContentText(text)
                        .setSmallIcon(android.R.drawable.stat_sys_download_done)
                        .setContentIntent(pi)
                        .setAutoCancel(true)
                        .build();
                nm.notify(UPDATE_NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            android.util.Log.e("Agent2ApiGateway", "更新通知发送失败", e);
        }
        call.resolve();
    }
}
