package com.agent2api.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PorterDuff;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * 原生 WebView 桥接 Activity：在 App 内嵌打开网关 Web 管理面板的设置页。
 *
 * ── 为什么用原生 WebView 而不是 App 内 iframe ──────────
 * App 的页面 origin 是 https://localhost，网关是 http://127.0.0.1:3065（跨站 + 混合内容）。
 * Web 面板会话 Cookie 是 HttpOnly + SameSite=Lax，跨站 iframe 既不回带 Cookie，
 * 也不允许父页面跨源写它的 localStorage。原生 Activity 的 WebView 直接以网关地址
 * 作为顶层文档加载（同源 Cookie 天然生效），并通过本地 localStorage 注入
 * agent2api.panelAuth 供官方 web_shim 走 x-panel-token 请求头兜底 —— 双保险免登。
 *
 * ── 令牌回传（避免 refresh 轮换分叉）─────────────────
 * web_shim 在 access 过期时会自动轮换 refresh 并写回 localStorage。关闭本页前把
 * 最新的 access/refresh/expiresAt 读出来放在 result Intent 里，App 收到后写回
 * 自己的存储，保证两侧始终是同一条最新令牌链。
 */
public class WebPanelActivity extends Activity {
    public static final String EXTRA_BASE_URL = "baseUrl";
    public static final String EXTRA_ACCESS = "accessToken";
    public static final String EXTRA_REFRESH = "refreshToken";
    public static final String EXTRA_EXPIRES_AT = "expiresAt";
    public static final String EXTRA_API_KEY = "apiKey";
    public static final String EXTRA_CATEGORY = "category";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_DARK = "dark";

    private String origin = "";
    private String accessToken = "";
    private String refreshToken = "";
    private long expiresAt = 0L;
    private String apiKey = "";
    private String category = "";
    private boolean dark = false;

    private WebView webView;
    private ProgressBar progressBar;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean finishing = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        Intent intent = getIntent();
        dark = intent.getBooleanExtra(EXTRA_DARK, false);
        setTheme(dark ? android.R.style.Theme_Material_NoActionBar : android.R.style.Theme_Material_Light_NoActionBar);
        super.onCreate(savedInstanceState);

        String baseUrl = trimSlash(intent.getStringExtra(EXTRA_BASE_URL));
        accessToken = str(intent.getStringExtra(EXTRA_ACCESS));
        refreshToken = str(intent.getStringExtra(EXTRA_REFRESH));
        expiresAt = intent.getLongExtra(EXTRA_EXPIRES_AT, 0L);
        apiKey = str(intent.getStringExtra(EXTRA_API_KEY));
        category = str(intent.getStringExtra(EXTRA_CATEGORY));
        String title = str(intent.getStringExtra(EXTRA_TITLE));
        if (title.isEmpty()) title = "Web 面板设置";

        Uri parsed = Uri.parse(baseUrl);
        String scheme = parsed.getScheme();
        String authority = parsed.getAuthority();
        if (scheme == null || authority == null || (!scheme.equals("http") && !scheme.equals("https"))) {
            Toast.makeText(this, "网关地址无效，无法打开 Web 设置", Toast.LENGTH_LONG).show();
            finish();
            return;
        }
        origin = scheme + "://" + authority;

        int bgColor = Color.parseColor(dark ? "#0b0c0f" : "#f6f4f0");
        int cardColor = Color.parseColor(dark ? "#15171b" : "#fffdfa");
        int dividerColor = Color.parseColor(dark ? "#2a2d35" : "#e7e4de");
        int textColor = Color.parseColor(dark ? "#f2f3f5" : "#1c1d21");
        int accentColor = Color.parseColor(dark ? "#6aa6ff" : "#2563eb");

