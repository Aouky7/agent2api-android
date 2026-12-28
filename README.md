<div align="center">

# Agent2API 本地网关（Android）

**把完整的 AI 路由网关装进 Android 手机：一个 APK = Rust 网关服务 + 完整 Web 管理面板 + 原生手机 App。不需要电脑、Docker、Termux 或 root。**

[![Release](https://img.shields.io/github/v/release/Aouky7/agent2api-android?include_prereleases&label=release)](https://github.com/Aouky7/agent2api-android/releases/latest)
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-Android%207%2B%20%7C%20arm64-3ddc84)](https://github.com/Aouky7/agent2api-android/releases/latest)
[![Stars](https://img.shields.io/github/stars/Aouky7/agent2api-android?style=flat&color=yellow)](https://github.com/Aouky7/agent2api-android/stargazers)

[📥 下载最新 APK](https://github.com/Aouky7/agent2api-android/releases/latest) · [🚀 快速开始](#-快速开始) · [🖼 界面预览](#-界面预览) · [🧪 公测与反馈](#-公测与反馈) · [🔧 构建说明](./android-local/README.md) · [⬆️ 上游项目](https://github.com/aimod-cc/Agent2API)

</div>

> 本仓库是上游 [aimod-cc/Agent2API](https://github.com/aimod-cc/Agent2API) 的 **Android 本地网关修改版（fork）**，沿用 AGPL-3.0 协议；不是上游官方发布，问题请提到本仓库。上游原始英文 README 备份在 [docs/README.upstream.en.md](./docs/README.upstream.en.md)。

## 这是什么

一句话：**免部署的“手机端 AI 中转站”——打开 App，手机自己就是一个可被本机和局域网调用的 OpenAI / Anthropic 兼容 AI 网关。**

APK 里同时包含三样东西：

- 🧠 **Rust 网关服务端**：和上游 Agent2API 同源的网关核心，由 Android NDK 交叉编译成 arm64 原生二进制，作为前台服务在手机后台运行；
- 🖥️ **完整 Web 管理面板**：和上游一致的管理后台，由内置网关直接提供；手机浏览器打开 `http://127.0.0.1:3066/` 即可使用；
- 📱 **原生 Android App**：为触屏重新设计的移动端界面，覆盖总览报表、账号、签到、对话、模型管理、路由、Key、插件、定时任务和整页设置中心。

账号、密钥、SQLite 数据库和日志都保存在手机本机应用私有目录（`files/agent2api`），卸载才清空。

## ✨ 为什么值得一试

- **真的零部署**：不用找电脑、不用自己装 Docker、不用 Termux 拼环境；下载 APK、打开 App、创建管理员账号就能用。网关进程由前台服务托管，异常退出会自动重启。
- **不是单一供应商的轻脚本**：完整继承上游 Agent2API 的多账号号池、统一模型 API、模型映射、路由策略/路由组/粘性会话、请求回放与追踪、Key 权限、插件生态、签到与余额、用量报表和六语界面。
- **手机端不只是“看数据”**：设置中心是整页原生界面——账户、通知、通用、显示、网关、代理、安全、数据、功能导航、版本信息、关于与更新；提示词规则、排队等待、心跳保活、图片压缩、网页工具、客户端识别、数据保留、IP 黑名单、代理池、整库备份恢复、云同步（WebDAV/S3）等都能直接在手机上改。
- **本机和局域网都能接**：同机客户端用 `http://127.0.0.1:3066/v1`；打开局域网访问后，同一 Wi‑Fi 下的电脑/手机用 `http://<手机IP>:3066/v1`。Web 面板也在同一个地址。
- **手机特性做了适配**：后台保活（电池优化/悬浮球/开机自启）、应用内自更新（支持公共/自定义下载镜像）、加密备份直接写入 `Download/Agent2API`、请求日志保留与自动清理。
- **开源可审计**：AGPL-3.0，网关、Web 面板、App 和打包脚本都在仓库里，可以自己改、自己构建。

> **适合谁**：想随时在手机上跑一个完整 AI 网关、多账号聚合、又不想折腾服务器的人。  
> **不适合谁**：只用单一供应商且只想到处点点的用户；需要 iOS 的用户；需要 x86/32 位安卓设备的用户；要跑高并发生产流量的场景（手机更适合个人/小规模使用）。

## 🖼 界面预览

<p align="center">
  <img src="./docs/android/screenshots/01-settings-home.jpg" width="24%" alt="整页设置中心" />
  <img src="./docs/android/screenshots/02-proxy-pool.jpg" width="24%" alt="代理池" />
  <img src="./docs/android/screenshots/03-backup-restore.jpg" width="24%" alt="整库备份与恢复" />
  <img src="./docs/android/screenshots/04-cloud-sync.jpg" width="24%" alt="云同步设置" />
</p>
<p align="center">
  <img src="./docs/android/screenshots/05-security.jpg" width="24%" alt="安全设置" />
  <img src="./docs/android/screenshots/06-navigation.jpg" width="24%" alt="功能导航" />
  <img src="./docs/android/screenshots/07-display.jpg" width="24%" alt="显示设置" />
</p>

<p align="center"><sub>暗色主题 · 原生界面（演示数据）</sub></p>

## 🚀 快速开始

1. **下载安装**：到 [Releases](https://github.com/Aouky7/agent2api-android/releases/latest) 下载最新 APK（当前为 `v3.7.7-android.23`，仅 `arm64-v8a`），安装时允许“安装未知来源应用”。
2. **首次打开**：允许通知权限 → 等待「本机网关」自动启动 → 按提示「首次创建管理员账号」设置用户名和密码（本机网关、Web 管理面板共用这套管理员）。
3. **添加上游账号**：在「账号」页面登录或添加自己的账号 / API Key；在「模型」页面确认模型已启用（需要别名/路由就继续配置）。
4. **创建网关 Key**：到「Key」页面创建或查看一把 Key。默认没有配置 Key 时，模型请求会被拒绝。
5. **接入客户端**：

   | 使用位置 | Base URL | 凭据 |
   | --- | --- | --- |
   | 同一部手机上的客户端 | `http://127.0.0.1:3066/v1` | 网关 Key |
   | 同一 Wi‑Fi 的电脑 / 其他设备 | 先到 设置 → 网关 → 本机网关 打开「局域网访问」，然后 `http://<手机局域网IP>:3066/v1` | 网关 Key |
   | 浏览器打开 Web 管理面板 | 手机：`http://127.0.0.1:3066/`；局域网设备：`http://<手机局域网IP>:3066/` | 管理员账号 |

   端口默认 `3066`，可在「设置 → 网关 → 本机网关」修改；地址以 App 里实际显示的为准。OpenAI Chat/Responses/Images 与 Anthropic Messages 共用同一个服务地址，具体路径取决于客户端协议。

6. **后台保活**：到 设置 → 网关 → 本机网关 → 后台运行，按需关闭电池优化、开启悬浮球或自启动；国产系统还需要在系统设置里允许自启动 / 后台高耗电。
7. **应用更新**：设置 → 关于与更新 → 应用更新；检查版本走 GitHub API，下载可切换直连 / 公共镜像 / 自定义镜像，更新会校验 SHA-256。

> 手机端和 Web 管理面板操作的是同一个网关、同一套数据与管理员账号；在 Web 里改了配置，App 刷新即可看到。

## 📦 系统要求与已知限制

- **Android 7.0（API 24）及以上，`arm64-v8a`**；不支持 32 位 ARM、x86 模拟器、iOS。
- 自签名 APK，包名 `com.agent2api.local`，可与官方 App（`com.agent2api.mobile`）并存；不走应用商店分发。
- **需要自备上游账号/API Key**，本项目不提供任何模型额度。复用客户端登录态或非官方客户端方式转发，可能不符合部分上游服务的用户协议；请使用小号测试，账号被限流/风控/封禁的风险由使用者自行承担。
- WebDAV/S3 云同步、OAuth 第三方登录、大库备份导出等场景仍在征集真机反馈，详见 [测试清单](./docs/android/TESTING.md)。
- Bun 宿主脚本插件在 Android 9+ 的 APK 中已内置官方 Bun 1.4.2 运行时（Android 7/8 仍不可用），需在浏览器打开完整桌面版 Web 管理面板使用；本机用量采集插件受 Android 沙箱限制读不到其它 App 数据；桌面专属能力（系统托盘、桌面窗口、全局缩放等）不适用。
- 手机端仍有少数旧设置面板使用底部弹窗样式（如改密码、OAuth、通知、计价、请求日志），已归入对应分类，但还没有全部改成整页。

## 🧪 公测与反馈

**正在招募第一批测试者！** 当前公测版本：**[v3.7.7-android.23](https://github.com/Aouky7/agent2api-android/releases/latest)**。

- 🐞 遇到问题或有建议：请用 [Android 反馈模板](https://github.com/Aouky7/agent2api-android/issues/new?template=android_feedback.yml) 提 Issue；
- 📋 测试清单与必填信息见 [docs/android/TESTING.md](./docs/android/TESTING.md)；
- 💬 公测招募帖见 [🧪 安卓本地网关版公测（Issue #1）](https://github.com/Aouky7/agent2api-android/issues/1)；
- 高优先级测试场景：真机安装/首次启动、后台保活（不同品牌省电策略）、代理池增删改测、**大库备份导出到 `Download/Agent2API` 与恢复**、真实 WebDAV/S3 云同步、OAuth 开关与绑定、路由失败切换与粘性会话、局域网访问、内建更新（含镜像）。

反馈时请附：**App 版本号、手机型号、Android 版本、复现步骤、现象截图/日志**；凭证和对话内容请先打码。

## 🔧 目录结构与构建

| 路径 | 内容 |
| --- | --- |
| `android-local/` | APK 打包脚本与 Android 本地化实现说明（自编译网关二进制、`patch_manifest.py`、`build_apk.py`、`build-apk.sh`） |
| `desktop-tauri/mobile/` | 手机端 App 源码（Capacitor + React + TypeScript） |
| `desktop-tauri/ui/` | 完整 Web 管理面板（随 APK 打包进 `assets/ui`） |
| `desktop-tauri/src-tauri/server/` | Rust 网关服务端源码（编译为 `libagent2api-server.so`） |
| `docs/` | 上游开发文档、README 多语言版本、本仓库的 Android 测试指引 |

APK 现在由 **GitHub Actions** 自动构建：推送 `v*-android.*` tag 或手动触发 [Android APK (Local Gateway)](https://github.com/Aouky7/agent2api-android/actions/workflows/android-apk.yml) 工作流，会编译 arm64 网关、构建前端、下载官方 Bun 运行时、打包签名 APK 与 `.sha256`，并在 tag 推送时自动创建/更新 GitHub Release。签名材料保存在仓库 Secrets，源码与离线打包脚本说明见 **[android-local/README.md](./android-local/README.md)**。  
Android 版本分支的更新记录见 [Releases](https://github.com/Aouky7/agent2api-android/releases)。

## ⬆️ 上游与许可

- 上游项目：[aimod-cc/Agent2API](https://github.com/aimod-cc/Agent2API)（同款 Rust 网关、Web 面板与插件生态）；上游原始 README 见 [docs/README.upstream.en.md](./docs/README.upstream.en.md)，中文文档见 [docs/README.zh-CN.md](./docs/README.zh-CN.md)。
- 本仓库沿用 [GNU Affero General Public License v3.0（AGPL-3.0）](./LICENSE)；使用、修改与分发须遵守该协议，保留版权与许可声明；通过网络提供修改版时需向用户提供对应源代码。
- “Agent2API”及相关名称、上游赞助商与社区入口归上游项目所有；本仓库的 Android 适配、测试与反馈独立维护。

---

**English (short)**: An Android fork of [Agent2API](https://github.com/aimod-cc/Agent2API) that bundles the full Rust AI gateway, the complete Web admin panel and a native mobile app into a single arm64 APK. No PC, Docker, Termux or root required — the gateway starts on-device at `http://127.0.0.1:3066` (changeable) and serves OpenAI/Anthropic-compatible APIs plus a full management panel. Download the latest APK from [Releases](https://github.com/Aouky7/agent2api-android/releases/latest); testers and bug reports are welcome in [Issues](https://github.com/Aouky7/agent2api-android/issues) (AGPL-3.0).

<div align="center">

如果这个项目对你有帮助，给个 ⭐️ 会让更多人看到它。

</div>
