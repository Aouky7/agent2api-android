package com.agent2api.mobile;

import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.provider.Settings;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 本机网关前台服务：把打包在 jniLibs 里的 agent2api-server 拉起来。
 *
 * ── 二进制为什么放在 jniLibs ─────────────────────────────────
 * Android 10（API 29）起，应用私有可写目录（filesDir 等）里的文件不能再被
 * exec（W^X，失败时 exec 返回 EACCES / error=13）。jniLibs 下的 .so 在安装时
 * 由系统解压到 nativeLibraryDir（0755，可执行），ProcessBuilder 可以直接拉起。
 * 所以网关二进制以 libagent2api-server.so 的形态进包，而不是从 assets 解压。
 *
 * ── 目录约定 ────────────────────────────────────────────────
 *   {filesDir}/agent2api   → AGENT2API_PROXY_HOME（SQLite 库、密钥、插件、日志）
 *   {filesDir}/ui          → AGENT2API_UI_DIR（上游完整管理面板，从 assets/ui 解压）
 * 首次启动（或版本变化）时解压面板；数据目录保持原样，升级不丢数据。
 */
public class GatewayService extends Service {

    public static final String ACTION_START = "com.agent2api.mobile.action.GATEWAY_START";
    public static final String ACTION_STOP = "com.agent2api.mobile.action.GATEWAY_STOP";
    public static final String ACTION_RESTART = "com.agent2api.mobile.action.GATEWAY_RESTART";

    private static final String TAG = "Agent2ApiGateway";
    private static final String CHANNEL_ID = "agent2api-gateway";
    private static final int NOTIFICATION_ID = 3065;
    private static final String PREFS = "agent2api_gateway";
    private static final String UI_STAMP = ".ui-stamp";
    private static final String MIGRATION_MARKER = ".migration-v1";
    /** 迁移包由本机临时 HTTP 服务提供（开发机/同设备 3081 端口）。 */
    private static final String MIGRATION_URL = "http://127.0.0.1:3081/agent2api-migrate.zip";
    private static final int MAX_LOGS = 200;
    private static final int MAX_LOG_LINE_CHARS = 2000;

    private static final Object LOCK = new Object();
    private static final Deque<String> LOGS = new ArrayDeque<>();

    private static volatile boolean running = false;
    private static volatile boolean ready = false;
    private static volatile int port = 3066;
    private static volatile String lastError = "";
    private static volatile int lastExitCode = -1;
    private static volatile String phase = "stopped";

    private static Process process;
    private static PowerManager.WakeLock wakeLock;
    private static volatile boolean shouldRun = false;
    private static int restarts = 0;
    private static AppOpsManager.OnOpChangedListener overlayWatcher;

    /** 用户手动点「停止」时置位，阻止保活看门狗把服务又拉起来；用户再次启动时清除。 */
    public static final String PREF_MANUAL_STOP = "manualStop";

    // ───────────────────────────── 对外状态（供 LocalGateway 插件读取） ──

    public static boolean isRunning() {
        return running;
    }

    public static boolean isReady() {
        return ready;
    }

    public static int getPort() {
        return port;
    }

    public static String getLastError() {
        return lastError;
    }

    public static int getLastExitCode() {
        return lastExitCode;
    }

    public static String getPhase() {
        return phase;
    }

    public static List<String> getLogs() {
        synchronized (LOGS) {
            return new ArrayList<>(LOGS);
        }
    }

    public static void clearLogs() {
        synchronized (LOGS) {
            LOGS.clear();
        }
    }

    private static void log(String line) {
        Log.i(TAG, line);
        synchronized (LOGS) {
            while (LOGS.size() >= MAX_LOGS) {
                LOGS.pollFirst();
            }
            String text = line == null ? "" : line;
            if (text.length() > MAX_LOG_LINE_CHARS) {
                text = text.substring(0, MAX_LOG_LINE_CHARS) + " …(已截断)";
            }
            LOGS.addLast(text);
        }
    }

    // ───────────────────────────── 生命周期 ──────────────────────────

    public static void start(Context context) {
        prefs(context).edit().putBoolean(PREF_MANUAL_STOP, false).apply();
        Intent intent = new Intent(context, GatewayService.class).setAction(ACTION_START);
        ContextCompat.startForegroundService(context, intent);
    }

