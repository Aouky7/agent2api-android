package com.agent2api.mobile;

import android.os.SystemClock;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

final class LocalReleaseConnection {
    /**
     * 本地网关版的自有发布库：更新包来自 Aouky7/agent2api-android 的 GitHub Release。
     * 资产链接形如 https://github.com/<repo>/releases/download/<tag>/<file>.apk
     */
    private static final String LOCAL_RELEASE_PREFIX =
        "/Aouky7/agent2api-android/releases/download/";

    static boolean isWebsiteAsset(URL url) {
        if (!"https".equals(url.getProtocol())
            || (url.getPort() != -1 && url.getPort() != 443)
            || url.getUserInfo() != null || url.getQuery() != null || url.getRef() != null) {
            return false;
        }
        String host = url.getHost();
        String path = url.getPath();
        if ("agent2api.dev".equalsIgnoreCase(host)) return path.startsWith("/downloads/");
        if ("cdn.agent2api.dev".equalsIgnoreCase(host)) return path.startsWith("/agent2api/installers/");
        return false;
    }

    static boolean isLocalReleaseAsset(URL url) {
        if (!"https".equals(url.getProtocol())
            || (url.getPort() != -1 && url.getPort() != 443)
            || url.getUserInfo() != null || url.getQuery() != null || url.getRef() != null) {
            return false;
        }
        return "github.com".equalsIgnoreCase(url.getHost())
            && url.getPath().startsWith(LOCAL_RELEASE_PREFIX);
    }

    /** 起始地址只允许官网或本仓库的 Release 资产 */
    static boolean isTrustedAsset(URL url) {
        return isWebsiteAsset(url) || isLocalReleaseAsset(url);
    }

    /** 镜像模式：只要求 https 且不带 userinfo；最终安装包仍会做 SHA-256 校验。 */
    static boolean isHttpsTarget(URL url) {
        return "https".equalsIgnoreCase(url.getProtocol()) && url.getUserInfo() == null;
    }

    /**
     * 重定向目标：官网 CDN，或 GitHub 的发布资产主机。
     * GitHub 在 302 后会跳到 release-assets.githubusercontent.com / objects.githubusercontent.com，
     * 且带一次性签名查询参数（所以这里不再要求无 query）。
     */
    static boolean isTrustedRedirect(URL url) {
        if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null) return false;
        String host = url.getHost();
        if ("agent2api.dev".equalsIgnoreCase(host) || "cdn.agent2api.dev".equalsIgnoreCase(host)) {
            return isWebsiteAsset(url);
        }
        if ("github.com".equalsIgnoreCase(host)) {
            return url.getPath().startsWith(LOCAL_RELEASE_PREFIX);
        }
        return host.toLowerCase(java.util.Locale.ROOT).endsWith(".githubusercontent.com");
    }

    /**
     * 打开下载连接，跟随最多 5 次重定向。
     *
     * @param range     断点续传请求头（如 "bytes=1048576-"）；null 表示从头下载
     * @param mirrorMode true 表示起始地址是「镜像前缀 + 本仓库 Release 资产」，
     *                   允许镜像/CDN 的 https 重定向；安装包最终会做 SHA-256 校验
     */
    static HttpURLConnection open(String startUrl, long deadline,
        AtomicBoolean cancelled, Set<HttpURLConnection> connections,
        String range, boolean mirrorMode) throws Exception {
        URL target = new URL(startUrl);
        if (mirrorMode) {
            if (!isHttpsTarget(target)) throw new Exception("镜像下载地址必须使用 HTTPS");
        } else if (!isTrustedAsset(target)) {
            throw new Exception("更新包只能从 Agent2API 官网或本项目的发布库下载");
        }
        for (int hop = 0; hop < 5; hop++) {
            if (cancelled.get() || Thread.currentThread().isInterrupted()) throw new Exception("已取消下载");
            HttpURLConnection connection = (HttpURLConnection) target.openConnection();
            connections.add(connection);
            try {
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(remaining(deadline));
                connection.setReadTimeout(remaining(deadline));
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("User-Agent", "agent2api-mobile");
                connection.setRequestProperty("Accept", "application/octet-stream");
                connection.setRequestProperty("Accept-Encoding", "identity");
                if (range != null && !range.isEmpty()) {
                    connection.setRequestProperty("Range", range);
                }
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null || location.isEmpty()) throw new Exception("重定向缺少 Location");
                    target = new URL(target, location);
                    if (mirrorMode) {
                        if (!isHttpsTarget(target)) throw new Exception("镜像重定向到了不安全的地址");
                    } else if (!isTrustedRedirect(target)) {
                        throw new Exception("更新包重定向到了不可信的地址");
                    }
                    close(connection, connections);
                    continue;
                }
                connection.setReadTimeout(30_000);
                return connection;
            } catch (Exception error) {
                close(connection, connections);
                throw error;
            }
        }
        throw new Exception("重定向次数过多");
    }

    static int remaining(long deadline) throws Exception {
        long remaining = deadline - SystemClock.elapsedRealtime();
        if (remaining <= 0) throw new Exception("连接更新服务器超时");
        return (int) Math.min(15_000, remaining);
    }

    static void close(HttpURLConnection connection, Set<HttpURLConnection> connections) {
        if (connection == null) return;
        connections.remove(connection);
        connection.disconnect();
    }
}
