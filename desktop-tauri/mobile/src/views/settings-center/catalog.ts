import type { IconTone } from '../../ui/components'
import type { IconName } from '../../ui/icons'

export type SettingsCatMeta = {
  id: string
  label: string
  icon: IconName
  iconTone: IconTone
}

/** 与 Web 设置页一致的分类命名与图标顺序（另加一行「代理」方便直达代理池） */
export const SETTINGS_CATEGORIES: ReadonlyArray<SettingsCatMeta> = [
  { id: 'account', label: '账户', icon: 'accounts', iconTone: 'blue' },
  { id: 'notifications', label: '通知', icon: 'bell', iconTone: 'rose' },
  { id: 'general', label: '通用', icon: 'sliders', iconTone: 'blue' },
  { id: 'display', label: '显示', icon: 'moon', iconTone: 'violet' },
  { id: 'gateway', label: '网关', icon: 'route', iconTone: 'green' },
  { id: 'proxy', label: '代理', icon: 'globe', iconTone: 'green' },
  { id: 'security', label: '安全', icon: 'shield', iconTone: 'blue' },
  { id: 'data', label: '数据', icon: 'database', iconTone: 'amber' },
  { id: 'system', label: '版本信息', icon: 'activity', iconTone: 'green' },
  { id: 'about', label: '关于与更新', icon: 'bolt', iconTone: 'blue' },
]

export function getSettingsCategory(id: string): SettingsCatMeta {
  return SETTINGS_CATEGORIES.find(c => c.id === id) || SETTINGS_CATEGORIES[0]
}

export const SUBPAGE_TITLES: Record<string, string> = {
  username: '修改管理员用户名',
  'ip-blacklist': '登录保护与 IP 黑名单',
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

export type SettingsSearchItem = {
  categoryId: string
  page?: string
  title: string
  keywords: string
}

/** 搜索索引：覆盖分类内全部子页与跳转入口（title 为设置项名，categoryLabel 在搜索结果中作为上下文展示） */
export const SETTINGS_SEARCH_INDEX: ReadonlyArray<SettingsSearchItem> = [
  { categoryId: 'account', page: 'username', title: '修改管理员用户名', keywords: '账号 用户名 登录名 admin account' },
  { categoryId: 'account', title: '修改管理员密码', keywords: '密码 password 管理员' },
  { categoryId: 'account', title: '第三方登录 (OAuth)', keywords: 'oauth google github oidc 登录' },
  { categoryId: 'account', title: '新账号默认禁用', keywords: '新导入 账号 默认 禁用' },
  { categoryId: 'account', page: 'ip-blacklist', title: '登录保护与 IP 黑名单', keywords: '防爆破 封禁 ip 黑名单 解封 安全 登录保护' },
  { categoryId: 'notifications', title: '系统通知渠道与事件', keywords: '通知 webhook telegram bark 提醒 签到提醒' },
  { categoryId: 'general', title: '授权链接不自动打开浏览器', keywords: '浏览器 自动打开 授权 登录链接' },
  { categoryId: 'general', title: '模型计价与汇率', keywords: '计价 汇率 单价 费用 dollar' },
  { categoryId: 'general', title: '余额查询调度', keywords: '余额 查询 频率 错峰 usage' },
  { categoryId: 'display', title: '界面主题与深色模式', keywords: '主题 浅色 深色 暗黑 theme 外观' },
  { categoryId: 'display', title: '界面语言与数据单位', keywords: '语言 中文 英文 单位 万 亿 locale' },
  { categoryId: 'gateway', title: '本机网关与端口设置', keywords: '本机 网关 端口 局域网 服务 server' },
  { categoryId: 'gateway', title: '转发与超时', keywords: '重试 超时 续写 协议 兼容' },
  { categoryId: 'gateway', page: 'prompt-rules', title: '系统提示词规则', keywords: '提示词 system prompt 规则 追加 替换' },
  { categoryId: 'gateway', page: 'queue', title: '排队等待', keywords: '排队 等待 重试 queue 繁忙' },
  { categoryId: 'gateway', page: 'keepalive', title: '流式心跳保活', keywords: '心跳 保活 流式 keepalive 断流' },
  { categoryId: 'gateway', page: 'image-compress', title: '会话图片压缩', keywords: '图片 压缩 像素 jpeg image' },
  { categoryId: 'gateway', page: 'web-tools', title: '网页工具调用', keywords: '网页 工具 搜索 模拟 tool web' },
  { categoryId: 'gateway', page: 'client-id', title: '客户端识别规则', keywords: '客户端 识别 user-agent ua 来源声明' },
  { categoryId: 'proxy', page: 'proxy', title: '代理池管理', keywords: '代理 proxy 池 节点 socks5 http 出站 代理池' },
  { categoryId: 'proxy', page: 'proxy', title: '代理连通性测试网址', keywords: '代理 测试 url test 连通' },
  { categoryId: 'security', title: '隐私脱敏与随机占位符', keywords: '隐私 脱敏 密钥 遮罩 privacy' },
  { categoryId: 'security', title: '关键词替换', keywords: '关键词 替换 黑名单 sanitize' },
  { categoryId: 'security', title: '允许浏览器跨域 (CORS)', keywords: 'cors 跨域 浏览器' },
  { categoryId: 'security', title: '额度快照只读接口', keywords: '额度 quota 只读 接口' },
  { categoryId: 'data', page: 'backup', title: '整库备份与恢复', keywords: '备份 恢复 导出 导入 数据库 backup restore' },
  { categoryId: 'data', page: 'cloud-sync', title: '云同步设置', keywords: '云同步 同步 webdav s3 坚果云 网盘 同步配置' },
  { categoryId: 'data', page: 'retention', title: '数据保留与日志记录', keywords: '保留 天数 清理 日志 存储 retention' },
  { categoryId: 'data', title: '数据库空间与压缩整理', keywords: '数据库 压缩 空间 碎片 storage' },
  { categoryId: 'system', title: '版本与运行环境信息', keywords: '版本 信息 运行环境 系统 诊断 system' },
  { categoryId: 'about', title: '应用更新与下载通道', keywords: '更新 版本 升级 下载镜像 update' },
]