    public static void stop(Context context) {
        prefs(context).edit().putBoolean(PREF_MANUAL_STOP, true).apply();
        Intent intent = new Intent(context, GatewayService.class).setAction(ACTION_STOP);
        context.startService(intent);
    }

    /** 改端口/局域网开关后重建进程：停旧进程，按新配置重新拉起。 */
    public static void restart(Context context) {
        prefs(context).edit().putBoolean(PREF_MANUAL_STOP, false).apply();
        Intent intent = new Intent(context, GatewayService.class).setAction(ACTION_RESTART);
        ContextCompat.startForegroundService(context, intent);
    }

    /**
     * 把「悬浮窗保活」偏好同步到悬浮球：服务在跑（或启动/重启中）且已授权才显示，
     * 否则隐藏。插件每次 status() 都会调用，因此用户去系统设置授权后回到 App
     * 无需重启服务即可出现悬浮球。
     */
    public static void applyFloating(Context context) {
        if (context == null) {
            return;
        }
        try {
            SharedPreferences sp = prefs(context);
            boolean enabled = sp.getBoolean("floating", false);
            String style = sp.getString("floatingStyle", "ball");
            boolean permitted = Settings.canDrawOverlays(context);
            if (enabled && permitted && shouldRun && !"stopped".equals(phase)) {
                FloatingBall.show(context, style, phase, ready);
            } else {
                FloatingBall.hide();
            }
        } catch (Exception e) {
            android.util.Log.e(TAG, "同步悬浮球状态失败", e);
        }
    }

    public static boolean isFloatingVisible() {
        return FloatingBall.isVisible();
    }

    public static boolean isWakeLockHeld() {
        try {
            return wakeLock != null && wakeLock.isHeld();
        } catch (Exception e) {
            return false;
        }
    }

    /** 供保活看门狗 / 悬浮球把事件写进「本机网关 → 查看日志」。 */
    public static void appendLog(String line) {
        log(line);
    }

