package com.agent2api.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.animation.ValueAnimator;
import android.widget.FrameLayout;
import androidx.core.content.ContextCompat;

/**
 * 状态悬浮球（「悬浮窗保活」）。由 {@link GatewayService} 在服务运行时显示、
 * 停止时移除；不单独起 Service，跟随前台服务进程。
 *
 * 行为：
 *   · 可拖动，松手后吸附到最近的左右屏幕边缘；
 *   · 无操作 3 秒自动贴边半隐藏（露出一半），单击打开 App，拖动不受影响；
 *   · 颜色反映网关状态：绿=运行中，橙=启动中/未就绪，红=启动失败；
 *   · 记住上次吸附的边与纵向位置，旋转屏幕后重新贴边；
 *   · 需要「显示在其他应用上层」权限（SYSTEM_ALERT_WINDOW），无权限时静默不显示。
 *
 * 注意：悬浮窗在 Android 12+ 是「从后台启动前台服务」的豁免条件之一
 * （Android 15+ 要求窗口当前可见），所以它同时也是保活链路的一环。
 */
public final class FloatingBall {

    private static final String TAG = "Agent2ApiGateway";
    private static final long HIDE_DELAY_MS = 3000L;
    private static final int COLOR_RUNNING = 0xFF34C759;
    private static final int COLOR_STARTING = 0xFFFF9F0A;
    private static final int COLOR_FAILED = 0xFFFF453A;
    private static final int COLOR_STOPPED = 0xFF8E8E93;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static FloatingBall instance;
    private static volatile boolean visible = false;

    private final Context app;
    private final WindowManager wm;
    private final SharedPreferences prefs;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final int touchSlop;

    private String style = "ball";
    private String phase = "starting";
    private boolean ready = false;
    private String edge = "right";
    private boolean hidden = false;
    private boolean attached = false;
    private boolean dragging = false;
    private boolean receiverRegistered = false;

    private BallView view;
    private WindowManager.LayoutParams lp;
    private ValueAnimator xAnimator;
    private int sizePx;
    private int screenW;
    private int screenH;
    private float downRawX;
    private float downRawY;
    private int downX;
    private int downY;

    private final Runnable hideRunnable = new Runnable() {
        @Override
        public void run() {
            hideToEdge();
        }
    };

