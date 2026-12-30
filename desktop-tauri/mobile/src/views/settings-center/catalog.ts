import type { TabId } from '../../core/store'
import type { IconTone } from '../../ui/components'
import type { IconName } from '../../ui/icons'

export type SettingsCatMeta = {
  id: string
  label: string
  icon: IconName
  iconTone: IconTone
}

/** 设置整页目录的分类（与 Web 设置页命名一致，另加「代理」「功能导航」两行） */
export const SETTINGS_CATEGORIES: ReadonlyArray<SettingsCatMeta> = [
  { id: 'account', label: '账户', icon: 'accounts', iconTone: 'blue' },
  { id: 'notifications', label: '通知', icon: 'bell', iconTone: 'rose' },
  { id: 'general', label: '通用', icon: 'sliders', iconTone: 'blue' },
  { id: 'display', label: '显示', icon: 'moon', iconTone: 'violet' },
  { id: 'gateway', label: '网关', icon: 'route', iconTone: 'green' },
  { id: 'proxy', label: '代理', icon: 'globe', iconTone: 'green' },
  { id: 'security', label: '安全', icon: 'shield', iconTone: 'blue' },
  { id: 'data', label: '数据', icon: 'database', iconTone: 'amber' },
  { id: 'navigation', label: '功能导航', icon: 'dashboard', iconTone: 'blue' },
  { id: 'system', label: '版本信息', icon: 'activity', iconTone: 'green' },
  { id: 'about', label: '关于与更新', icon: 'bolt', iconTone: 'blue' },
]

export function getSettingsCategory(id: string): SettingsCatMeta {
  return SETTINGS_CATEGORIES.find(c => c.id === id) || SETTINGS_CATEGORIES[0]
}

/** 分类内的二级页面（整页打开，返回回到所属分类） */
export const SUBPAGE_TITLES: Record<string, string> = {
  username: '修改管理员用户名',
  'ip-blacklist': '登录保护与 IP 黑名单',
  'ip-whitelist': 'IP 白名单',
  'sanitize-rules': '关键词替换规则',
  queue: '排队等待',
  keepalive: '流式心跳保活',
  'image-compress': '会话图片压缩',
  'web-tools': '网页工具调用',
  retention: '数据保留与日志记录',
  'prompt-rules': '系统提示词规则',
  'client-id': '客户端识别规则',
  proxy: '代理池与代理设置',
  backup: '整库备份与恢复',
  'cloud-sync': '云同步设置',
}

export type SettingsSheetTarget =
  | 'password'
  | 'oauth'
  | 'notifications'
  | 'pricing'
  | 'usage-schedule'
  | 'gateway'
  | 'background-run'
  | 'servers'
  | 'forwarding-config'
  | 'app-update'
  | 'plugin-updates'
  | 'requests'
  | 'logs'
  | 'nav-customizer'

export type SettingsSearchItem = {
  categoryId: string
  /** 进入分类内的整页二级页面 */
  page?: string
  /** 直接打开的原生弹窗面板（旧面板沿用原有 BottomSheet） */
  sheet?: SettingsSheetTarget
  /** 直接切换到某个功能标签页 */
  tab?: TabId
  title: string
  keywords: string
}