        getWindow().setStatusBarColor(cardColor);
        getWindow().setNavigationBarColor(bgColor);
        if (Build.VERSION.SDK_INT >= 26) {
            int flags = dark ? 0 : (View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            getWindow().getDecorView().setSystemUiVisibility(flags);
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(bgColor);

        View statusSpacer = new View(this);
        statusSpacer.setBackgroundColor(cardColor);
        root.addView(statusSpacer, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, getStatusBarHeight()));

        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(cardColor);
        topBar.setPadding(dp(8), 0, dp(8), 0);

        TextView backBtn = makeButton("‹ 返回", accentColor, 15f, Typeface.DEFAULT);
        backBtn.setOnClickListener(v -> finishBridge());

        TextView titleView = new TextView(this);
        titleView.setText(title);
        titleView.setTextColor(textColor);
        titleView.setTextSize(15f);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);

        TextView refreshBtn = makeButton("刷新", accentColor, 14f, Typeface.DEFAULT);
        refreshBtn.setOnClickListener(v -> {
            if (webView != null) webView.reload();
        });
        TextView browserBtn = makeButton("浏览器", accentColor, 14f, Typeface.DEFAULT);
        browserBtn.setOnClickListener(v -> openExternal(currentUrl()));

        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        titleLp.leftMargin = dp(2);
        titleLp.rightMargin = dp(4);
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        btnLp.leftMargin = dp(2);

