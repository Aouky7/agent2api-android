# Android 本地网关版（`Android-LocalGateway`）

把 Agent2API 的 Rust 网关服务端 **直接打进安卓 APK**：App 打开即在本机启动网关
（默认 `127.0.0.1:3066`），完整管理面板（`assets/ui`）与手机端界面（`assets/public`）
都在包里，不依赖电脑或外部服务器。

这是对上游 [aimod-cc/Agent2API](https://github.com/aimod-cc/Agent2API) 3.7.5 的
**修改版（fork）**，沿用上游的 AGPL-3.0 协议。上游改动全部保留，本目录（及下面列出的
改动文件）是在它之上的安卓本地化改造。

---

## 与官方 App 的区别

| 项 | 官方 App（`com.agent2api.mobile`） | 本版（`com.agent2api.local`） |
| --- | --- | --- |
| 定位 | 远程管理客户端 | 本机网关 + 管理客户端 |
| 内置服务端 | 无 | `lib/arm64-v8a/libagent2api-server.so`（Android 交叉编译） |
| 内置 Bun 运行时 | 无 | `lib/arm64-v8a/libbun.so`（官方 Bun 1.4.2 Android aarch64，Android 9+） |
| 数据目录 | 只存服务器地址 | `files/agent2api/`（SQLite、密钥、插件、日志） |
| 默认端口 | — | 3066（避开桌面版常用的 3065） |
| 应用名 | Agent2API | Agent2API 本地网关 |
| 包名 | `com.agent2api.mobile` | `com.agent2api.local`（与官方 App 可并存） |

## 运行时结构

```
MainActivity（官方 dex）
  └─ Capacitor Bridge 自动加载 assets/capacitor.plugins.json 里的 LocalGatewayPlugin
       └─ load() → 申请通知权限 + GatewayService.start()（前台服务）
            ├─ 解压 assets/ui → {filesDir}/ui（版本变化时重解压）
            ├─ 拉起 nativeLibraryDir/libagent2api-server.so
            │    AGENT2API_PROXY_HOME = {filesDir}/agent2api
            │    AGENT2API_UI_DIR     = {filesDir}/ui
            │    AGENT2API_HOST       = 127.0.0.1 或 0.0.0.0（局域网开关）
            │    AGENT2API_PROXY_PORT = 3066（默认，可在设置里改）
            │    TMPDIR               = {cacheDir}（Bun 临时文件目录）
            │    AGENT2API_ANDROID_SDK = Build.VERSION.SDK_INT（Bun 要求 Android 9+）
            │    AGENT2API_SELF_UPDATE=0  AGENT2API_CAPTCHA_ENABLED=0
            ├─ 脚本插件按需拉起 nativeLibraryDir/libbun.so（官方 Bun 1.4.2）
            └─ 健康探测 /health、异常退出自动重启（最多 5 次）
```

- **二进制为什么在 `jniLibs`**：Android 10+（API 29）禁止执行应用私有可写目录里的
  文件（W^X）。以 `lib*.so` 形式放进 APK，安装时由系统解压到 `nativeLibraryDir`
  （0755，可执行）才能被 `ProcessBuilder` 拉起。因此 `extractNativeLibs=true`。
  APK 内置的官方 Bun 运行时同样以 `libbun.so` 放在该目录，网关从
  `current_exe().parent()` 找到它；Android 7/8 因 Bun 要求 SDK 28+ 会给出明确提示。
- **面板**：设置页「本机网关」可看状态、启停、局域网开关、自动启动、端口、日志。
  完整管理面板由内置网关在 `http://127.0.0.1:3066/` 提供（手机浏览器可直接访问）。
- **数据目录**：`{filesDir}/agent2api`，卸载才清空。

## 改动的文件

新增：

- `desktop-tauri/mobile/android/app/src/main/java/com/agent2api/mobile/GatewayService.java`
- `desktop-tauri/mobile/android/app/src/main/java/com/agent2api/mobile/LocalGatewayPlugin.java`
- `desktop-tauri/mobile/android/app/src/main/java/com/agent2api/mobile/LocalApkUpdaterPlugin.java`
  （自有更新通道的下载/安装插件，允许 GitHub Release 资产）
- `desktop-tauri/mobile/android/app/src/main/java/com/agent2api/mobile/LocalReleaseConnection.java`
- `desktop-tauri/mobile/android/app/src/main/java/com/agent2api/mobile/BootReceiver.java`
- `desktop-tauri/mobile/android/app/src/main/java/com/agent2api/mobile/FloatingBall.java`
  （状态悬浮球 / 隐藏窗口，跟随 GatewayService 生命周期）
- `desktop-tauri/mobile/android/app/src/main/java/com/agent2api/mobile/KeepAlivePlugin.java`
  （后台运行页的权限 / 状态桥）
- `desktop-tauri/mobile/android/app/src/main/java/com/agent2api/mobile/KeepAliveReceiver.java`
  （保活看门狗：15 分钟自检 + 划掉任务后复活）
- `desktop-tauri/mobile/src/core/local-gateway.ts`
- `desktop-tauri/mobile/src/core/keepalive.ts`
- `desktop-tauri/mobile/src/views/LocalGatewaySection.tsx`
- `desktop-tauri/mobile/src/views/BackgroundRunSheet.tsx`（「后台运行」页）
- `desktop-tauri/mobile/src/views/AllFeaturesSheet.tsx`（更多功能网格）
- `desktop-tauri/mobile/src/views/AppearanceSheet.tsx`（主题 / 语言 / 数据单位）
- `desktop-tauri/mobile/src/views/AppUpdateSheet.tsx`（应用更新详情）
- `desktop-tauri/mobile/src/views/GatewaySheet.tsx`（本机网关详情与服务器入口）
- `desktop-tauri/mobile/src/views/LocalGatewayRows.tsx`（设置页本机网关 / 后台运行摘要行）
- `desktop-tauri/mobile/src/ui/UpdateBanner.tsx`
- `android-local/`（本目录：离线打包工具）

修改：

- `desktop-tauri/mobile/android/app/build.gradle`（`useLegacyPackaging`）
- `desktop-tauri/mobile/android/app/src/main/AndroidManifest.xml`（service / receiver / 权限）
- `desktop-tauri/mobile/android/app/src/main/java/.../MainActivity.java`（Gradle 路线注册插件）
- `desktop-tauri/mobile/src/core/servers.ts`（内置「本机网关」服务器）
- `desktop-tauri/mobile/src/core/updater.ts`（自有更新通道：读本仓库 Release，
  按 versionCode 判断新旧；下载走 `LocalApkUpdater`）
- `desktop-tauri/mobile/src/views/SettingsView.tsx`（挂载「本机网关」区块）
- `desktop-tauri/mobile/src/core/store.ts`、`desktop-tauri/mobile/src/App.tsx`
  （后台运行 / 本机网关 / 外观 / 更多功能 / 应用更新几个 sheet 的注册）
- `desktop-tauri/mobile/src/ui/flclash.css`、`desktop-tauri/mobile/src/ui/flclash-controls.css`
  （Quiet Precision 设计令牌与全局组件样式）
- `desktop-tauri/mobile/src/views/SettingsView.tsx`（设置页信息架构重组）
- `android-local/build-apk.sh`、`android-local/tools/build_apk.py`、
  `android-local/tools/patch_manifest.py`（新类 / 新插件 / 新权限 / 新接收器）
- `.github/workflows/android-apk.yml`（下载并校验官方 Bun 运行时、校验 APK 内 `libbun.so`）
- `desktop-tauri/mobile/android/.../GatewayService.java`（为网关设置 `TMPDIR` 与
  `AGENT2API_ANDROID_SDK`）
- `desktop-tauri/src-tauri/server/src/server/core/plugin_host/script/bun.rs`
  （Android 优先使用随包的 `libbun.so`，不再尝试下载）
- `desktop-tauri/src-tauri/server/src/server/core/...`（9 处 `use super::super` 改为
  `crate::...` 绝对路径）——修 Android 目标交叉编译时的模块解析错误

## 插件在 Android 上的可用性（实测）

| 类型 | 结论 |
| --- | --- |
| 提供商插件（WASM） | ✅ 可用（wasmtime 跑在 Rust 进程内） |
| 定时任务插件（QuickJS 脚本） | ✅ 可用（rquickjs 进程内） |
| 本地用量采集（WASM） | ⚠️ 引擎可用，但 Android 沙箱读不到其它 App 数据 |
| 脚本插件（Bun 宿主 JS） | ✅ Android 9+ 可用（APK 内置官方 Bun 1.4.2，经 `libbun.so` 从 nativeLibraryDir 执行）；Android 7/8 仍不可用 |

---

## App 自更新通道（本仓库 GitHub Releases）

本地网关版**不走上游更新通道**（官方 APK 与本包签名不同，装了也会被系统拒绝），
改成读本仓库的最新 Release：

1. 发布 tag 形如 `v3.7.5-android.2`；`build-apk.sh` 带 `RELEASE_TAG` 时会写进 APK：
   `versionName = 3.7.5-android.2`，`versionCode = (3*10000 + 7*100 + 5)*10 + 2 = 307052`
   （乘 10 给每个上游版本留 10 个构建位，避免 `3.7.5-android.2` 与 `3.7.6-android.1`
   撞成同一个 versionCode）。
2. App 启动时、回到前台时以及每 15 分钟，读
   `https://api.github.com/repos/Aouky7/agent2api-android/releases/latest`；
   把 release tag 按同样算法换算成 versionCode，与当前安装包的 versionCode
   （`App.getInfo().build`）比较 → `hasUpdate`。结果缓存 30 分钟；请求带 10 秒超时。
   读取缓存时会按**当前安装包**的 versionCode 重算一次 `hasUpdate`（v3.7.5-android.8 起）：
   应用内更新后 localStorage 里的旧缓存仍写着「有新版本」，不重算就会继续弹更新提示，
   直到手动点「重新检查」或缓存过期。
3. 有新版本：顶部显示「发现新版本 vX → 去更新」横幅、设置页「应用更新」出现
   「立即更新」，并发一条系统通知（同一版本只通知一次）。
4. 「立即更新」→ `LocalApkUpdater` 插件从 Release 资产下载
   `Agent2API-LocalGateway-*-arm64.apk`（sha256 用资产自带的 digest 校验），
   再交给系统安装器覆盖安装（同包名同签名，数据不变）。

### 下载通道与镜像（v3.7.5-android.6 起）

「设置 → 应用 → 应用更新 → 下载设置 → 下载通道」可选三种，仅影响**安装包下载**：

| 通道 | 行为 |
| --- | --- |
| 直连 GitHub（默认） | 手机直接访问 GitHub Release 资产；不经过第三方 |
| 公共镜像 | 依次尝试 `https://gh-proxy.com/`、`https://gh-proxy.org/`，失败回退直连 |
| 自定义镜像 | 仅接受 HTTPS 前缀，按「前缀 + 原始 GitHub 链接」拼接，如 `https://mirror.example/https://github.com/...` |

- **镜像怎么工作**：JS 侧（`src/core/updater.ts` 的 `localDownloadAttempts`）把原始
  Release 资产地址拼在镜像前缀后面，得到候选下载地址；`LocalApkUpdaterPlugin` 校验
  `url` 必须等于 `源地址` 或 `<https 前缀><源地址>`，`LocalReleaseConnection` 在镜像
  模式下允许任意 HTTPS 重定向与 `Range` 请求。
- **安全边界**：检查版本仍直连 `api.github.com`（镜像只加速下载）；下载完成后对完整
  文件做 SHA-256 校验，与 Release digest 比较，镜像无法替换安装包。
- **断点续传**：未完成文件按 sha256 前缀命名 `.part`；重试时带 `Range: bytes=N-` 继续，
  服务器不支持 Range（返回 200）则自动从 0 重下；中断会保留 `.part`，校验失败会删除。
- **失败回退**：任一线路失败会自动尝试下一条（`直连 / 公共镜像 → … → 直连`）；
  进度显示百分比、速度、剩余时间与当前线路、续传位置；用户手动取消不会继续换线路。
- 公共镜像由第三方维护、可用性变化很快，所以默认直连；列表写在
  `updater.ts` 的 `PUBLIC_UPDATE_MIRRORS`，可随版本更新。
- 公开镜像的可用性参考（2026-12）：
  <https://zachthinking.github.io/posts/github-proxy-mirror/>。

发布新版本（维护者步骤 — 推荐 GitHub Actions）：

1. 确认目标版本号与更新日志（需用户确认）后，把 Release 说明写入 `docs/releases/<tag>.md`（例如 `docs/releases/v3.7.6-android.20.md`），提交并推送 `main`。
2. 打 tag 并推送：

   ```bash
   git tag -a v3.7.6-android.20 -m "v3.7.6-android.20"
   git push origin main v3.7.6-android.20
   ```

3. 推送 tag 会自动触发 `.github/workflows/android-apk.yml`（**Android APK (Local Gateway)**）：
   - 交叉编译 arm64 网关、`npm ci` + 构建 mobile 前端、`fetch-deps.sh` 拉官方底包与 jar；
   - 下载官方 Bun 1.4.2 Android aarch64 包（校验 SHA-256）并作为 `libbun.so` 打进 APK；
   - 用仓库 Secrets 里的签名密钥签出 APK 与 `.sha256`；
   - 校验 `versionCode` / `versionName` / 关键插件 / 无 WebPanel 残留；
   - 上传 Actions artifact，并自动创建/更新 GitHub Release（上传 APK 与 sha256）。
   - 也可在 Actions 页面手动 `workflow_dispatch`：填写 `ref`、`release_tag`，勾选 `publish_release` 后发布；不勾选只出 artifact、不动 Release。
4. 需要的 4 个仓库 Secrets（与上游命名一致）：`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。签名必须继续使用同一把 keystore，否则已装用户无法覆盖升级。

本地离线打包（备用，需本机 JDK 21 / Android SDK / NDK / Rust 交叉工具链；日常不再需要）：

```bash
cd android-local
RELEASE_TAG=v3.8.0-android.9 ./build-apk.sh
# 产物：android-local/build/Agent2API-LocalGateway-3.7.9-android.26-arm64.apk (+ .sha256)
```

本地离线打包默认**不含 Bun 运行时**；需要脚本插件时先下载官方
`bun-linux-aarch64-android.zip` 并解压，再以 `BUN_BIN=/路径/bun` 环境变量运行
`build-apk.sh`，脚本会把它复制为 `jniLibs/arm64-v8a/libbun.so` 一并打进 APK。

App 巡检到该 Release（tag 换算的 versionCode 大于当前安装包）后就会提示更新。
注意：第一次装「带自更新通道」的版本仍需手动安装一次；之后才走自动提示。

---

## 界面与设置页（Quiet Precision）

整体视觉方向是「Quiet Precision」：以小步快跑的方式把 **Linear 的骨架、Raycast 的高光点、
Things 3 的温度** 各取一部分，而不是照搬 iOS 的玻璃拟态（在 Android WebView 里既难做好，
也容易显得像山寨）。

- **Linear → 骨架**：中性近黑分层、1px 发丝描边、单一品牌蓝、紧凑字阶、等宽数字、
  克制的动效；深色卡片顶部加一条极细的内高光。
- **Raycast → 高光点**：只放三处——顶部极淡的蓝色氛围光、按功能着色的图标底座
  （蓝/绿/琥珀/紫/玫红低饱和色调）、带毛玻璃的底部导航。没有照搬命令面板。
- **Things 3 → 温度**：浅色模式用暖纸色而不是冷灰，页面标题放大到 28px，
  列表按压有轻微回弹，toast 带成功/警示图标。没有引入自定义插画与字体。
- **表面**：深色页底 `#0b0c0f` / 卡片 `#15171b` / 嵌套块 `#1d2026` / 内嵌 `#282c34`；
  浅色页底 `#f6f4f0` / 卡片 `#fffdfa`（暖纸色）。层级靠明度和 1px 发丝描边拉开，不再靠大阴影。
- **强调色**：只保留一个品牌蓝（浅色 `#2563eb` / 深色 `#6aa6ff`），用于选中态、
  主按钮、开关和少数语义点；成功 / 警告 / 危险色只做状态提示。
- **几何**：卡片 16px、弹层 24px、图标底座 10px、底部导航全圆角；
  标题 28px / 700 负字距，区块标题 12px / 600，行标题 14.5px / 600，说明 12.5px / 400。
- **图标色调**：`--fc-tone-blue/green/amber/violet/rose-*`，`ListItem` 通过 `iconTone`
  使用；默认仍是中性色，避免整页彩虹。
- **密度**：列表行 54px 高、说明最多两行；按钮、开关、芯片统一缩小一档。
- **动效**：保留 140–280ms 的 ease-out / 轻弹簧，只用于底部导航指示条、开关、
  分段控件和 Sheet 入场，不加装饰性动画。
- **令牌位置**：`desktop-tauri/mobile/src/ui/flclash.css` 的 `:root` 与
  `[data-theme="dark"]`（含 `--fc-glow`、`--fc-tone-*`）；通用组件样式在
  `flclash-controls.css`。支持 `prefers-reduced-motion`，焦点态有可见描边。

「设置」标签页本身就是一个整页的原生设置中心（与 Web 设置页同款交互，不嵌网页）：
顶部「搜索设置…」搜索框，下面一行行纯图标 + 名称分类行；点分类整页进入分类页（顶栏带返回），
分类内再点子项整页进入子页。原来的「网关 / 功能导航 / 外观与偏好 / 运行与计费 / 通知与安全 /
日志与数据 / 应用」分组已全部并入对应分类（同一功能只保留一处入口，转发面板里与安全重复的
隐私 / 关键词 / CORS / 额度开关已移除）。

| 分类 | 内容 |
| --- | --- |
| 账户 | 修改管理员用户名、修改管理员密码、第三方登录 OAuth、新账号默认禁用、登录保护与 IP 黑名单、退出当前网关登录 |
| 通知 | 系统通知（Webhook / Telegram / Bark） |
| 通用 | 授权链接不自动打开浏览器、模型计价与汇率、余额查询调度 |
| 显示 | 界面主题、界面语言、数据单位（就地切换，直接生效） |
| 网关 | 本机网关 / 后台运行 / 网关服务器、转发与超时、系统提示词规则、排队等待、流式心跳保活、会话图片压缩、网页工具调用、客户端识别规则 |
| 代理 | 代理池节点增删改 / 启停 / 连通性测试、代理测试网址 |
| 安全 | 隐私脱敏、随机隐藏占位符、关键词替换、CORS、额度只读接口 |
| 数据 | 整库备份与恢复、云同步、数据保留与日志记录、请求日志、运行日志、数据库空间压缩整理 |
| 功能导航 | 总览 / 对话 / 模型 / 路由 / Key / 账号 / 签到 / 定时任务 / 插件 直达与自定义底部导航栏 |
| 版本信息 | 版本与运行环境信息、一键复制诊断信息 |
| 关于与更新 | 应用更新与下载通道 |

- 目录与搜索索引：`src/views/settings-center/catalog.ts`。
- 整页渲染：`src/views/SettingsView.tsx` 管理「目录 → 分类 → 子页」三级整页与 Android 硬件返回键层级
  （`useBackLayer`）；`src/views/settings-center/SettingsCategoryViews.tsx` 渲染分类概览与子页内容。

### Web 设置功能的原生移植（设置中心分类内页）

不内嵌网页、不用 WebView 桥接，而是用 App 现有的 `ListItem` / `BottomSheet` /
`CommonSwitch` / `SegmentedControl` / `fc-input` 等原生组件直接调网关 REST 接口：

- `src/core/api-web-settings.ts`：字段定义、端点（`/api/queue`、`/api/stream-keepalive`、
  `/api/image-compress`、`/api/web-tool-emulation`、`/api/retention`、`/api/panel/ip-blacklist*`、
  `/api/panel/change-username`、`/api/prompt/rules`、`/api/client-identification`）与本地校验。
- `src/views/web-settings/TuningSheets.tsx`：排队等待、流式心跳保活、会话图片压缩、
  网页工具调用、数据保留（保留上限调小时二次确认后才下发清理，防误删历史）。
- `src/views/web-settings/AccessSecuritySheets.tsx`：登录保护与 IP 黑名单（禁止手动封禁
  当前来源 IP 防自锁）、修改管理员用户名（复用 `POST /api/panel/change-username`）。
- `src/views/web-settings/RuleSheets.tsx`：系统提示词规则（保存前剥离 `effectiveText` 等只读
  视图字段，按 `{ config, revision }` 提交乐观锁版本号）、客户端识别规则（规则优先级排序、
  自定义客户端 `custom:<hex>` id、保存前本地校验，同样带 `revision`）。
- 没有移植的 Web 项：App 已原生覆盖的（转发超时、脱敏/隐私开关、Developer 降级、CORS、额度接口、
  调试模式、余额调度、计价、通知、改密码、OAuth）、仅桌面壳适用的（启动与托盘、侧边栏菜单、缩放、
  服务器连接管理）、高风险项（关闭面板登录鉴权、重置/导入整库数据库）。

## 总览页：移动端报表（v3.7.5-android.7 起）

App 的「总览」从简版仪表盘升级为**移动端的 Web「统计报表」页**：网关状态卡保持不变
（连接状态、接口地址、一键签到、异常重试），其余数据板块按 Web 报表的图表化口径呈现。

页面顺序（自上而下）：

1. **网关状态卡**（App 独有）——保留原行为；原「可用账号」读数并入副标题。
2. **时间范围**——今天 / 昨天 / 7 天 / 30 天 / 本月 / 全部 / 自定义区间；
   有「本机直连」数据时显示来源切换（全部来源 / 网关 / 本机直连）。
3. **统计概览**——总 Token、预估费用（$ / ¥ 切换）、总请求数、成功请求数、缓存读取，
   以及活跃天数、当前连续天数、Top 模型（与 Web 首屏同一组读数）。
4. **用量分布**——模型 / 提供商两张环形图 + 完整列表；低于 1% 的小项只在饼图上合并为
   「其他（N 项）」，列表保留每一项。点按扇区或列表行查看单项读数。
5. **用量趋势**——按日堆叠柱 / 折线；维度（模型 / 客户端 / API Key）、指标（Token / 请求数）、
   统计项筛选；点按图表某一天查看当日请求数、成功率、费用与分项占比。
6. **用量热力图**——近一年按天（可横向滑动）/ 按周（每年 52 周）/ 按月（每年 12 个月），
   指标可切 Token / 请求 / 费用；点按格子查看读数。
7. **缓存命中率**——近 10 分钟 / 1 小时 / 24 小时 / 7 天四个窗口（命中率 = 缓存读取 ÷ 输入 Token，
   不夹到 100%）。
8. **近 24 小时缓存趋势**——命中率（左轴）、总 Token、输出速度（右轴）；三条线可逐条显示 / 隐藏，
   点按查看整点读数。
9. **调用来源透视**——客户端 / 客户端 IP / API Key，按 Token 或请求数排序；
   点按某项打开底部 Sheet 查看明细（客户端 → 模型分布 + 关联 API Key；API Key → 客户端分布 +
   模型分布）。

数据来自与 Web 报表相同的接口（`GET /api/stats/summary`，明细走 `view=sourceDetail`），
不新增服务端口径。移动端 `core/api.ts` 的 `StatsSummary` 已补齐 Web 的全部字段，
老版本网关缺字段时对应板块显示空态而不是整页失败。

实现要点（无第三方图表库，全部手写 SVG，避免 APK 体积与 WebView 兼容风险）：

- `mobile/src/core/stats.ts`——与 Web 报表同口径的读数与数据层：环形图分组合并、
  按日趋势（维度 / 指标 / 筛选、明细与合计不一致时的兜底）、24 小时缓存趋势、热力图分桶、
  坐标轴刻度。
- `mobile/src/ui/StatsCharts.tsx`——堆叠柱 / 折线趋势图、三轴缓存趋势图（宽度跟随容器）。
- `mobile/src/views/dashboard/*`——统计概览、用量分布、用量趋势、热力图、缓存命中率、
  24 小时缓存趋势、调用来源透视七张卡。
- `mobile/src/ui/flclash-stats.css`——图表与报表卡片的 Quiet Precision 样式（浅色 / 深色两套）。

---

## 插件页：安装 / 启停 / 更新（v3.7.5-android.9 起）

App 新增「插件」页（默认收在 设置 → 更多功能，可自定义到底部导航），把 Web 的插件管理
搬到手机上。网关侧不新增接口，全部复用 `/api/plugins*`、`/api/task-plugins*`、
`/api/local-collectors*`，因此桌面端与 App 看到的是同一份插件状态。

顶部状态条：插件宿主是否运行、已安装数量、可更新数量、目标平台
（`aarch64-linux-android`）。分段（可横向滑动）：

| 分段 | 内容 |
| --- | --- |
| 已安装 | 提供商插件 + 定时任务插件 + 用量采集插件，卡片带启用开关 |
| 可更新 | 三类插件的可更新项，逐项更新 / 全部更新 / 检查更新 |
| 提供商 | 只列提供商插件（WASM） |
| 定时任务 | 已装定时任务插件 + 商店里的定时任务插件 |
| 用量采集 | 已装采集插件 + 商店项；Android 沙箱读不到其它 App 数据，页内有提示 |
| 商店 | 官方目录 + 社区（Agent2API 社区）+ 自定义源，按来源筛选 |

详情 Sheet（点卡片）：描述、版本、来源、签名、安装时间、主页、**提供商逐个启停**、
已声明的联网域名与沙箱能力、**账号来源访问授权**（`/api/plugins/permissions?pack=`，
授权/撤销走 PATCH，带 caller/declaration 摘要；插件更新或声明变化后授权自动失效），
以及 更新 / 重载 / 卸载（卸载走二次确认）。

**商店卡片同样能点开**（点卡片空白处，点「安装」按钮只安装不弹详情）：描述、版本、来源、
分类、需签名 / 预发布标记、主页 / 仓库 / 发布页、下载量与星标、提供方、联网域名与沙箱能力、
更新说明；底部是安装按钮，已安装时换成「查看已安装详情」跳到对应的已安装插件详情。
商店里的定时任务插件与用量采集插件卡片也是同一套详情 Sheet。

安装（右上角 `+`）两种方式：

1. **本地文件**——`.zip` 先 `POST /api/plugins/install?preview=true` 解析预览（名称、版本、
   签名、域名、能力），确认后带 `expected_id/version/sha256` 上传安装；`.js/.mjs/.txt`
   走 `/api/task-plugins/parse` 解析预览，确认后 `/api/task-plugins/import` 导入。
2. **在线地址**——GitHub 仓库地址走 `/api/plugins/third-party/prepare` + `confirm`
   （社区 / 自定义源同一条链路）；`.json` 地址当作插件源目录，走 `POST /api/plugins/sources`
   添加为自定义源。

安装 / 更新后的长任务用 `GET /api/plugins/progress` 轮询（与 Web 同一个操作记录，
15 分钟上限），进度条显示下载百分比，失败或宿主报错以 toast 呈现。

插件更新设置（页脚按钮）：自动检查、检查间隔（15 分钟 ~ 24 小时）、自动更新、
正式版 / beta 通道；改动即 `PATCH /api/plugins/settings` 保存。

**Bun 脚本插件需用完整 Web 管理面板**：APK 已内置 Bun 运行时（Android 9+），但 App
原生插件页仍只展示提供商 / 定时任务 / 用量采集三类；Magpie 等 Bun 脚本插件在手机浏览器
打开 `http://127.0.0.1:3066/?view=desktop` 的完整桌面版管理面板中安装与管理。

实现文件：`mobile/src/core/api-plugins.ts`（类型与全部接口）、
`mobile/src/views/PluginsView.tsx`（页面与分段）、
`mobile/src/views/plugins/PluginSheets.tsx`（详情 / 安装 / 设置 / 确认 Sheet）、
`mobile/src/ui/flclash-plugins.css`（样式，浅色 / 深色两套）。

---

## 后台运行与保活

设置页「本机网关 → 后台运行」提供一页式保活设置（界面参考 GGGateway 的后台运行页）：

- **电池优化**：显示是否已忽略电池优化；点「设置电池优化」跳系统确认框
  （`ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`，失败回退到系统列表页）。
  进入白名单后锁屏时网络与 CPU 不受 Doze 限制，同时也是 Android 12+
  从后台启动前台服务的豁免条件之一。
- **悬浮窗保活**：开关 + 样式（「状态悬浮球」/「隐藏窗口」），需要
  `SYSTEM_ALERT_WINDOW`（「显示在其他应用上层」）。未授权时打开开关会直接跳授权页，
  授权后回到 App 自动生效（`AppOpsManager` 监听权限变化，服务在跑就立即显示）。
  - 状态悬浮球：深色圆球 + `A2` 标记 + 右下角状态点（绿=运行中 / 橙=启动中 / 红=失败）。
    可拖动、松手吸附左右边缘并记住位置；无操作 3 秒后自动贴边半隐藏；单击打开 App。
  - 隐藏窗口：贴边的 8dp 半透明小点（`FLAG_NOT_TOUCHABLE`），几乎不可见，仅用于保活。
  - 悬浮球不单独起 Service，跟随 `GatewayService` 生命周期：服务运行时显示、停止时移除。
- **保活状态**：前台服务 / 唤醒锁 / 通知权限一目了然；底部有「打开应用详情」按钮，
  方便去各厂商 ROM 里开自启动、关闭省电限制。
- **保活链路**（多层兜底）：
  1. `specialUse` 前台服务 + 常驻通知（已有）+ `START_STICKY`；
  2. 服务运行期间持有 `PARTIAL_WAKE_LOCK`（已有）；
  3. 电池优化白名单 / 可见悬浮窗——两者也是 Android 12+ 从后台拉起前台服务的豁免条件；
  4. `KeepAliveReceiver` 看门狗：每 15 分钟 `setAndAllowWhileIdle` 自检，
     服务被清掉就重新拉起；`onTaskRemoved`（从最近任务划掉 App）后 3 秒再补一次；
     用户手动「停止」后不复活（`manualStop` 偏好），下次手动启动或开机恢复；
  5. `BootReceiver`：开机 / 覆盖安装（`MY_PACKAGE_REPLACED`）后按「自动启动」拉起。
- 看门狗从后台拉起服务受 Android 12+ 限制：未关电池优化且没有可见悬浮窗时
  会抛 `ForegroundServiceStartNotAllowedException`，代码已捕获并写入日志，不会崩溃。
- 适用限制：OEM 的省电策略仍可能强杀；多任务锁定 / 自启动仍需在系统设置里手动开启
  （页面底部有入口与提示）。悬浮球权限被收回时会自动隐藏，重新授权后恢复。

## 重新打包

### 环境

- Node.js 20+（构建手机端界面）
- Rust + `rustup target add aarch64-linux-android`
- Android NDK r27c、Android SDK（platform 36 的 `android.jar`、build-tools 36 的 `d8`）
- JDK 21、`zipalign`、`apksigner`（Debian 系可 `apt install openjdk-21-jdk-headless apksigner zipalign`）
- Python 3（只用标准库）

### 步骤

```bash
cd desktop-tauri/mobile && npm install && cd ../..

cd android-local
./fetch-deps.sh        # javac 依赖 jar + 官方底包 → build/jars、base/
./build-server.sh      # 交叉编译 → ../target/aarch64-linux-android/release/agent2api-server
./build-apk.sh         # 重建网页/同步/汇编/对齐/签名 → build/Agent2API-LocalGateway-<版本>-arm64.apk
```

- `build-apk.sh` 需要签名密钥。默认读
  `desktop-tauri/mobile/android/keystore.properties`（格式见同目录的
  `.example`），或用环境变量 `KEYSTORE` / `KS_PASS` / `KEY_ALIAS` / `KEY_PASS`。
- 在没有 Gradle / aapt2 的宿主（比如 aarch64）上，`build-apk.sh` 会直接修改官方
  APK 的二进制清单并追加 `classes2.dex` 再签名；工具在 `tools/`：
  `axml.py`（AXML 读写）、`patch_manifest.py`（插条目）、`build_apk.py`（组包）。
- 也可走官方 Gradle 路线：`npm run build:apk`（`MainActivity` 里已注册
  `LocalGatewayPlugin`），但需要先把二进制放到 `jniLibs/arm64-v8a/` 并拷好
  `assets/ui`。

## 首次使用

1. 安装 APK → 打开 App → 授权通知 → 网关自动启动（通知栏显示运行中）。
2. 手机浏览器打开 `http://127.0.0.1:3066/`，注册管理员（或使用 API Key）。
3. 手机端界面底部导航进入「设置 → 本机网关」可看状态、改端口、开局域网访问；
   「本机网关 → 后台运行」里可按需设置电池优化、悬浮窗保活与自启动。

## 注意

- 只有 `arm64-v8a`（64 位 ARM）。
- 自签名，与官方 APK 签名不同、包名不同，不能互相覆盖安装。
- App 退出/被系统回收后前台服务可能被厂商省电策略杀掉；需要常驻的话在「设置 →
  本机网关 → 后台运行」里关闭电池优化、开启悬浮窗保活，并在系统里允许后台高耗电 / 自启动。
- 悬浮窗保活使用 `SYSTEM_ALERT_WINDOW`，电池优化使用
  `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`；侧载安装无碍，如需上架 Google Play 需另行评估政策。
- 本版不走上游的「检查更新」通道（官方包与本包签名不同，无法覆盖安装）。

## 模型管理：对齐 Web 端（v3.7.5-android.11 起）

App「模型」页从简单列表整体重做，与 Web「模型管理」功能与口径对齐：

- **提供商目录**：顶部提供商选择抽屉按「内置提供商 / 自定义提供商」分组、可搜索、显示各家模型数与 `待获取` 标记，支持 `全部`（内置聚合）与 `自定义 · 全部`；底部可 `＋ 新建自定义提供商`（复用预设模板 / 自建端点表单），新建成功后自动切到该家并打开拉取弹窗；自定义家支持删除（二次确认，提示级联账号与 Key 白名单变化）。
- **头部统计与筛选**：显示 `N 个模型 · 已启用 X · 有映射 Y`；状态分段 `全部 / 已启用 / 已禁用 / 有映射`；`筛选与排序` 支持官方可见性、模型来源、倍率/单价排序、每页条数（20/50/100/200/全部）与筛选 chip 清除，本地持久化；多提供商视图按提供商分组展示，附分页栏与底部 `未挂载的模型映射` 清理区。
- **模型卡片**：覆盖 Web 表格核心信息——成本/积分倍率、规格 Token 与工具/图/视频/思考能力点（含手动覆盖标记）、行为指纹徽章、对外映射 chips（单条开关、思考等级、删除、`+ 映射`）以及 `测试 / 详情`。行启用状态与 Web 一致按「任一绑定开启即启用」判定。
- **模型详情三页签**（与 Web 抽屉一致）：
  - `映射与等级`：默认绑定与别名各自开关/思考等级（支持模型自身候选档位与自定义档位），新增对外别名、删除非默认别名；
  - `能力与规格`：自定义家请求协议与图片编辑格式即时保存、上下文/最大输出 Token、4 项布尔能力三态、`/v1/models` 思考档位声明覆盖与恢复继承，内置家走 `/api/models/capabilities`、自定义家走整表保存；
  - `计价与信息`：生效范围（单模型/提供商通配/模型通配）、成本模式（自动/按价格/按积分）、自定义积分倍率、自定义单价/参考同款/阶梯价/缓存写 1h、元信息与手动/自定义模型移除。
- **获取模型与批量**：内置模式支持范围获取、`新模型自动启用`、每家来源账号选择、逐家结果展示与「选模型」批量启停子页（`/api/models/state/batch`）；自定义模式两步「拉上游 → 勾选导入」并支持单条或一键清理失效模型。勾选多张卡片可进行批量测试、批量指纹、批量启停与更多批量操作（思考等级/协议/编辑格式/删除登记）。
- **模型测试与行为指纹**：测试弹窗提供 `连通测试 / 行为指纹` 双模式，支持网关 API Key 自动匹配或手动选择（校验 Key 范围）、指定账号、协议/Prompt/流式/超时/思考等级参数与中止取消；指纹检测支持轮数与参考模型选择、本地比对评分、持久化与清除记录。全局别名映射总览同时覆盖内置与自定义映射。
- **Android 返回键**：新增本地弹窗返回栈，多弹窗与内嵌选择器叠放时按硬件返回键逐层关闭，不会误退到总览页。

## 上游 3.7.6 跟进与模型增强（v3.7.6-android.12 起）

- **基线升级**：合并上游 `v3.7.6`（含重登录账号自动跳过选号/查额/预热、统一凭据错误语义与重试上游错误摘要、停止词数组规整、脱敏上游响应证据标记、插件契约 crate 迁回主仓库本地路径 `protocol/`、签到中心兑换码历史等）。
- **versionCode 防冲突**：`base*10 + N` 算法下 `3.7.5-android.11` 已占用 `307061`（等于 `3.7.6-android.1` 的换算值），所以本版用全局递增构建号 `v3.7.6-android.12`（versionCode `307072`），既有安装包的自更新公式无需修改即可识别更新。
- **获取模型失败诊断（App 模型页）**：自定义拉取失败直接在弹窗内展示脱敏后的「上游原始响应」卡（HTTP 状态、content-type、字节数、格式化 JSON 正文与一键复制，自动剥离 `[AGENT2API_MODEL_UPSTREAM_RESPONSE_V1]` 标记并兼容旧版 `上游返回 NNN:` 文本）；内置逐家失败行提供「诊断与原文」详情弹窗，列表摘要不再混入原始 JSON 标记。
- **模型测试后台运行**：单模型与批量测试（连通 / 行为指纹）统一由模块级任务 store 驱动——关闭弹窗（X、遮罩、返回键）或切到其他底部 Tab 都不中止在途请求，右下角出现全局悬浮状态胶囊（运行中显示「模型测试中 / 指纹 x/3轮 / 批量测试 done/total」与计时，结束后显示完成/异常状态）；点胶囊即可还原弹窗进度与结果，也可在胶囊上直接中止或查看多任务列表。后台指纹跑完会自动写入持久记录并实时刷新卡片上的指纹徽章。

## App 路由板块全量对齐 Web（v3.7.6-android.13 起）

- **路由配置首页与二级编辑**：移动端分组导航取代 Web 三栏点阵画布，顶部一级分段为「路由配置 / 请求回放 / 并发请求 / 错误处理」；保留已对齐的并发与错误处理面板，新增全局默认详情与草稿离开二次确认（同时接入硬件返回栈）。
- **模型独立路由**：按模型「跟随全局 / 独立配置」切换、策略/粘性/优先级覆盖（支持跟随全局回退）、提供商参与范围（全部自动 / 仅加入）、账号排除与本路由手动顺序（跟随组内 / 手动），支持删除独立配置恢复全局与基于草稿的 `/api/routing/preview` 无副作用预演（能力过滤 + 模拟首选失败）。全局默认支持参与账号启停、手动顺序与「供应商后缀模型名」开关。
- **自定义路由组**：创建/编辑/删除路由组，含组名、对外模型 ID、owned_by、精确/前缀/后缀/包含匹配规则、跨模型成员增删与排序、成员账号范围（全部排除式 / 指定加入式）与账号顺序、调用示例复制；修复了密钥页可勾选路由组但 App 无法创建路由组的链路断点。
- **特殊请求路由**：新增压缩上下文（`/api/models/compact-routes`）、标题生成（`/api/models/title-routes`）与图片兼容（`/api/vision-compatibility` 新版 `rules` 模型，公开模型引用 `{provider:"",model}` 与 `project_blocks` 投影）三个完整面板，均带 revision 冲突保护与「最近命中」卡片。
- **请求回放与选路追踪**：`/api/routing/flow` 列表（5/10/30/60 分钟、仅在线、模型、搜索与分页）→ `/api/routing/trace/request` 详情时间线（模型改写、最终/当前承载、执行耗时、内部重试与错误策略命中、并发胜负/取消、候选跳过原因、当时配置快照），在途请求自动轮询，支持一键跳到该请求的路由配置。
- **粘性会话强制改绑**：活跃粘性会话在查看与解绑之外新增「改绑」，可查看 Key 权限范围内候选账号及可用/冷却/限流状态并改绑到指定健康账号。
- **顺带修复**：旧路由页「提供商内轮询」选项误用 `provider_rotate` 导致后端 400，统一改为后端枚举 `provider`。
- **版本与后端二进制**：`versionName = 3.7.6-android.13`，`versionCode = 307073`；本次为纯前端改造，服务端 `.so` 沿用与 `android.12` 逐字节一致的云端编译二进制，签名密钥不变，支持应用内自更新与覆盖安装。

## 总览页 24 小时模型可用率折线图（v3.7.6-android.14 起）

- **位置与图形**：在「总览」报表区（缓存命中率与 24 小时缓存趋势之间）新增「24 小时模型可用率」卡片；采用纯直线段折线（`M`/`L` 无平滑曲线），横轴为最近 24 个本地整点小时（`HH:00`），纵轴为成功率百分比（默认 `0%–100%`，可一键切换「局部放大」整数刻度量程以看清 95%–100% 细微波动）。
- **供应商下拉与多模型配色**：卡片内提供可搜索的供应商下拉（含「全部供应商」与所有历史出现过请求的供应商，如「WorkBuddy 国际版」，副标题显示近 24h 完成请求数）。默认选中近 24 小时请求量最高的一家，用户手动选择后持久化记忆；切换供应商即时重绘，每个模型一条独立配色折线（最多 10 色循环色板），图例 chip 可点按单独显隐（模型多于 8 个时默认开启请求量前 8 条）。
- **空档与孤立点处理**：某小时桶内无请求时折线断开（不当作 0% 失败也不虚报 100%）；只有一个小时有数据的孤立点绘制实心圆点；点按图表任意位置切换时段读数卡，查看该小时内各模型精确成功率与 `成功/完成` 次数。
- **统计口径与性能**：调用现成 `GET /api/stats/requests`（`view=list&summary=none&productionOnly=1&completedOnly=1`，排除模型页测试请求与在途请求，成功判定与后端 `200≤status<300 且 error IS NULL` 一致），按 500 条/页轻量分页拉取（默认上限 6000 条；高流量网关下选择具体供应商时按 `provider=` 服务端筛选单独精准拉全）。每 60 秒在页面可见时自动静默刷新，并跟随总览右上角刷新按钮与「来源」筛选联动。无请求时段/供应商有明确空态，不修改后端代码。
- **版本与后端二进制**：`versionName = 3.7.6-android.14`，`versionCode = 307074`；纯前端改动，服务端 `.so` 与 `android.12/.13` 云端交叉编译产物逐字节一致，签名密钥不变。

## 上游 3.7.7 跟进（v3.7.7-android.20 起）

- **基线升级**：合并上游 `v3.7.7`（语音转写 `POST /v1/audio/transcriptions`、全局 IP 白名单、插件主程序版本兼容预检、WorkBuddy 单账号换号容错、并行选路与用量快照减负、分端口工具运行时端点保留原始 Host 等）。
- **冲突取舍**：本分支已把手机端模型页/设置页重构成 `ModelCard` 与设置中心目录，所以上游那两处改动下沉到对应组件——`model-domain.ts` 增加 `transcription` 协议与非对话判定（卡片显示「语音」「转写」），`SettingsCategoryViews.tsx` 在「自定义底部导航栏」后补「切换到桌面版网页」（`packaged` 环境不显示）；`api.ts` / `store.ts` / `icons.tsx` / `main.tsx` 合并上游额度查询、账号详情额度分页、`gauge`/`monitor` 图标与 `quota.css`。
- **产物同源**：`desktop-tauri/ui/m/**`、`ui/sw.js` 不做手工合并，按 mobile 源码 `npm run build` 重建；`ui/i18n/**` 由 `node desktop-tauri/i18n/build.mjs` 重建。上游新增文案的 en / ja / ko / pt-BR 译文已补入 `i18n-src`。
- **版本与二进制**：`versionName = 3.7.7-android.20`，`versionCode = 307090`；上游改了 Rust 服务端，APK 内的网关二进制由 GitHub Actions 重新交叉编译，签名密钥不变。

## 插件下载回退与 Bun 内置（v3.7.7-android.21 起）

- **官方插件下载回退**：`update/website.rs` 为官网插件包构造 CDN 镜像地址，`plugin_host` 在官网下载非 200（例如 `agent2api.dev` 返回 Cloudflare 1034 的 403）时改用镜像，并继续按 SHA-256 与签名校验。
- **Magpie 脚本包回退**：`plugin_host/script/distribution.rs` 在官网 `magpie-file` 下载失败时回退到 `https://raw.githubusercontent.com/magpie-community/plugins/dist/<file>`，来源仍受分发索引中的 SHA-512 校验约束，不降低完整性要求。
- **Bun 运行时内置**：工作流下载官方 `bun-linux-aarch64-android.zip`（1.4.2）并校验 SHA-256，`build-apk.sh` 将其放入 `lib/arm64-v8a/libbun.so`；`bun.rs` 在 Android 上要求 API 28+ 并优先使用 APK `nativeLibraryDir` 中的 Bun，`GatewayService` 设置 `TMPDIR` 指向应用缓存目录。
- **版本与体积**：`versionName = 3.7.7-android.21`，`versionCode = 307091`；APK 体积增加约 35MB，Android 7/8 的脚本插件仍不可用。

## App 原生插件页补齐（v3.7.7-android.22 起）

- **Magpie 目录**：`PluginsView` 读取安装态 `scripts.packages` / `scripts.updates` 与商店态 `scripts.recommendations`，支持安装、更新、启停、重载、卸载及单个提供商启停。
- **统一目录行与计数**：`src/views/plugins/catalog-rows.ts` 合并 WASM、Magpie 脚本、定时任务、用量采集的已安装与商店条目；来源计数分为 Agent2API 官方/社区、Magpie 官方/推荐/社区、自定义源。
- **搜索/筛选/排序**：支持关键字搜索、类型/来源/分级/安装状态筛选和五种排序；筛选弹窗在 `PluginFilterSheet.tsx`，脚本详情与确认弹窗在 `ScriptSheets.tsx`；列表按 60 条分批加载。
- **版本**：`versionName = 3.7.7-android.22`，`versionCode = 307092`；本版只改手机端界面与接口调用，Rust 服务端未变。

## 插件目录刷新修正（v3.7.7-android.23 起）

- **全量刷新**：App「刷新商店」改调 `/api/plugins/release`，一次强制刷新 Agent2API 官方/社区、自定义源与 Magpie 目录。
- **自动重读**：插件页保持打开时每 2 分钟、以及页面回到前台时重读服务端缓存目录；插件数量随目录增减自动更新。
- **版本**：`versionName = 3.7.7-android.23`，`versionCode = 307093`；服务端未变。

## 上游 3.7.8 跟进（v3.7.8-android.24 起）

- **基线升级**：合并上游 `v3.7.8`（管理面板安全入口、验证码引擎扩至 10 款、三档调试报文、账号 FIFO 公平排队与耗时瀑布图、阿里云百炼与腾讯云国内版 Token Plan 预置模板、IP 黑名单面板隔离与全屏封禁页、流式心跳修复等）。
- **冲突取舍**：手机端总览 / 模型 / 路由 / 设置中心是本分支重写过的结构，上游的 `active` 属性与 `page-cache` 缓存没有整段覆盖进来——保留本分支视图，只补 `active` 属性并在非激活时跳过刷新；`servers.ts` 保留本分支的本地网关判断并合并上游的安全入口 `entryPath` / `parseServerInput`。
- **仓库流程**：上游停用 `beta` 分支、改为单主干 `main`，本分支的 `frontend-artifacts` / `rust-tests` / `test-build` 已同步为只在 `main` 触发，覆盖任务也改在 `main` 上运行。
- **产物同源**：`desktop-tauri/ui/m/**`、`ui/sw.js` 按 mobile 源码重建；`ui/i18n/combined/**` 由 `node desktop-tauri/i18n/build.mjs` 重建；`ui/islands/**` 由 `npm --prefix desktop-tauri/ui-islands run build` 重建。
- **版本与二进制**：`versionName = 3.7.8-android.24`，`versionCode = 307104`；上游改了 Rust 服务端，APK 内的网关二进制由 GitHub Actions 重新交叉编译，签名密钥不变。

## 插件下载通道改为快通道（v3.7.8-android.25 起）

- **官方插件（提供商 / 定时任务 / 用量采集）**：下载时优先走 `cdn.agent2api.dev` 镜像（由官网地址 + SHA-256 拼出），镜像失败或下载中断再回退 `agent2api.dev`；两条通道都按同一 SHA-256 与签名校验。
- **Magpie 分发插件**：默认改走 `raw.githubusercontent.com/magpie-community/plugins/dist`，失败回退官网 `magpie-file`；仍按分发索引的 SHA-512 校验。
- **背景**：`agent2api.dev` 主站被限速（实测 1.3MB 包 90 秒只下 230KB，CDN 3.1 秒；Magpie 2.7KB 包官网 33 秒，GitHub raw 0.9 秒）。
- **版本**：`versionName = 3.7.8-android.25`，`versionCode = 307105`。

## 上游 3.7.9 跟进与 3.8 定制增强（v3.8.0-android.2 起）

- **基线升级**：合并上游 `v3.7.9`（GitHub Copilot 订阅内置提供商、16 款预置模板、主力满载策略、路由组别名成员与速度档位、手机端模型指纹检测与测试 Key 选择、10 款签到验证码、OpenRouter 余额、插件更新中心等）。
- **自定义视图移植**：本分支总览 / 模型 / 路由 / 设置中心保留自身结构；`busyPolicy`（主力满载）与别名候选标记已移植进 `ProfileEditor` / `RouteGroupEditor`，设置中心「关于」与搜索索引补「插件批量更新与自动更新」入口。
- **本分支问题修复**：原生桥日志改 `JSArray` 并加全局 ErrorBoundary（修「查看日志」黑屏）；安卓 WASM `runtime.platform` 由 `other` 改为 `linux`。
- **版本与二进制**：`versionName = 3.7.9-android.26`，`versionCode = 307116`；APK 内网关二进制重新交叉编译为 3.7.9，签名密钥不变。


## 对齐剩余实用缺口（v3.8.0-android.3 起）

- **Copilot 设备码卡片**：`MobileInteractionPanel` 识别授权说明里的设备码并大号展示 + 一键复制 + 直达授权页。
- **速度档位**：`MappingsOverviewSheet` 支持自定义映射 `serviceTier`（`priority`/`ultrafast`）新增与切换；`draftOfCustom` 与 `saveCustomProviderModels` 完整透传 `serviceTier`。
- **IP 白名单**：新增 `IpWhitelistSheet`（`/api/panel/ip-whitelist`），接入账户分类。
- **关键词替换规则**：新增 `SanitizeRulesSheet`（`/api/sanitize` GET/PUT 词表与范围编辑），接入安全分类。
- **版本**：`versionName = 3.8.0-android.3`，`versionCode = 308003`；无 Rust 改动。


## 跟进上游 3.7.10（v3.8.0-android.4 起）

- 合并上游 `v3.7.10`（客户端自定义思考档位保留与关闭思考档位兼容修复、Magpie 官方与推荐分类合并）。
- 自定义插件页同步去掉「Magpie 推荐」子筛选项，推荐条目归入「Magpie 官方」计数与筛选。
- **版本**：`versionName = 3.8.0-android.4`，`versionCode = 308004`；服务端网关二进制按合并后代码重新交叉编译。


## 日志清空、原始报文与对话只读工具（v3.8.0-android.5 起）

- **清空运行日志**：`clearLogs` 显式传 `all=1` 或当前 `level` 筛选，加二次确认。
- **原始报文卡片**：请求详情新增 `RequestTrafficCard`，拉取 `GET /api/debug/traffic?id=` 展示上游请求/响应头与体、错误尝试切换与复制。
- **对话只读工具**：新增 `core/assistant-tools.ts`（7 只只读工具，按助手配置勾选过滤、结果截断与凭据脱敏），`streamAssistantChat` 支持 `tools` 与 `tool_calls` 透传，`ChatView` 支持最多 5 轮工具循环。
- **版本**：`versionName = 3.8.0-android.5`，`versionCode = 308005`；无 Rust 改动。


## 对话助手设置面板（v3.8.0-android.6 起）

- 新增 `AssistantSettingsSheet`，在对话页右上角滑杆按钮打开；通过 `fetchAssistantConfig` / `saveAssistantConfig` 读写模型、思考档位、权限模式、系统提示词与 21 只工具勾选（App 对话执行 7 只只读工具，其余供 Web 助手）。
- **版本**：`versionName = 3.8.0-android.6`，`versionCode = 308006`；无 Rust 改动。


## 请求日志清空与版本号一致（v3.8.0-android.7 起）

- `clearRequests` 补带 `all=1` 参数满足服务端护栏，清空按钮加二次确认（关闭 #7）。
- `vite.config.ts` 支持 `APP_VERSION_OVERRIDE`，`build-apk.sh` 注入 `APK_VERSION`（`RELEASE_TAG` 去 v），使前端 `APP_VERSION` 与 APK `versionName` 一致（关闭 #6）。
- **版本**：`versionName = 3.8.0-android.7`，`versionCode = 308007`；无 Rust 改动。


## 全面审计修复与 versionCode 规则升级（v3.8.0-android.9 起）

- **versionCode 新公式**：`releaseTagToCode`（`updater.ts`）、`build_apk.py`、`android-apk.yml` 三处统一改为 `base*1000 + N`（支持构建号 0–999 严格单调递增，新版本 versionCode 大于旧 `base*10` 序列包，可直接覆盖升级）。
- **本批修复**：OAuth 外部登录成功判定、noAuthReplay 自刷新代次与 refresh 抖动保留、API Key 先验证后保存、助手配置/计价/能力/保留/转发防覆盖、隐藏 Tab 返回层与 page-cache 时序、对话工具 run 状态机与合法 JSON 截断、映射互斥与路由草稿保护、账号防抖与草稿隔离、原生后台落盘与 64MB 预检、Tab 级可恢复 ErrorBoundary、开启 `noUnusedLocals` / `noFallthroughCasesInSwitch`。
- **版本**：`versionName = 3.8.0-android.9`，`versionCode = 30800009`（内部测试 .8 未发公开包，合并至此版发布）。