    private final BroadcastReceiver configReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (Intent.ACTION_CONFIGURATION_CHANGED.equals(intent.getAction())) {
                onConfigurationChanged();
            }
        }
    };

    private final View.OnTouchListener touchListener = new View.OnTouchListener() {
        @Override
        public boolean onTouch(View v, MotionEvent event) {
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    cancelHide();
                    cancelAnimator();
                    downRawX = event.getRawX();
                    downRawY = event.getRawY();
                    downX = lp.x;
                    downY = lp.y;
                    dragging = false;
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    float dx = event.getRawX() - downRawX;
                    float dy = event.getRawY() - downRawY;
                    if (!dragging && (Math.abs(dx) > touchSlop || Math.abs(dy) > touchSlop)) {
                        dragging = true;
                        hidden = false;
                    }
                    if (dragging) {
                        int minX = -sizePx / 2;
                        int maxX = screenW - sizePx / 2;
                        lp.x = Math.max(minX, Math.min(maxX, (int) (downX + dx)));
                        lp.y = clampY((int) (downY + dy));
                        updateLayout();
                    }
                    return true;
                }
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL: {
                    float dx = event.getRawX() - downRawX;
                    float dy = event.getRawY() - downRawY;
                    boolean tap = !dragging && Math.abs(dx) < touchSlop && Math.abs(dy) < touchSlop;
                    dragging = false;
                    if (tap) {
                        // 半隐藏时单击同样直接打开 App（与参考实现一致）；拖动不受影响
                        openApp();
                        if (!hidden) {
                            scheduleHide();
                        }
                    } else {
                        snapAfterDrag();
                    }
                    return true;
                }
                default:
                    return false;
            }
        }
    };

    private FloatingBall(Context context) {
        this.app = context.getApplicationContext();
        this.wm = (WindowManager) app.getSystemService(Context.WINDOW_SERVICE);
        this.prefs = GatewayService.prefs(app);
        this.touchSlop = ViewConfiguration.get(app).getScaledTouchSlop();
    }

    // ───────────────────────────── 对外静态接口 ─────────────────────────

    /** 显示（或更新）悬浮球。必须已授予悬浮窗权限；service 未在运行时由调用方决定不调用。 */
    public static void show(Context context, final String style, final String phase, final boolean ready) {
        if (context == null) {
            return;
        }
        final Context app = context.getApplicationContext();
        final String normalized = "ghost".equals(style) ? "ghost" : "ball";
        runOnMain(new Runnable() {
            @Override
            public void run() {
                if (!canDrawOverlays(app)) {
                    if (instance != null) {
                        instance.detach();
                        instance = null;
                    }
                    visible = false;
                    return;
                }
                if (instance == null) {
                    instance = new FloatingBall(app);
                }
                instance.showOrUpdate(normalized, phase, ready);
            }
        });
    }

    /** 只更新状态颜色，不重置位置 / 半隐藏倒计时。 */
    public static void updateState(final String phase, final boolean ready) {
        runOnMain(new Runnable() {
            @Override
            public void run() {
                if (instance != null) {
                    instance.applyState(phase, ready);
                }
            }
        });
    }

    public static void hide() {
        runOnMain(new Runnable() {
            @Override
            public void run() {
                if (instance != null) {
                    instance.detach();
                    instance = null;
                }
                visible = false;
            }
        });
    }

    public static boolean isVisible() {
        return visible;
    }

    private static boolean canDrawOverlays(Context context) {
        try {
            return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(context);
        } catch (Exception e) {
            return false;
        }
    }

    private static void runOnMain(Runnable r) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            r.run();
        } else {
            MAIN.post(r);
        }
    }

    // ───────────────────────────── 显示 / 更新 ──────────────────────────

    private void showOrUpdate(String newStyle, String newPhase, boolean newReady) {
        this.phase = newPhase;
        this.ready = newReady;
        if (attached && !newStyle.equals(style)) {
            detach();
        }
        this.style = newStyle;
        if (!attached) {
            attach();
        } else if (view != null) {
            view.setState(phase, ready);
        }
    }

    private void applyState(String newPhase, boolean newReady) {
        this.phase = newPhase;
        this.ready = newReady;
        if (view != null) {
            view.setState(phase, ready);
        }
    }

    private void attach() {
        if (attached || wm == null) {
            return;
        }
        try {
            measureScreen();
            boolean ghost = "ghost".equals(style);
            sizePx = dp(ghost ? 16 : 56);
            view = new BallView(app, style);
            if (!ghost) {
                view.setOnTouchListener(touchListener);
            } else {
                // 「隐藏窗口」：贴近边缘的 8dp 小点，不接收触摸，只用于保活
                view.setAlpha(0.5f);
            }
            view.setState(phase, ready);

            lp = new WindowManager.LayoutParams();
            lp.width = sizePx;
            lp.height = sizePx;
            lp.type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;
            lp.format = PixelFormat.TRANSLUCENT;
            lp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                    | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN;
            if (ghost) {
                lp.flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
            }
            lp.gravity = Gravity.START | Gravity.TOP;

            edge = "left".equals(prefs.getString("floatingEdge", "right")) ? "left" : "right";
            float ratio = prefs.getFloat("floatingYRatio", 0.42f);
            if (ratio < 0f || ratio > 1f || Float.isNaN(ratio)) {
                ratio = 0.42f;
            }
            hidden = false;
            lp.x = fullX(edge);
            lp.y = yForRatio(ratio);

            wm.addView(view, lp);
            attached = true;
            visible = true;
            registerConfigReceiver();
            if (!ghost) {
                scheduleHide();
            }
        } catch (Exception e) {
            android.util.Log.e(TAG, "悬浮球显示失败", e);
            GatewayService.appendLog("[悬浮球] 显示失败：" + e);
            cleanup();
        }
    }

    private void detach() {
        handler.removeCallbacksAndMessages(null);
        cancelAnimator();
        unregisterConfigReceiver();
        try {
            if (view != null && attached && wm != null) {
                wm.removeView(view);
            }
        } catch (Exception ignored) {
            // 窗口可能已随系统清理，忽略
        }
        attached = false;
        visible = false;
        view = null;
        lp = null;
        dragging = false;
        hidden = false;
    }

    private void cleanup() {
        cancelAnimator();
        unregisterConfigReceiver();
        attached = false;
        visible = false;
        view = null;
        lp = null;
    }

    // ───────────────────────────── 位置与动画 ──────────────────────────

    private void measureScreen() {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                Rect bounds = wm.getCurrentWindowMetrics().getBounds();
                screenW = bounds.width();
                screenH = bounds.height();
            } else {
                DisplayMetrics dm = new DisplayMetrics();
                //noinspection deprecation
                wm.getDefaultDisplay().getRealMetrics(dm);
                screenW = dm.widthPixels;
                screenH = dm.heightPixels;
            }
        } catch (Exception e) {
            DisplayMetrics dm = app.getResources().getDisplayMetrics();
            screenW = dm.widthPixels;
            screenH = dm.heightPixels;
        }
        if (screenW <= 0 || screenH <= 0) {
            DisplayMetrics dm = app.getResources().getDisplayMetrics();
            screenW = dm.widthPixels;
            screenH = dm.heightPixels;
        }
    }

    private int statusBarHeight() {
        int id = app.getResources().getIdentifier("status_bar_height", "dimen", "android");
        return id > 0 ? app.getResources().getDimensionPixelSize(id) : dp(24);
    }

    private int navBarHeight() {
        int id = app.getResources().getIdentifier("navigation_bar_height", "dimen", "android");
        return id > 0 ? app.getResources().getDimensionPixelSize(id) : dp(24);
    }

    private int minY() {
        return statusBarHeight() + dp(4);
    }

    private int maxY() {
        int max = screenH - sizePx - Math.max(navBarHeight(), dp(12));
        return Math.max(minY(), max);
    }

    private int clampY(int y) {
        return Math.max(minY(), Math.min(maxY(), y));
    }

    private int yForRatio(float ratio) {
        return clampY(Math.round(minY() + (maxY() - minY()) * ratio));
    }

    private float currentRatio() {
        int span = maxY() - minY();
        if (span <= 0) {
            return 0.42f;
        }
        return Math.max(0f, Math.min(1f, (lp.y - minY()) / (float) span));
    }

    private String edgeForX(int x) {
        return (x + sizePx / 2f) <= screenW / 2f ? "left" : "right";
    }

    private int fullX(String e) {
        return "left".equals(e) ? 0 : Math.max(0, screenW - sizePx);
    }

    private int dockedX(String e) {
        return "left".equals(e) ? -sizePx / 2 : screenW - sizePx / 2;
    }

    private void updateLayout() {
        if (!attached || view == null || lp == null || wm == null) {
            return;
        }
        try {
            wm.updateViewLayout(view, lp);
        } catch (Exception ignored) {
            // 窗口被移除时可能抛异常，忽略
        }
    }

    private void savePosition(String e, float ratio) {
        try {
            prefs.edit()
                    .putString("floatingEdge", e)
                    .putFloat("floatingYRatio", Math.max(0f, Math.min(1f, ratio)))
                    .apply();
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void cancelHide() {
        handler.removeCallbacks(hideRunnable);
    }

    private void scheduleHide() {
        cancelHide();
        handler.postDelayed(hideRunnable, HIDE_DELAY_MS);
    }

    private void cancelAnimator() {
        if (xAnimator != null) {
            try {
                xAnimator.cancel();
            } catch (Exception ignored) {
                // ignore
            }
            xAnimator = null;
        }
    }

    private void animateX(int toX, long duration) {
        cancelAnimator();
        if (lp == null) {
            return;
        }
        int fromX = lp.x;
        if (fromX == toX) {
            updateLayout();
            return;
        }
        ValueAnimator anim = ValueAnimator.ofInt(fromX, toX);
        anim.setDuration(duration);
        anim.setInterpolator(new DecelerateInterpolator());
        anim.addUpdateListener(new ValueAnimator.AnimatorUpdateListener() {
            @Override
            public void onAnimationUpdate(ValueAnimator animation) {
                if (!attached || lp == null) {
                    return;
                }
                lp.x = (Integer) animation.getAnimatedValue();
                updateLayout();
            }
        });
        xAnimator = anim;
        anim.start();
    }

    /** 无操作 3 秒后贴边半隐藏。 */
    private void hideToEdge() {
        if (!attached || lp == null || dragging || "ghost".equals(style)) {
            return;
        }
        edge = edgeForX(lp.x);
        savePosition(edge, currentRatio());
        hidden = true;
        animateX(dockedX(edge), 180);
    }

    private void snapAfterDrag() {
        if (!attached || lp == null) {
            return;
        }
        edge = edgeForX(lp.x);
        savePosition(edge, currentRatio());
        hidden = false;
        animateX(fullX(edge), 180);
        scheduleHide();
    }

    private void openApp() {
        try {
            Intent open = new Intent(app, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            app.startActivity(open);
        } catch (Exception e) {
            android.util.Log.e(TAG, "打开 App 失败", e);
        }
    }

    // ───────────────────────────── 配置变化 / 权限 ─────────────────────

    private void registerConfigReceiver() {
        if (receiverRegistered) {
            return;
        }
        try {
            ContextCompat.registerReceiver(app, configReceiver,
                    new IntentFilter(Intent.ACTION_CONFIGURATION_CHANGED),
                    ContextCompat.RECEIVER_NOT_EXPORTED);
            receiverRegistered = true;
        } catch (Exception e) {
            android.util.Log.e(TAG, "注册旋转监听失败", e);
        }
    }

    private void unregisterConfigReceiver() {
        if (!receiverRegistered) {
            return;
        }
        try {
            app.unregisterReceiver(configReceiver);
        } catch (Exception ignored) {
            // ignore
        }
        receiverRegistered = false;
    }

    private void onConfigurationChanged() {
        if (!attached || view == null || lp == null) {
            return;
        }
        cancelAnimator();
        float ratio = currentRatio();
        measureScreen();
        boolean ghost = "ghost".equals(style);
        sizePx = dp(ghost ? 16 : 56);
        lp.width = sizePx;
        lp.height = sizePx;
        lp.y = yForRatio(ratio);
        lp.x = hidden ? dockedX(edge) : fullX(edge);
        // 屏幕旋转后窗口尺寸/位置一起刷新
        try {
            wm.updateViewLayout(view, lp);
        } catch (Exception ignored) {
            // ignore
        }
        // 重新进入半隐藏倒计时，避免停在屏幕中间
        if (!hidden && !ghost) {
            scheduleHide();
        }
    }

    private int dp(float value) {
        return Math.round(value * app.getResources().getDisplayMetrics().density);
    }

    // ───────────────────────────── 悬浮球视图 ──────────────────────────

    private final class BallView extends View {

        private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final String ballStyle;
        private int statusColor = COLOR_STARTING;
        private String description = "Agent2API";

        BallView(Context context, String ballStyle) {
            super(context);
            this.ballStyle = ballStyle;
            setBackgroundColor(0x00000000);
            setContentDescription(description);
            fill.setStyle(Paint.Style.FILL);
            stroke.setStyle(Paint.Style.STROKE);
            text.setColor(0xFFFFFFFF);
            text.setTextAlign(Paint.Align.CENTER);
            text.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
            text.setTextSize(sp(13));
        }

        void setState(String newPhase, boolean isReady) {
            String desc;
            if (isReady || "running".equals(newPhase)) {
                statusColor = COLOR_RUNNING;
                desc = "Agent2API 网关运行中";
            } else if ("failed".equals(newPhase)) {
                statusColor = COLOR_FAILED;
                desc = "Agent2API 网关启动失败";
            } else if ("stopped".equals(newPhase)) {
                statusColor = COLOR_STOPPED;
                desc = "Agent2API 网关已停止";
            } else {
                statusColor = COLOR_STARTING;
                desc = "Agent2API 网关启动中";
            }
            if (!desc.equals(description)) {
                description = desc;
                setContentDescription(desc);
            }
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float cx = getWidth() / 2f;
            float cy = getHeight() / 2f;
            float min = Math.min(getWidth(), getHeight());
            if (min <= 0) {
                return;
            }
            if ("ghost".equals(ballStyle)) {
                // 隐藏窗口：8dp 状态色小点（整体 alpha 0.5）
                fill.setColor(statusColor);
                canvas.drawCircle(cx, cy, dp(4), fill);
                return;
            }
            // 状态悬浮球：深色圆底 + A2 标记 + 右下角状态点
            float radius = min * 0.455f;
            fill.setColor(0xF21C1C1E);
            canvas.drawCircle(cx, cy, radius, fill);
            stroke.setStrokeWidth(dp(1.2f));
            stroke.setColor(0x40FFFFFF);
            canvas.drawCircle(cx, cy, radius - dp(0.6f), stroke);

            Paint.FontMetrics fm = text.getFontMetrics();
            canvas.drawText("A2", cx, cy - (fm.ascent + fm.descent) / 2f, text);

            float dotRadius = min * 0.13f;
            float dotX = cx + radius * 0.68f;
            float dotY = cy + radius * 0.68f;
            fill.setColor(0xF21C1C1E);
            canvas.drawCircle(dotX, dotY, dotRadius + dp(1.8f), fill);
            fill.setColor(statusColor);
            canvas.drawCircle(dotX, dotY, dotRadius, fill);
        }

        private float sp(float value) {
            return value * app.getResources().getDisplayMetrics().scaledDensity;
        }
    }
}