        topBar.addView(backBtn, btnLp);
        topBar.addView(titleView, titleLp);
        topBar.addView(refreshBtn, btnLp);
        topBar.addView(browserBtn, btnLp);
        root.addView(topBar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));

        View divider = new View(this);
        divider.setBackgroundColor(dividerColor);
        root.addView(divider, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgress(15);
        progressBar.getProgressDrawable().setColorFilter(accentColor, PorterDuff.Mode.SRC_IN);
        LinearLayout.LayoutParams progLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(2));
        root.addView(progressBar, progLp);

        webView = new WebView(this);
        webView.setBackgroundColor(bgColor);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setMediaPlaybackRequiresUserGesture(false);
        if (Build.VERSION.SDK_INT >= 21) {
            ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= 21) cm.setAcceptThirdPartyCookies(webView, true);
        if (!accessToken.isEmpty() && !refreshToken.isEmpty()) {
            cm.setCookie(origin + "/", "agent2api-panel=" + accessToken + "." + refreshToken + "; Path=/");
        }

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                progressBar.setVisibility(View.GONE);
                injectBootstrap(view);
            }
        });

        root.addView(webView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        // ?from=login 在 Cookie 尚未生效时也绕过服务端 302 登录跳转；
        // web_shim 启动后会自动用 history.replaceState 抹掉这个参数。
        webView.loadUrl(origin + "/?from=login");
    }

    private TextView makeButton(String label, int color, float sp, Typeface typeface) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(color);
        tv.setTextSize(sp);
        tv.setTypeface(typeface);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(dp(10), dp(8), dp(10), dp(8));
        TypedValue out = new TypedValue();
        getTheme().resolveAttribute(android.R.attr.selectableItemBackground, out, true);
        tv.setBackgroundResource(out.resourceId);
        return tv;
    }

    private boolean handleUrl(String url) {
        try {
            Uri uri = Uri.parse(url);
            String scheme = uri.getScheme();
            if (scheme != null && (scheme.equals("http") || scheme.equals("https"))) {
                if (origin.equals(uri.getScheme() + "://" + uri.getAuthority())) {
                    return false;
                }
            }
            openExternal(url);
            return true;
        } catch (Exception e) {
            openExternal(url);
            return true;
        }
    }

    private void openExternal(String url) {
        if (url == null || url.trim().isEmpty()) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException e) {
            Toast.makeText(this, "没有找到可打开该链接的应用", Toast.LENGTH_SHORT).show();
        }
    }

    private String currentUrl() {
        String u = webView != null ? webView.getUrl() : null;
        if (u == null || u.isEmpty() || u.startsWith("about:")) return origin + "/";
        return u;
    }

    private void injectBootstrap(WebView view) {
        if (view == null) return;
        String catJs = JSONObject.quote(category);
        String authJson = "";
        if (!accessToken.isEmpty()) {
            try {
                JSONObject o = new JSONObject();
                o.put("access", accessToken);
                o.put("refresh", refreshToken);
                o.put("expiresAt", expiresAt);
                authJson = o.toString();
            } catch (JSONException ignored) {
            }
        }
        String authJs = JSONObject.quote(authJson);
        String keyJs = JSONObject.quote(apiKey);
        String js = "(function(){try{"
                + "var CAT=" + catJs + ";"
                + "var AUTH=" + authJs + ";"
                + "var KEY=" + keyJs + ";"
                + "if(AUTH){localStorage.setItem('agent2api.panelAuth',AUTH);}"
                + "if(KEY){localStorage.setItem('agent2api.webKey',KEY);}"
                + "localStorage.setItem('workbuddy-desktop-page','settings');"
                + "localStorage.setItem('workbuddy-onboarding-v1','{\"wizardDone\":true,\"tourDone\":true,\"pendingTour\":false}');"
                + "if(CAT){localStorage.setItem('workbuddy-desktop-settings-cat',CAT);}"
                + "var tries=0;"
                + "var timer=setInterval(function(){"
                + "tries++;"
                + "try{"
                + "var skip=document.querySelector('.ob-wizard-layer .sidebar-foot button');"
                + "if(skip){skip.click();}"
                + "if(window.wbApp&&window.wbApp.showPage&&window.wbApp.currentPage!=='settings'){"
                + "window.wbApp.showPage('settings');}"
                + "if(window.wbSettingsPanel){"
                + "if(CAT){window.wbSettingsPanel.showCategory(CAT);"
                + "var item=document.querySelector('.settings-nav-item[data-cat=\"'+CAT+'\"]');"
                + "if(item){item.click();}else{return;}}"
                + "clearInterval(timer);return;}"
                + "}catch(e){}"
                + "if(tries>40){clearInterval(timer);}"
                + "},250);"
                + "}catch(e){}})();";
        view.evaluateJavascript(js, null);
    }

    private void finishBridge() {
        if (finishing) return;
        finishing = true;
        if (webView == null) {
            finishNow("");
            return;
        }
        final boolean[] done = new boolean[1];
        final String[] captured = new String[1];
        mainHandler.postDelayed(() -> {
            if (!done[0]) {
                done[0] = true;
                finishNow(captured[0]);
            }
        }, 600);
        webView.evaluateJavascript(
                "(function(){try{return localStorage.getItem('agent2api.panelAuth')||''}catch(e){return ''}})()",
                value -> {
                    if (done[0]) return;
                    done[0] = true;
                    captured[0] = unwrapJsString(value);
                    finishNow(captured[0]);
                });
    }

    private void finishNow(String authJson) {
        Intent data = new Intent();
        if (authJson != null && !authJson.isEmpty()) {
            try {
                JSONObject o = new JSONObject(authJson);
                String a = o.optString("access", "");
                String r = o.optString("refresh", "");
                long exp = o.optLong("expiresAt", 0L);
                if (!a.isEmpty()) data.putExtra(EXTRA_ACCESS, a);
                if (!r.isEmpty()) data.putExtra(EXTRA_REFRESH, r);
                if (exp > 0) data.putExtra(EXTRA_EXPIRES_AT, exp);
            } catch (JSONException ignored) {
            }
        }
        setResult(RESULT_OK, data);
        finish();
    }

    private static String unwrapJsString(String raw) {
        if (raw == null) return "";
        try {
            Object v = new JSONTokener(raw).nextValue();
            return v instanceof String ? (String) v : "";
        } catch (Exception e) {
            return "";
        }
    }

    private int getStatusBarHeight() {
        int id = getResources().getIdentifier("status_bar_height", "dimen", "android");
        if (id > 0) return getResources().getDimensionPixelSize(id);
        return dp(24);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private static String str(String s) {
        return s == null ? "" : s.trim();
    }

    private static String trimSlash(String s) {
        String v = str(s);
        while (v.endsWith("/")) v = v.substring(0, v.length() - 1);
        return v;
    }

    @Override
    public void onBackPressed() {
        finishBridge();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && event.getRepeatCount() == 0) {
            if (webView != null && webView.canGoBack()) {
                webView.goBack();
            } else {
                finishBridge();
            }
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            try {
                webView.stopLoading();
                webView.destroy();
            } catch (Exception ignored) {
            }
            webView = null;
        }
        super.onDestroy();
    }
}
