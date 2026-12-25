package com.agent2api.mobile;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 应用内更新：下载 APK 到应用私有缓存目录，再交给系统安装器。
 *
 * ── 为什么自己写而不用 @capacitor/filesystem ──────────────────────
 * 那个插件没有「下载」能力（只有读写），而 `CapacitorHttp` 会把整个响应读进
 * 内存 —— 几十 MB 的安装包会直接把 WebView 撑爆。这里用 HttpURLConnection
 * 边读边写，内存占用只有缓冲区大小。
 *
 * ── 为什么放 cacheDir 而不是外部存储 ────────────────────────────
 * 不需要任何存储权限；FileProvider 通过 `file_paths.xml` 的 `<cache-path>`
 * 已经把这个目录纳管（见 `res/xml/file_paths.xml`）。
 *
 * ── 安装权限 ────────────────────────────────────────────────────
 * Android 8.0 起「安装未知来源应用」是按应用授权的。没授权时 `startActivity`
 * 会抛 ActivityNotFoundException 或静默失败，所以先查
 * `canRequestPackageInstalls()`；没有就返回 `needsPermission: true`，
 * 由界面引导用户去系统设置页打开（见 `openInstallPermissionSettings`）。
 * 不在这里直接跳设置页 —— 那样用户不知道发生了什么就被弹出应用。
 */
@CapacitorPlugin(name = "LocalApkUpdater")
public class LocalApkUpdaterPlugin extends Plugin {

    /** 下载线程：单线程足够（同一时刻只该有一个下载任务） */
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    /** 下载中的取消标志（`download` 与 `cancel` 之间共享） */
    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private final AtomicBoolean operationActive = new AtomicBoolean(false);
    private final Set<HttpURLConnection> connections = ConcurrentHashMap.newKeySet();
    private static final long MAX_BYTES = 600L * 1024 * 1024;

    /** 目标文件：应用缓存目录下的固定名，重下时覆盖 */
    private File targetFile() {
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return new File(dir, "agent2api-local-update.apk");
    }

    /** 未完成的下载文件按 sha256 前缀区分：换版本不会把旧包接着拼；重试同一版本可续传。 */
    private File partialFile(String hash) {
        return new File(targetFile().getParentFile(),
            "agent2api-local-update-" + hash.substring(0, 12) + ".part");
    }

