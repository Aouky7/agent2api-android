# 公测招募 · 发帖素材

> 用途：让愿意折腾的朋友来当第一批测试者。发帖前请先看目标社区是否允许自荐/推广，不要重复刷屏。  
> 仓库：<https://github.com/Aouky7/agent2api-android>  
> 最新包：<https://github.com/Aouky7/agent2api-android/releases/latest>  
> 公测帖：<https://github.com/Aouky7/agent2api-android/issues/1>  
> 测试清单：<https://github.com/Aouky7/agent2api-android/blob/main/docs/android/TESTING.md>

## 适合投放的社区（按目标人群）

| 社区 | 适合的原因 | 发帖建议 |
| --- | --- | --- |
| 酷安 | 安卓折腾党、Magpie for Android 等同类项目已在此发布 | 用「开发」或「玩机」版块；标题带「本地 AI 网关 / 不需要电脑」；附机型实测截图 |
| V2EX | 「分享创造」「Android」或「程序员」节点 | 标题用 `[分享创造]`；先讲清「为什么做」和技术取舍，避免纯广告口吻 |
| NodeSeek / Linux.do | 自托管、AI 工具、折腾党聚集 | 发在「分享」「AI」「技术」相关分区；说明不是收费中转、不是免费额度 |
| 即刻 / 小红书 | 更偏普通用户 | 文案短、多图、强调「不用电脑」「手机自己就是中转站」；不要把账号登录说成无风险 |
| Telegram / QQ AI 工具群 | 精准、反馈快 | 一句话 + Release 链接 + 招募帖；主动邀请回帖机型和问题 |
| GitHub 本身 | 通过 topics / Release / README 自然流量 | 欢迎 Star、Issue；不要刷 Star |

## 短文案（酷安 / 小红书 / 群聊版，约 180 字）

**标题：把一个 4000★ 的 AI 网关整个塞进了 Android 手机，来当第一批测试者**

> 不用电脑、不用 Docker、不用 Termux、不用 root，装个 APK 手机自己就是 AI 中转站：
> 🧠 内置 Rust 网关 + 完整 Web 管理面板 + 原生 App
> 🔌 多账号号池、模型映射、路由组/粘性会话/失败切换、Key、签到、余额、用量报表
> 🎛 手机设置中心：代理池、整库加密备份导出、WebDAV/S3 云同步、提示词规则、IP 黑名单……
> 直接把 `http://127.0.0.1:3066/v1`（或局域网地址）填进客户端就能用。
>
> 需要 **arm64 安卓 7+**，自签名 APK，账号额度自备（没有免费额度）。
> 现在最想找人测：后台保活、几十 MB 大库备份/恢复、云同步、OAuth、路由切号。
> 下载 & 反馈：https://github.com/Aouky7/agent2api-android （公测帖见 Issues #1）

## 论坛长文（V2EX / NodeSeek / Linux.do 版）

**标题：[分享] 把完整 Agent2API 网关打包进 Android APK：免部署的本地 AI 网关 + 原生 App**

大家好，分享一个最近在折腾的 Android 本地网关——**Agent2API 本地网关版**（基于 [aimod-cc/Agent2API](https://github.com/aimod-cc/Agent2API) 修改，AGPL-3.0）。

### 做的是什么

把上游 Agent2API 的 **Rust 网关服务端 + 完整 Web 管理面板 + 原生手机 App** 一起塞进一个 APK：

- 打开 App，网关作为前台服务在手机本机启动（默认 `127.0.0.1:3066`，可改端口）；
- 账号、Key、SQLite、日志都在手机本地 `files/agent2api`，不经过第三方；
- 同机客户端填 `http://127.0.0.1:3066/v1`；打开「局域网访问」后，同一 Wi-Fi 的电脑/手机填 `http://<手机IP>:3066/v1`；
- 手机浏览器打开 `http://127.0.0.1:3066/` 就是完整 Web 管理面板（与 App 共用管理员账号和数据）。

### 和「手机 AI 中转」类方案的区别

市面上已有多款同类项目（All-in、Magpie for Android、Android-AI-gateway、CLIProxyAPI 安卓封装等），各有侧重。这个版本的取舍是：

- **不重写轻量网关**：直接搬上游 Agent2API 的完整网关和插件生态（统一 API、多账号路由、粘性会话、请求回放、Key、签到、余额、用量报表等）；
- **不是 Termux / PRoot 壳，也不下载内核**：网关二进制和面板都在 APK 里，打开就跑；
- **原生 App 不是只读看板**：整页设置中心（账户 / 通知 / 通用 / 显示 / 网关 / 代理 / 安全 / 数据 / 功能导航 / 版本信息 / 关于与更新），代理池、加密备份、云同步、提示词规则、IP 黑名单等都能直接在手机上改。

### 现状 / 想招什么测试

目前是最新公测版 `v3.7.7-android.20`，仅 `arm64-v8a`、Android 7+，自签名 APK，需要允许未知来源安装；**不提供任何模型额度**，需要自备上游账号/API Key。

最需要真实设备反馈的点：

1. 后台保活（不同品牌省电策略差异大）；
2. 大库（几十 MB）加密备份导出到 `Download/Agent2API` 与恢复；
3. 真实 WebDAV / S3 云同步；
4. OAuth 开关与绑定；
5. 路由失败切换 / 粘性会话 / 真实客户端调用；
6. 应用内更新与镜像下载；
7. 界面细节（深色/浅色、返回键、底部遮挡）。

注意事项（也写在 README 和反馈模板里）：复用客户端登录态/非官方客户端转发可能不符合部分上游服务条款，测试请用小号；账号被限流/风控/封禁风险自行承担；请勿贴出账号、Key、Cookie、Token 和对话内容。

### 链接

- 仓库 & 下载：<https://github.com/Aouky7/agent2api-android>
- 公测帖（欢迎回帖报机型和结果）：<https://github.com/Aouky7/agent2api-android/issues/1>
- 测试清单：<https://github.com/Aouky7/agent2api-android/blob/main/docs/android/TESTING.md>
- 反馈模板（新建 Issue）：<https://github.com/Aouky7/agent2api-android/issues/new?template=android_feedback.yml>

装上有空试 10 分钟也欢迎回来留个机型 + 结果；有 Bug 请按模板提，最好带日志和截图。谢谢！

## 一句话招呼（群里发）

> 分享一个把完整 Agent2API 网关塞进安卓手机的开源 APK：不用电脑/Docker/Termux，打开即本机网关 + Web 管后台 + 原生 App；多账号/路由/签到/报表齐全，手机设置中心还能改代理池、备份恢复、云同步。求 arm64 安卓 7+ 的朋友帮忙测后台保活/大库备份/云同步，反馈走 GitHub Issue。https://github.com/Aouky7/agent2api-android

## 发布小贴士

- 尽量配图（README 里有 7 张暗色截图），比纯链接打开率高。
- 先发 1–2 个最精准的社区，收集反馈迭代文案后再扩散；不要同一天到处刷。
- 发帖后 24 小时内尽量回复；把高频问题沉淀回 README / Issue / 测试清单。
- 遇到「能不能免费用/有没有额度」的评论，明确说：本仓库只做工具，不含模型额度，账号自备。