/** 搜索索引：覆盖分类下的全部设置项、弹窗面板与功能页 */
export const SETTINGS_SEARCH_INDEX: ReadonlyArray<SettingsSearchItem> = [
  // 账户
  { categoryId: 'account', page: 'username', title: '修改管理员用户名', keywords: '账号 用户名 登录名 admin account' },
  { categoryId: 'account', sheet: 'password', title: '修改管理员密码', keywords: '密码 password 管理员' },
  { categoryId: 'account', sheet: 'oauth', title: '第三方登录 (OAuth)', keywords: 'oauth google github oidc 登录' },
  { categoryId: 'account', title: '新账号默认禁用', keywords: '新导入 账号 默认 禁用' },
  { categoryId: 'account', page: 'ip-blacklist', title: '登录保护与 IP 黑名单', keywords: '防爆破 封禁 ip 黑名单 解封 安全 登录保护' },
  { categoryId: 'account', page: 'ip-whitelist', title: 'IP 白名单', keywords: '白名单 ip 访问控制 allowlist 放行 网段' },
  { categoryId: 'account', title: '退出当前网关登录', keywords: '退出 登出 注销 logout 清除令牌' },
  // 通知
  { categoryId: 'notifications', sheet: 'notifications', title: '系统通知渠道与事件', keywords: '通知 webhook telegram bark 提醒 签到提醒' },
  // 通用
  { categoryId: 'general', title: '授权链接不自动打开浏览器', keywords: '浏览器 自动打开 授权 登录链接' },
  { categoryId: 'general', sheet: 'pricing', title: '模型计价与汇率', keywords: '计价 汇率 单价 费用 dollar 货币' },
  { categoryId: 'general', sheet: 'usage-schedule', title: '余额查询调度', keywords: '余额 查询 频率 错峰 usage' },
  // 显示
  { categoryId: 'display', title: '界面主题与深色模式', keywords: '主题 浅色 深色 暗黑 theme 外观' },
  { categoryId: 'display', title: '界面语言与数据单位', keywords: '语言 中文 英文 单位 万 亿 locale' },
  // 网关
  { categoryId: 'gateway', sheet: 'gateway', title: '本机网关与端口设置', keywords: '本机 网关 端口 局域网 服务 server' },
  { categoryId: 'gateway', sheet: 'background-run', title: '后台运行与保活', keywords: '后台 保活 电池优化 悬浮球 前台服务' },
  { categoryId: 'gateway', sheet: 'servers', title: '网关服务器', keywords: '服务器 切换 地址 远端 server' },
  { categoryId: 'gateway', sheet: 'forwarding-config', title: '转发与超时', keywords: '重试 超时 续写 协议 兼容' },
  { categoryId: 'gateway', page: 'prompt-rules', title: '系统提示词规则', keywords: '提示词 system prompt 规则 追加 替换' },
  { categoryId: 'gateway', page: 'queue', title: '排队等待', keywords: '排队 等待 重试 queue 繁忙' },
  { categoryId: 'gateway', page: 'keepalive', title: '流式心跳保活', keywords: '心跳 保活 流式 keepalive 断流' },
  { categoryId: 'gateway', page: 'image-compress', title: '会话图片压缩', keywords: '图片 压缩 像素 jpeg image' },
  { categoryId: 'gateway', page: 'web-tools', title: '网页工具调用', keywords: '网页 工具 搜索 模拟 tool web' },
  { categoryId: 'gateway', page: 'client-id', title: '客户端识别规则', keywords: '客户端 识别 user-agent ua 来源声明' },
  // 代理
  { categoryId: 'proxy', page: 'proxy', title: '代理池管理', keywords: '代理 proxy 池 节点 socks5 http 出站 代理池' },
  { categoryId: 'proxy', page: 'proxy', title: '代理连通性测试网址', keywords: '代理 测试 url test 连通' },
  // 安全
    { categoryId: 'security', page: 'sanitize-rules', title: '关键词替换词表与规则', keywords: '指纹清洗 关键词替换 词表 正则 脱敏 sanitize' },
{ categoryId: 'security', title: '隐私脱敏与随机占位符', keywords: '隐私 脱敏 密钥 遮罩 privacy' },
  { categoryId: 'security', title: '关键词替换', keywords: '关键词 替换 黑名单 sanitize' },
  { categoryId: 'security', title: '允许浏览器跨域 (CORS)', keywords: 'cors 跨域 浏览器' },
  { categoryId: 'security', title: '额度快照只读接口', keywords: '额度 quota 只读 接口' },
  // 数据
  { categoryId: 'data', sheet: 'requests', title: '请求日志', keywords: '请求 日志 requests 记录 明细' },
  { categoryId: 'data', sheet: 'logs', title: '运行日志', keywords: '运行 日志 logs 系统事件 调试' },
  { categoryId: 'data', page: 'backup', title: '整库备份与恢复', keywords: '备份 恢复 导出 导入 数据库 backup restore' },
  { categoryId: 'data', page: 'cloud-sync', title: '云同步设置', keywords: '云同步 同步 webdav s3 坚果云 网盘 同步配置' },
  { categoryId: 'data', page: 'retention', title: '数据保留与日志记录', keywords: '保留 天数 清理 日志 存储 retention' },
  { categoryId: 'data', title: '数据库空间与压缩整理', keywords: '数据库 压缩 空间 碎片 storage' },
  // 功能导航
  { categoryId: 'navigation', tab: 'dashboard', title: '总览', keywords: '总览 报表 首页 overview dashboard' },
  { categoryId: 'navigation', tab: 'checkin', title: '签到', keywords: '签到 福利 每日 checkin' },
  { categoryId: 'navigation', tab: 'scheduled', title: '定时任务', keywords: '定时 任务 计划 scheduled' },
  { categoryId: 'navigation', tab: 'accounts', title: '账号', keywords: '账号 号池 accounts' },
  { categoryId: 'navigation', tab: 'chat', title: '对话', keywords: '对话 聊天 chat' },
  { categoryId: 'navigation', tab: 'models', title: '模型', keywords: '模型 测试 models' },
  { categoryId: 'navigation', tab: 'routing', title: '路由', keywords: '路由 转发 routing' },
  { categoryId: 'navigation', tab: 'keys', title: 'Key', keywords: 'key 密钥 令牌 keys' },
  { categoryId: 'navigation', tab: 'plugins', title: '插件', keywords: '插件 plugins' },
  { categoryId: 'navigation', sheet: 'nav-customizer', title: '自定义底部导航栏', keywords: '底部 导航栏 自定义 顺序 标签' },
  // 版本信息
  { categoryId: 'system', title: '版本与运行环境信息', keywords: '版本 信息 运行环境 系统 诊断 system' },
  // 关于与更新
  { categoryId: 'about', sheet: 'app-update', title: '应用更新与下载通道', keywords: '更新 版本 升级 下载镜像 update' },
  { categoryId: 'about', sheet: 'plugin-updates', title: '插件批量更新与自动更新', keywords: '插件更新 批量更新 自动更新 更新中心 plugin update' },
]