    /**
     * 下载 APK。参数 `{ url, sourceUrl?, sha256, size }`。
     *
     *   · 直连：url == sourceUrl（GitHub Release 资产，或官网安装包）；
     *   · 镜像：url = <镜像前缀><sourceUrl>，sourceUrl 必须是本仓库 Release 资产，
     *     且整体必须是 https 地址（镜像前缀由界面配置，原生侧只校验拼接关系）；
     *   · 不支持 Range / 断点的服务器会退化为从头下载；
     *   · 下载完成后统一对完整文件做 SHA-256 校验，镜像无法替换安装包。
     *
     * 进度通过 `downloadProgress` 事件推送（`{received, total, percent, resumedFrom?}`）。
     */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || url.isEmpty()) {
            call.reject("缺少下载地址");
            return;
        }
        String sourceUrl = call.getString("sourceUrl", "");
        String expectedHash = call.getString("sha256", "");
        if (expectedHash == null || !expectedHash.matches("[0-9a-fA-F]{64}")) {
            call.reject("安装包缺少可信校验值");
            return;
        }
        final String hash = expectedHash.toLowerCase(java.util.Locale.ROOT);
        boolean mirrorMode = false;
        try {
            URL target = new URL(url);
            if (sourceUrl != null && !sourceUrl.isEmpty()) {
                URL source = new URL(sourceUrl);
                if (!LocalReleaseConnection.isLocalReleaseAsset(source)) {
                    call.reject("更新包只能从本项目的发布库下载");
                    return;
                }
                if (!url.equals(sourceUrl)) {
                    // 镜像前缀 + 原始 Release 资产地址
                    if (!url.endsWith(sourceUrl)
                        || !"https".equalsIgnoreCase(target.getProtocol())
                        || target.getHost() == null || target.getHost().isEmpty()
                        || target.getUserInfo() != null || target.getQuery() != null
                        || target.getRef() != null) {
                        call.reject("镜像下载地址无效");
                        return;
                    }
                    mirrorMode = true;
                }
            } else if (!LocalReleaseConnection.isTrustedAsset(target)) {
                call.reject("更新包只能从 Agent2API 官网或本项目的发布库下载");
                return;
            }
        } catch (Exception error) {
            call.reject("安装包地址无效");
            return;
        }
        final boolean viaMirror = mirrorMode;
        final long expectedSize = call.getData().optLong("size", 0);
        if (expectedSize <= 0 || expectedSize > MAX_BYTES) { call.reject("安装包大小无效"); return; }
        if (!operationActive.compareAndSet(false, true)) { call.reject("下载正在进行"); return; }
        cancelled.set(false);

        executor.execute(() -> {
            FileOutputStream output = null;
            InputStream input = null;
            HttpURLConnection connection = null;
            JSObject result = null;
            String failure = null;
            boolean deletePartial = false;
            File file = partialFile(hash);
            try {
                if (!file.getParentFile().exists() && !file.getParentFile().mkdirs()) {
                    throw new Exception("无法创建下载目录");
                }
                // 清理旧版本的 .part 残留
                File[] leftovers = file.getParentFile().listFiles((dir, name) ->
                    name.startsWith("agent2api-local-update-") && name.endsWith(".part")
                        && !name.equals(file.getName()));
                if (leftovers != null) {
                    for (File leftover : leftovers) {
                        //noinspection ResultOfMethodCallIgnored
                        leftover.delete();
                    }
                }
                File old = targetFile();
                if (old.exists() && !old.delete()) throw new Exception("无法清理上次下载的安装包");
                if (cancelled.get()) throw new Exception("已取消下载");

                long offset = 0;
                if (file.exists()) {
                    offset = file.length();
                    if (offset >= expectedSize) {
                        // 极端情况下留下了一个完整的 .part：重新下更稳妥
                        //noinspection ResultOfMethodCallIgnored
                        file.delete();
                        offset = 0;
                    }
                }
                if (offset > 0) {
                    GatewayService.appendLog("[更新] 发现 " + offset + " 字节未完成数据，尝试续传");
                }

                long deadline = SystemClock.elapsedRealtime() + 30_000;
                for (int attempt = 0; attempt < 2; attempt++) {
                    if (cancelled.get()) throw new Exception("已取消下载");
                    String range = offset > 0 ? "bytes=" + offset + "-" : null;
                    connection = LocalReleaseConnection.open(
                        url, deadline, cancelled, connections, range, viaMirror);
                    int status = connection.getResponseCode();
                    if (status == 416 && offset > 0) {
                        // 服务器不接受这个续传位置：丢掉 .part 从头来
                        LocalReleaseConnection.close(connection, connections);
                        connection = null;
                        if (!file.delete()) throw new Exception("无法重置续传文件");
                        offset = 0;
                        continue;
                    }
                    if (status == 429) throw new Exception("更新服务器请求过于频繁，请稍后重试");
                    if (status != HttpURLConnection.HTTP_OK && status != 206) {
                        throw new Exception("服务器返回 HTTP " + status);
                    }
                    if (status == 206) {
                        if (offset <= 0) throw new Exception("服务器返回了意外的续传响应");
                        String contentRange = connection.getHeaderField("Content-Range");
                        if (contentRange != null && !contentRange.startsWith("bytes " + offset + "-")) {
                            throw new Exception("续传位置与服务器不一致");
                        }
                    } else if (offset > 0) {
                        // 服务器忽略 Range：从头下载（FileOutputStream 会截断旧数据）
                        offset = 0;
                    }
                    long declared = connection.getContentLengthLong();
                    if (declared > MAX_BYTES) throw new Exception("安装包超过体积上限");
                    // 服务器声明的剩余字节数应与发布信息一致（避免把错误页或错位续传当成安装包）
                    long expectedRemaining = expectedSize - offset;
                    if (declared > 0 && declared != expectedRemaining) {
                        throw new Exception("安装包大小与发布信息不一致（服务器 " + declared
                            + " / 预期 " + expectedRemaining + " 字节）");
                    }
                    input = connection.getInputStream();
                    output = new FileOutputStream(file, offset > 0);
                    long received = offset;
                    emitProgress(received, expectedSize, offset);
                    byte[] buffer = new byte[64 * 1024];
                    long lastEmit = 0;
                    int read;
                    while ((read = input.read(buffer)) != -1) {
                        if (cancelled.get()) throw new Exception("已取消下载");
                        received += read;
                        if (received > expectedSize || received > MAX_BYTES) {
                            deletePartial = true;
                            throw new Exception("安装包超过发布体积，已拒绝使用");
                        }
                        output.write(buffer, 0, read);
                        long now = System.currentTimeMillis();
                        if (now - lastEmit > 200) {
                            lastEmit = now;
                            emitProgress(received, expectedSize, 0);
                        }
                    }
                    output.flush();
                    output.close();
                    output = null;
                    input.close();
                    input = null;
                    if (cancelled.get()) throw new Exception("已取消下载");
                    if (received != expectedSize) {
                        // 连接提前断开：保留 .part，重试时从该位置续传
                        throw new Exception("下载中断（" + received + "/" + expectedSize + " 字节），重试会继续");
                    }
                    String actual = sha256Hex(file);
                    if (!actual.equalsIgnoreCase(hash)) {
                        deletePartial = true;
                        throw new Exception("安装包 SHA-256 与可信发布校验值不一致，已拒绝使用");
                    }
                    File target = targetFile();
                    if (target.exists() && !target.delete()) throw new Exception("无法替换旧的安装包");
                    if (!file.renameTo(target)) throw new Exception("无法保存校验后的安装包");
                    emitProgress(received, expectedSize, 0);
                    result = new JSObject();
                    result.put("path", target.getAbsolutePath());
                    result.put("size", received);
                    break;
                }
            } catch (Exception error) {
                failure = cancelled.get() ? "已取消下载" : "下载失败：" + error.getMessage();
            } finally {
                try { if (input != null) input.close(); } catch (Exception ignored) { }
                try { if (output != null) output.close(); } catch (Exception ignored) { }
                LocalReleaseConnection.close(connection, connections);
                if (deletePartial) {
                    //noinspection ResultOfMethodCallIgnored
                    file.delete();
                }
                operationActive.set(false);
            }
            if (failure != null) call.reject(failure);
            else if (result != null) call.resolve(result);
            else call.reject("下载失败");
        });
    }

    private void emitProgress(long received, long total, long resumedFrom) {
        JSObject data = new JSObject();
        data.put("received", received);
        data.put("total", total);
        data.put("percent", total > 0 ? (int) (received * 100 / total) : -1);
        if (resumedFrom > 0) data.put("resumedFrom", resumedFrom);
        notifyListeners("downloadProgress", data);
    }

    /** 对完整文件计算 SHA-256（续传拼接后也按整包校验）。 */
    private static String sha256Hex(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
        }
        StringBuilder actual = new StringBuilder();
        for (byte value : digest.digest()) {
            actual.append(String.format(java.util.Locale.ROOT, "%02x", value & 0xff));
        }
        return actual.toString();
    }

    /** 取消正在进行的下载（已下好的包不动 —— 取消只针对「正在下」这个动作） */
    @PluginMethod
    public void cancel(PluginCall call) {
        cancelled.set(true);
        for (HttpURLConnection connection : connections) LocalReleaseConnection.close(connection, connections);
        call.resolve();
    }

    private void startActivitySafely(Intent intent, boolean forceNewTask) {
        // 反射取 Activity：末尾的 getActivity() 返回 AppCompatActivity，直接调用会
        // 把 androidx.appcompat 依赖拖进编译期（安卓本地版的离线打包只有 core 依赖）。
        Activity activity = currentActivity();
        if (activity != null && !activity.isFinishing() && !activity.isDestroyed()) {
            if (forceNewTask) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            }
            activity.startActivity(intent);
        } else {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
    }

    private Activity currentActivity() {
        try {
            Object value = getClass().getMethod("getActivity").invoke(this);
            return value instanceof Activity ? (Activity) value : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    @SuppressWarnings("deprecation")
    private PackageInfo getInstalledPackageInfo() throws PackageManager.NameNotFoundException {
        PackageManager pm = getContext().getPackageManager();
        String pkg = getContext().getPackageName();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0));
        }
        return pm.getPackageInfo(pkg, 0);
    }

    @SuppressWarnings("deprecation")
    private PackageInfo getArchivePackageInfo(File file) {
        PackageManager pm = getContext().getPackageManager();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return pm.getPackageArchiveInfo(file.getAbsolutePath(), PackageManager.PackageInfoFlags.of(0));
        }
        return pm.getPackageArchiveInfo(file.getAbsolutePath(), 0);
    }

    @SuppressWarnings("deprecation")
    private static long versionCodeOf(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return info.getLongVersionCode();
        }
        return info.versionCode;
    }

    /**
     * 校验缓存目录里的 APK 是否仍然是有效的「待安装更新」。
     *
     * Android 覆盖升级后不会自动清空 cacheDir；若不比对版本，升级完成后
     * 重进设置页还会一直停留在「新版本安装包已就绪」。损坏、旧版或已安装的
     * 同版本包在这里顺手清理。
     */
    private boolean hasPendingUpdateApk(File file) {
        if (!file.exists() || file.length() <= 0) {
            if (file.exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
            return false;
        }
        try {
            PackageInfo archive = getArchivePackageInfo(file);
            if (archive == null || archive.packageName == null) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
                return false;
            }
            if (getContext().getPackageName().equals(archive.packageName)) {
                PackageInfo current = getInstalledPackageInfo();
                long archiveCode = versionCodeOf(archive);
                long currentCode = versionCodeOf(current);
                if (archiveCode < currentCode
                    || (archiveCode == currentCode && Objects.equals(archive.versionName, current.versionName))) {
                    //noinspection ResultOfMethodCallIgnored
                    file.delete();
                    return false;
                }
            }
            return true;
        } catch (Exception ignored) {
            return file.exists() && file.length() > 0;
        }
    }

    /**
     * 当前是否允许安装未知来源应用。
     *
     * Android 8.0 以下没有这个概念（默认允许），直接返回 true —— 那些版本
     * 由系统安装界面自己提示。
     */
    @PluginMethod
    public void canInstall(PluginCall call) {
        try {
            JSObject result = new JSObject();
            boolean allowed = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                allowed = getContext().getPackageManager().canRequestPackageInstalls();
            }
            result.put("allowed", allowed);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("无法检查安装权限：" + error.getMessage());
        }
    }

    /** 跳到本应用的「安装未知应用」设置页（`canInstall` 为 false 时由界面调用） */
    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve();
            return;
        }
        Uri packageUri = Uri.parse("package:" + getContext().getPackageName());
        Intent[] candidates = new Intent[] {
            new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, packageUri),
            new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES),
            new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri),
        };
        Exception lastError = null;
        for (Intent candidate : candidates) {
            try {
                startActivitySafely(candidate, false);
                call.resolve();
                return;
            } catch (Exception error) {
                lastError = error;
            }
        }
        call.reject("无法打开安装权限设置：" + (lastError != null ? lastError.getMessage() : "系统未提供对应页面"));
    }

    /**
     * 调起系统安装器。
     *
     * 用 FileProvider 生成 `content://` URI：Android 7.0 起直接传 `file://`
     * 会抛 FileUriExposedException。`FLAG_GRANT_READ_URI_PERMISSION` 把临时读
     * 权限授给安装器进程 —— 少了这个，安装器打不开文件、表现为「解析包出错」。
     */
    @PluginMethod
    public void install(PluginCall call) {
        File file = targetFile();
        if (!file.exists() || file.length() <= 0) {
            if (file.exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
            call.reject("安装包不存在，请先下载");
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !getContext().getPackageManager().canRequestPackageInstalls()) {
                call.reject("尚未授予「安装未知来源应用」权限，请先授权后再试");
                return;
            }
            PackageInfo archive = null;
            boolean archiveChecked = false;
            try {
                archive = getArchivePackageInfo(file);
                archiveChecked = true;
            } catch (Exception ignored) {
                // 个别定制 ROM 解析异常时不阻断系统安装器
            }
            if (archiveChecked && (archive == null || archive.packageName == null)) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
                call.reject("安装包已损坏，请重新下载");
                return;
            }
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                file
            );
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivitySafely(intent, true);
            call.resolve();
        } catch (Exception error) {
            call.reject("无法启动安装器：" + error.getMessage());
        }
    }

    /** 当前已下载的安装包信息（重进设置页时据此显示「已下载，待安装」） */
    @PluginMethod
    public void downloaded(PluginCall call) {
        File file = targetFile();
        boolean pending = hasPendingUpdateApk(file);
        JSObject result = new JSObject();
        result.put("exists", pending);
        result.put("size", pending ? file.length() : 0);
        call.resolve(result);
    }

    @Override
    protected void handleOnDestroy() {
        cancelled.set(true);
        for (HttpURLConnection connection : connections) LocalReleaseConnection.close(connection, connections);
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