    public static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopGateway();
            return START_NOT_STICKY;
        }
        if (ACTION_RESTART.equals(action)) {
            restartGateway();
            return START_STICKY;
        }
        startGateway();
        return START_STICKY;
    }

    /** 正在运行（或启动中）时按当前偏好重启：停掉旧进程，重新走启动流程。 */
    private void restartGateway() {
        synchronized (LOCK) {
            killProcess();
            running = false;
            ready = false;
            phase = "starting";
            lastError = "";
            shouldRun = true;
            restarts = 0;
            port = prefs(this).getInt("port", 3066);
        }
        startForegroundNotification("正在重启…");
        registerOverlayWatcher();
        applyFloating(this);
        KeepAliveReceiver.schedule(this);
        startWorker();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        // 用户从最近任务划掉 App 时，前台服务默认继续运行；再挂一个 3 秒后的复活闹钟，
        // 万一 OEM 紧接着把服务也清了，由 KeepAliveReceiver 重新拉起（受后台启动限制约束）。
        if (shouldRun) {
            KeepAliveReceiver.scheduleRevive(this);
        }
    }

    @Override
    public void onDestroy() {
        shouldRun = false;
        killProcess();
        releaseWakeLock();
        unregisterOverlayWatcher();
        FloatingBall.hide();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // ───────────────────────────── 启动逻辑 ──────────────────────────

    private void startGateway() {
        synchronized (LOCK) {
            if (running || "starting".equals(phase)) {
                return;
            }
            SharedPreferences sp = prefs(this);
            port = sp.getInt("port", 3066);
            shouldRun = true;
            restarts = 0;
            ready = false;
            lastError = "";
            phase = "starting";

            startForegroundNotification("正在启动…");
            acquireWakeLock();
        }
        registerOverlayWatcher();
        applyFloating(this);
        KeepAliveReceiver.schedule(this);
        startWorker();
    }

    /**
     * 面板解压 + 二进制检查 + 启动。放到后台线程：解压 22MB 资源可能要几秒，
     * 不能占着主线程（服务 ANR 超时）。
     */
    private void startWorker() {
        Thread starter = new Thread(() -> {
            final boolean lan = prefs(this).getBoolean("lan", false);
            final int p = prefs(this).getInt("port", 3066);
            // 升级后首次启动：尝试导入旧网关的数据（账号、密钥、插件），成功后写标记不再重复
            maybeImportMigration();
            String error = prepareUi();
            if (error != null) {
                failStart("面板解压失败：" + error);
                return;
            }
            synchronized (LOCK) {
                if (!shouldRun) {
                    return;
                }
            }
            File binary = new File(getApplicationInfo().nativeLibraryDir, "libagent2api-server.so");
            if (!binary.exists()) {
                failStart("网关二进制缺失：" + binary.getAbsolutePath());
                return;
            }
            if (!binary.canExecute()) {
                log("[service] 警告：二进制不可执行，尝试 chmod");
                // 正常情况下 nativeLibraryDir 下的文件是可执行的；个别 ROM 会改权限。
                //noinspection ResultOfMethodCallIgnored
                binary.setExecutable(true, false);
            }
            killStaleGateways(binary);
            if (!portFree(lan, p)) {
                failStart("端口 " + p + " 已被其他程序占用，请在「本机网关」设置里换一个端口");
                return;
            }
            synchronized (LOCK) {
                if (!shouldRun || (process != null && process.isAlive())) {
                    return;
                }
                port = p;
                launch(binary, lan);
                watch();
            }
        }, "gateway-start");
        starter.setDaemon(true);
        starter.start();
    }

    private void failStart(String message) {
        synchronized (LOCK) {
            lastError = message;
            phase = "failed";
            running = false;
            ready = false;
        }
        log("[service] " + message);
        startForegroundNotification("启动失败：" + message);
        applyFloating(this);
    }

    /**
     * 从本机临时 HTTP 服务拉取旧网关的迁移包（agent2api-migrate.zip），解压到
     * {filesDir}/agent2api。只做一次：成功后写 .migration-v1 标记；失败不写标记，
     * 下次启动会再试，且不影响网关正常启动。
     */
    private void maybeImportMigration() {
        File filesDir = getFilesDir();
        File marker = new File(filesDir, MIGRATION_MARKER);
        if (marker.exists()) {
            return;
        }
        File home = new File(filesDir, "agent2api");
        File zipFile = new File(filesDir, "migrate.zip");
        HttpURLConnection conn = null;
        try {
            URL url = new URL(MIGRATION_URL);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(120000);
            conn.setRequestMethod("GET");
            int code = conn.getResponseCode();
            if (code != 200) {
                log("[service] 迁移包不可用：HTTP " + code);
                return;
            }
            try (InputStream in = conn.getInputStream();
                 FileOutputStream out = new FileOutputStream(zipFile)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                }
            }
            // 清掉旧的数据库与插件目录，避免与迁移数据混用
            for (String name : new String[]{"agent2api.db", "agent2api.db-wal", "agent2api.db-shm",
                    "plugins", "script-plugins", "runtimes"}) {
                deleteRecursively(new File(home, name));
            }
            if (!home.exists() && !home.mkdirs()) {
                throw new IOException("无法创建数据目录 " + home);
            }
            int count = 0;
            try (ZipInputStream zin = new ZipInputStream(
                    new BufferedInputStream(new FileInputStream(zipFile)))) {
                ZipEntry entry;
                byte[] buf = new byte[64 * 1024];
                while ((entry = zin.getNextEntry()) != null) {
                    String name = entry.getName();
                    if (name.startsWith("/") || name.contains("..")) {
                        continue;
                    }
                    File target = new File(home, name);
                    if (entry.isDirectory()) {
                        //noinspection ResultOfMethodCallIgnored
                        target.mkdirs();
                        continue;
                    }
                    File parent = target.getParentFile();
                    if (parent != null && !parent.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        parent.mkdirs();
                    }
                    try (FileOutputStream fo = new FileOutputStream(target)) {
                        int n;
                        while ((n = zin.read(buf)) > 0) {
                            fo.write(buf, 0, n);
                        }
                    }
                    if (name.startsWith("runtimes/") || name.startsWith("script-plugins/")) {
                        //noinspection ResultOfMethodCallIgnored
                        target.setExecutable(true, false);
                    }
                    count++;
                }
            }
            //noinspection ResultOfMethodCallIgnored
            zipFile.delete();
            //noinspection ResultOfMethodCallIgnored
            marker.createNewFile();
            log("[service] 迁移数据导入完成：共 " + count + " 个文件（旧网关的账号/密钥/插件）");
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            zipFile.delete();
            log("[service] 迁移数据导入失败（下次启动会重试）：" + e);
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    /** 升级/重装时旧版本留下的网关子进程可能还占着端口：按二进制路径找出并结束它。 */
    private void killStaleGateways(File binary) {
        String needle = binary.getAbsolutePath();
        File[] dirs = new File("/proc").listFiles();
        if (dirs == null) {
            return;
        }
        for (File dir : dirs) {
            if (!dir.getName().matches("\\d+")) {
                continue;
            }
            try {
                // 不用 java.nio.file.Files（API 26+），保持 minSdk 24 兼容
                byte[] raw;
                try (InputStream in = new FileInputStream(new File(dir, "cmdline"))) {
                    byte[] buf = new byte[1024];
                    int n = in.read(buf);
                    raw = n > 0 ? java.util.Arrays.copyOf(buf, n) : new byte[0];
                }
                if (!new String(raw, StandardCharsets.UTF_8).contains(needle)) {
                    continue;
                }
                int pid = Integer.parseInt(dir.getName());
                if (pid == android.os.Process.myPid()) {
                    continue;
                }
                log("[service] 清理残留网关进程 pid=" + pid);
                android.os.Process.killProcess(pid);
            } catch (Exception ignored) {
                // 读不到 /proc 条目就跳过
            }
        }
    }

    /** 启动前试绑一次端口：被别的程序（例如手动装的桌面版网关）占住时给出明确提示。 */
    private static boolean portFree(boolean lan, int p) {
        ServerSocket socket = null;
        try {
            socket = new ServerSocket();
            socket.bind(new InetSocketAddress(
                    InetAddress.getByName(lan ? "0.0.0.0" : "127.0.0.1"), p));
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            if (socket != null) {
                try {
                    socket.close();
                } catch (IOException ignored) {
                    // ignore
                }
            }
        }
    }

    private void launch(File binary, boolean lan) {
        try {
            File filesDir = getFilesDir();
            File home = new File(filesDir, "agent2api");
            if (!home.exists() && !home.mkdirs()) {
                throw new IOException("无法创建数据目录 " + home);
            }
            File uiDir = new File(filesDir, "ui");

            ProcessBuilder pb = new ProcessBuilder(binary.getAbsolutePath());
            pb.directory(filesDir);
            pb.redirectErrorStream(true);
            pb.environment().put("AGENT2API_PROXY_HOME", home.getAbsolutePath());
            pb.environment().put("AGENT2API_UI_DIR", uiDir.getAbsolutePath());
            pb.environment().put("AGENT2API_HOST", lan ? "0.0.0.0" : "127.0.0.1");
            pb.environment().put("AGENT2API_PROXY_PORT", String.valueOf(port));
            // 面板自更新会把 glibc 官方包下载到手机上，替换后无法启动，必须关闭。
            pb.environment().put("AGENT2API_SELF_UPDATE", "0");
            // 本机回环网关：登录页的人机验证对同机访问没有意义，关掉它避免
            // WebView 里加载验证组件失败导致进不去面板。
            pb.environment().put("AGENT2API_CAPTCHA_ENABLED", "0");
            pb.environment().put("HOME", filesDir.getAbsolutePath());
            // Bun 默认在 /data/local/tmp 建临时文件，应用沙箱不可写；改指向应用缓存目录，
            // 内置 Bun 与网关派生的子进程都会继承这个 TMPDIR。
            File cacheDir = getCacheDir();
            if (!cacheDir.exists() && !cacheDir.mkdirs()) {
                throw new IOException("无法创建缓存目录 " + cacheDir);
            }
            pb.environment().put("TMPDIR", cacheDir.getAbsolutePath());
            pb.environment().put("AGENT2API_ANDROID_SDK", String.valueOf(Build.VERSION.SDK_INT));
            pb.environment().put("RUST_BACKTRACE", "1");

            process = pb.start();
            running = true;
            lastExitCode = -1;
            log("[service] 已启动网关进程 pid=" + pidOf(process) + "，监听 " + (lan ? "0.0.0.0" : "127.0.0.1") + ":" + port);

            final Process current = process;
            Thread pump = new Thread(() -> {
                try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(current.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        log(line);
                    }
                } catch (IOException ignored) {
                    // 进程退出时流会关闭，属正常路径
                }
            }, "gateway-log");
            pump.setDaemon(true);
            pump.start();
        } catch (Exception e) {
            running = false;
            phase = "failed";
            lastError = "启动网关进程失败：" + e;
            log("[service] " + lastError);
            startForegroundNotification("启动失败");
            applyFloating(this);
        }
    }

    /** 监听进程退出 + 健康探测 + 异常重启。 */
    private void watch() {
        final Process current = process;
        if (current == null) {
            return;
        }
        Thread watcher = new Thread(() -> {
            // 1) 健康探测：最多等 60 秒
            boolean ok = false;
            for (int i = 0; i < 60 && shouldRun && current.isAlive(); i++) {
                if (probeHealth(port)) {
                    ok = true;
                    break;
                }
                try {
                    Thread.sleep(1000);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
            if (ok) {
                ready = true;
                phase = "running";
                log("[service] 网关健康检查通过：http://127.0.0.1:" + port + "/health");
                startForegroundNotification("运行中 · 127.0.0.1:" + port);
                applyFloating(this);
            } else if (shouldRun && current.isAlive()) {
                phase = "unhealthy";
                log("[service] 健康检查超时（60 秒），进程仍在运行，继续观察");
                startForegroundNotification("启动较慢，仍在等待…");
                applyFloating(this);
            }

            // 2) 等待进程退出
            try {
                int code = current.waitFor();
                lastExitCode = code;
                log("[service] 网关进程退出，exitCode=" + code);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }

            long delay;
            synchronized (LOCK) {
                if (process != current) {
                    return;
                }
                process = null;
                running = false;
                ready = false;
                if (!shouldRun) {
                    phase = "stopped";
                    startForegroundNotification("已停止");
                    stopForegroundCompat();
                    stopSelf();
                    return;
                }
                if (restarts >= 5) {
                    phase = "failed";
                    lastError = "网关多次异常退出（最后退出码 " + lastExitCode + "）";
                    startForegroundNotification("启动失败");
                    stopForegroundCompat();
                    applyFloating(this);
                    return;
                }
                restarts++;
                phase = "restarting";
                delay = Math.min(10, 2L * restarts);
                log("[service] 异常退出，将在 " + delay + " 秒后第 " + restarts + " 次重启");
                applyFloating(this);
            }
            // 等待不要持锁：否则 stopGateway()（主线程）会被卡住最多 10 秒
            try {
                Thread.sleep(delay * 1000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
            synchronized (LOCK) {
                if (!shouldRun || (process != null && process.isAlive())) {
                    return;
                }
                launch(new File(getApplicationInfo().nativeLibraryDir, "libagent2api-server.so"),
                        prefs(this).getBoolean("lan", false));
                watch();
            }
        }, "gateway-watch");
        watcher.setDaemon(true);
        watcher.start();
    }

    private boolean probeHealth(int p) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("http://127.0.0.1:" + p + "/health");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(1500);
            conn.setReadTimeout(1500);
            conn.setRequestMethod("GET");
            int code = conn.getResponseCode();
            return code >= 200 && code < 400;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private void stopGateway() {
        shouldRun = false;
        synchronized (LOCK) {
            killProcess();
            running = false;
            ready = false;
            phase = "stopped";
            stopForegroundCompat();
            releaseWakeLock();
            KeepAliveReceiver.cancel(this);
            unregisterOverlayWatcher();
            FloatingBall.hide();
            stopSelf();
        }
    }

    private void killProcess() {
        Process current = process;
        process = null;
        if (current == null) {
            return;
        }
        current.destroy();
        try {
            if (!current.waitFor(2, java.util.concurrent.TimeUnit.SECONDS)) {
                current.destroyForcibly();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            current.destroyForcibly();
        }
    }

    // ───────────────────────────── 面板解压 ──────────────────────────

    /**
     * 把 assets/ui 解压到 {filesDir}/ui。用 .ui-stamp 记录解压时的 versionCode，
     * 版本变化时重新解压（面板资源随 APK 走，不会出现旧面板配新服务端）。
     */
    private String prepareUi() {
        File target = new File(getFilesDir(), "ui");
        String stamp = String.valueOf(getVersionCode());
        File stampFile = new File(target, UI_STAMP);
        if (stampFile.isFile()) {
            try (FileInputStream in = new FileInputStream(stampFile)) {
                byte[] buf = new byte[32];
                int n = in.read(buf);
                if (n > 0 && stamp.equals(new String(buf, 0, n, StandardCharsets.UTF_8).trim())) {
                    return null;
                }
            } catch (IOException ignored) {
                // 读不到就重新解压
            }
        }
        try {
            deleteRecursively(target);
            if (!target.mkdirs()) {
                return "无法创建 " + target;
            }
            copyAssetDir("ui", target);
            try (FileOutputStream out = new FileOutputStream(stampFile)) {
                out.write(stamp.getBytes(StandardCharsets.UTF_8));
            }
            log("[service] 面板资源已解压到 " + target);
            return null;
        } catch (Exception e) {
            return String.valueOf(e);
        }
    }

    private void copyAssetDir(String assetPath, File dest) throws IOException {
        String[] children = getAssets().list(assetPath);
        if (children == null || children.length == 0) {
            // 叶子：单个文件
            try (InputStream in = getAssets().open(assetPath);
                 FileOutputStream out = new FileOutputStream(dest)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                }
            }
            return;
        }
        if (!dest.exists() && !dest.mkdirs()) {
            throw new IOException("无法创建目录 " + dest);
        }
        for (String child : children) {
            copyAssetDir(assetPath + "/" + child, new File(dest, child));
        }
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) {
            return;
        }
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) {
                deleteRecursively(child);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    private long getVersionCode() {
        try {
            if (Build.VERSION.SDK_INT >= 28) {
                return getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
            }
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    // ───────────────────────────── 通知 / 唤醒锁 ─────────────────────

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "本机网关", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Agent2API 本机网关运行状态");
            channel.setShowBadge(false);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification(String text) {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, flags);
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("Agent2API 本机网关")
                .setContentText(text)
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setOngoing(true)
                .setContentIntent(pi)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    private void startForegroundNotification(String text) {
        Notification notification = buildNotification(text);
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIFICATION_ID, notification, 0);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            log("[service] startForeground 失败：" + e);
        }
    }

    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= 24) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            //noinspection deprecation
            stopForeground(true);
        }
    }

    /**
     * 监听悬浮窗权限变化：用户在系统设置里授权/收回「显示在其他应用上层」时，
     * 立即同步悬浮球，不必等下次轮询。
     */
    private void registerOverlayWatcher() {
        if (overlayWatcher != null) {
            return;
        }
        try {
            AppOpsManager ops = (AppOpsManager) getSystemService(Context.APP_OPS_SERVICE);
            if (ops == null) {
                return;
            }
            overlayWatcher = new AppOpsManager.OnOpChangedListener() {
                @Override
                public void onOpChanged(String op, String packageName) {
                    if (getPackageName().equals(packageName)) {
                        applyFloating(GatewayService.this);
                    }
                }
            };
            //noinspection deprecation
            ops.startWatchingMode(AppOpsManager.OPSTR_SYSTEM_ALERT_WINDOW,
                    getPackageName(), overlayWatcher);
        } catch (Exception e) {
            android.util.Log.e(TAG, "监听悬浮窗权限失败", e);
            overlayWatcher = null;
        }
    }

    private void unregisterOverlayWatcher() {
        if (overlayWatcher == null) {
            return;
        }
        try {
            AppOpsManager ops = (AppOpsManager) getSystemService(Context.APP_OPS_SERVICE);
            if (ops != null) {
                ops.stopWatchingMode(overlayWatcher);
            }
        } catch (Exception ignored) {
            // ignore
        }
        overlayWatcher = null;
    }

    private void acquireWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm == null) {
                return;
            }
            if (wakeLock == null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "agent2api:gateway");
                wakeLock.setReferenceCounted(false);
            }
            wakeLock.acquire();
        } catch (Exception e) {
            log("[service] 获取 WakeLock 失败：" + e);
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
            // ignore
        }
    }

    private static long pidOf(Process p) {
        try {
            // Java 9+ 的 Process.pid() 在 Android 上不可用，反射兜底
            java.lang.reflect.Method m = p.getClass().getMethod("pid");
            Object v = m.invoke(p);
            return v instanceof Long ? (Long) v : -1;
        } catch (Exception e) {
            return -1;
        }
    }
}
