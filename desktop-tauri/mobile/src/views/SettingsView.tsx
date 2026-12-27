import { useEffect, useState } from 'react'
import { compactRequestsDb, fetchGatewayConfig, fetchStorageInfo, saveGatewayConfig, type StorageSummary } from '../core/api'
import { logout } from '../core/auth'
import { probe } from '../core/client'
import { formatBytes, formatNumber } from '../core/format'
import { localeOptions, rawLocale, t } from '../core/i18n'
import { baseLabel, LOCAL_SERVER_ID, localGatewayAvailable } from '../core/servers'
import { store, useStore, type TabId } from '../core/store'
import { APP_VERSION } from '../core/updater'
import {
  CommonScaffold,
  CommonSwitch,
  getTabMeta,
  ListGroup,
  ListItem,
  SectionHeader,
  type IconTone,
  TonalChip,
} from '../ui/components'
import { LocalGatewayRows } from './LocalGatewayRows'

/**
 * 设置页信息架构（Quiet Precision：功能逐行罗列、按用途域聚类排序）：
 *   1. 网关：本机网关 / 网关服务器 / 后台运行；
 *   2. 功能导航：全部功能模块逐行直达（不再收进「更多功能」网格），已固定到底栏的带小标；
 *   3. 外观与偏好：主题 / 语言 / 数据单位各占一行，点击直接定位到对应控件；
 *   4. 运行与计费 / 通知与安全 / 日志与数据 / 应用；最底部「设置」分组为 Web 设置原生移植功能；
 *   5. 运行与计费：转发超时 / 余额调度 / 模型计价；
 *   6. 通知与安全：系统通知 / 新账号默认禁用 / 密码 / OAuth / 退出；
 *   7. 日志与数据、应用更新。
 */
const FEATURE_TAB_ORDER: readonly TabId[] = [
  'dashboard',
  'chat',
  'models',
  'routing',
  'keys',
  'accounts',
  'checkin',
  'scheduled',
  'plugins',
]

const FEATURE_TAB_TONES: Partial<Record<TabId, IconTone>> = {
  dashboard: 'blue',
  chat: 'blue',
  models: 'violet',
  routing: 'green',
  keys: 'rose',
  accounts: 'blue',
  checkin: 'amber',
  scheduled: 'amber',
  plugins: 'violet',
}

const VALUE_TEXT_STYLE = {
  fontSize: 13,
  color: 'var(--fc-text-secondary)',
  maxWidth: 168,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const

export function SettingsView() {
  const {
    server,
    servers,
    packaged,
    theme,
    unitsPref,
    navTabs,
    session,
    loading,
    sessionError,
    revision,
    mobileUpdate,
  } = useStore()
  const [newAccountsDisabled, setNewAccountsDisabled] = useState(false)
  const [newAccountsDisabledBusy, setNewAccountsDisabledBusy] = useState(false)
  const [storage, setStorage] = useState<StorageSummary | null>(null)
  const [compacting, setCompacting] = useState(false)
  const [probing, setProbing] = useState(false)

  useEffect(() => {
    if (!session) return
    const controller = new AbortController()
    fetchGatewayConfig(controller.signal)
      .then(cfg => setNewAccountsDisabled(cfg?.newAccountsDisabledByDefault === true))
      .catch(() => {})
    return () => controller.abort()
  }, [session, server, revision])

  useEffect(() => {
    const controller = new AbortController()
    fetchStorageInfo(controller.signal)
      .then(info => setStorage(info))
      .catch(() => {})
    return () => controller.abort()
  }, [revision, server?.base])

  async function toggleNewAccountsDisabled(next: boolean) {
    if (!session || newAccountsDisabledBusy) return
    const prev = newAccountsDisabled
    setNewAccountsDisabled(next)
    setNewAccountsDisabledBusy(true)
    try {
      const saved = await saveGatewayConfig({ newAccountsDisabledByDefault: next })
      const val = typeof saved?.newAccountsDisabledByDefault === 'boolean' ? saved.newAccountsDisabledByDefault : next
      setNewAccountsDisabled(val)
      store.toast(val ? t('已开启：新导入/添加的账号将默认设为禁用') : t('已关闭：新导入/添加的账号将默认启用'))
    } catch (error) {
      setNewAccountsDisabled(prev)
      store.toast(t('保存失败：{message}', { message: error instanceof Error ? error.message : String(error) }))
    } finally {
      setNewAccountsDisabledBusy(false)
    }
  }

  const handleCompactDb = async () => {
    if (compacting) return
    setCompacting(true)
    try {
      await compactRequestsDb()
      store.toast('数据库压缩整理完成', 'success')
      const fresh = await fetchStorageInfo().catch(() => null)
      if (fresh) setStorage(fresh)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '压缩失败', 'danger')
    } finally {
      setCompacting(false)
    }
  }

  const handleCheckGateway = async () => {
    if (!server?.base || probing) return
    setProbing(true)
    try {
      const res = await probe(server.base)
      if (res.ok) {
        store.toast(
          `网关在线${res.version ? ` v${res.version}` : ''} · 延迟 ${res.latencyMs ?? 1} ms`,
          'success',
        )
      } else {
        store.toast('无法连接网关，请检查服务器地址', 'danger')
      }
    } finally {
      setProbing(false)
    }
  }

  const handleLogout = async () => {
    await logout()
    store.clearCredentials()
    store.toast('已退出当前网关会话', 'info')
  }

  const localGateway = localGatewayAvailable()
  const currentLocale = rawLocale()
  const localeLabel =
    currentLocale === 'auto'
      ? t('跟随系统')
      : localeOptions().find(o => o.code === currentLocale)?.label || t('跟随系统')
  const themeLabel = theme === 'system' ? t('跟随系统') : theme === 'light' ? t('浅色') : t('深色')
  const unitsLabel = unitsPref === 'auto' ? t('跟随设置') : unitsPref === 'zh' ? '万 / 亿' : 'k / M / B'
  const updateAvailable = mobileUpdate?.hasUpdate === true

  return (
    <CommonScaffold title={t('设置')}>
      <SectionHeader title={t('网关')} />
      <ListGroup>
        {localGateway ? (
          <LocalGatewayRows
            onOpenGateway={() => store.openSheet({ kind: 'gateway' })}
            onOpenBackgroundRun={() => store.openSheet({ kind: 'background-run' })}
          />
        ) : (
          <ListItem
            icon='server'
            iconTone='blue'
            title={server?.name || (server?.base ? baseLabel(server.base) : t('未配置服务器'))}
            subtitle={server?.base || t('点击添加网关服务器地址')}
            trailing={
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <TonalChip
                  tone={
                    sessionError ? 'danger' : loading ? 'primary' : session ? 'success' : 'neutral'
                  }
                >
                  {sessionError ? t('离线') : loading ? t('连接中') : session ? t('在线') : t('未连接')}
                </TonalChip>
                <button
                  type='button'
                  className='fc-btn is-sm is-pill'
                  disabled={probing}
                  onClick={e => {
                    e.stopPropagation()
                    void handleCheckGateway()
                  }}
                >
                  {probing ? t('测速中') : t('测速')}
                </button>
              </div>
            }
            chevron={packaged}
            onClick={() => packaged && store.openSheet({ kind: 'servers' })}
          />
        )}
        <ListItem
          icon='globe'
          iconTone='blue'
          title='网关服务器'
          subtitle={
            localGateway
              ? `已存 ${servers.length} 台 · 当前 ${server?.name || (server?.base ? baseLabel(server.base) : '')}`
              : `已配置 ${servers.length} 台 · 添加或切换远端服务器`
          }
          chevron
          onClick={() => store.openSheet({ kind: 'servers' })}
        />
      </ListGroup>

      <SectionHeader title={t('功能导航')} trailing={<span style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>{t('点击直达')}</span>} />
      <ListGroup>
        {FEATURE_TAB_ORDER.map(id => {
          const meta = getTabMeta(id)
          const pinned = navTabs.includes(id)
          return (
            <ListItem
              key={id}
              icon={meta.icon}
              iconTone={FEATURE_TAB_TONES[id]}
              title={t(meta.label)}
              subtitle={t(meta.subtitle)}
              trailing={
                pinned ? <span style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>{t('底部栏')}</span> : undefined
              }
              chevron
              onClick={() => store.setTab(id)}
            />
          )
        })}
        <ListItem
          icon='sliders'
          iconTone='violet'
          title={t('自定义底部导航栏')}
          subtitle={t('已固定 {n} 项，调整顺序与标签', { n: navTabs.length })}
          chevron
          onClick={() => store.openSheet({ kind: 'nav-customizer' })}
        />
      </ListGroup>

      <SectionHeader title={t('外观与偏好')} />
      <ListGroup>
        <ListItem
          icon='moon'
          iconTone='violet'
          title={t('界面主题')}
          trailing={<span style={VALUE_TEXT_STYLE}>{themeLabel}</span>}
          chevron
          onClick={() => store.openSheet({ kind: 'appearance', focus: 'theme' })}
        />
        <ListItem
          icon='globe'
          iconTone='blue'
          title={t('界面语言')}
          trailing={<span style={VALUE_TEXT_STYLE}>{localeLabel}</span>}
          chevron
          onClick={() => store.openSheet({ kind: 'appearance', focus: 'language' })}
        />
        <ListItem
          icon='database'
          iconTone='amber'
          title={t('数据单位')}
          trailing={<span style={VALUE_TEXT_STYLE}>{unitsLabel}</span>}
          chevron
          onClick={() => store.openSheet({ kind: 'appearance', focus: 'units' })}
        />
      </ListGroup>

      <SectionHeader title={t('运行与计费')} />
      <ListGroup>
        <ListItem
          icon='sliders'
          iconTone='blue'
          title='转发与超时'
          subtitle='自动续写、失败重试、连接超时与协议兼容'
          chevron
          onClick={() => store.openSheet({ kind: 'forwarding-config' })}
        />
        <ListItem
          icon='clock'
          iconTone='amber'
          title={t('余额查询调度')}
          subtitle='调用后补查、空闲降频与同出口错峰'
          chevron
          onClick={() => store.openSheet({ kind: 'usage-schedule' })}
        />
        <ListItem
          icon='dollar'
          iconTone='green'
          title='模型计价与汇率'
          subtitle='自定义单价、提供商倍率与货币切换'
          chevron
          onClick={() => store.openSheet({ kind: 'pricing' })}
        />
      </ListGroup>

      <SectionHeader title={t('通知与安全')} />
      <ListGroup>
        <ListItem
          icon='bell'
          iconTone='rose'
          title='系统通知'
          subtitle='登录与签到提醒（Webhook / Telegram / Bark）'
          chevron
          onClick={() => store.openSheet({ kind: 'notifications' })}
        />
        {session ? (
          <ListItem
            icon='shield'
            iconTone='amber'
            title={t('新账号默认禁用')}
            subtitle={t('不自动查余额、签到或转发，配好独立代理后再手动启用')}
            trailing={
              <CommonSwitch
                checked={newAccountsDisabled}
                disabled={newAccountsDisabledBusy}
                onChange={next => void toggleNewAccountsDisabled(next)}
              />
            }
          />
        ) : null}
        <ListItem
          icon='shield'
          iconTone='violet'
          title='修改管理员密码'
          subtitle='更新当前网关管理面板的登录密码'
          chevron
          onClick={() => store.openSheet({ kind: 'password' })}
        />
        <ListItem
          icon='link'
          iconTone='blue'
          title='第三方登录 (OAuth)'
          subtitle='Google / GitHub / OIDC 白名单与账号绑定'
          chevron
          onClick={() => store.openSheet({ kind: 'oauth' })}
        />
        <ListItem
          icon='logout'
          iconTone='rose'
          title={<span style={{ color: 'var(--fc-danger)' }}>退出当前网关登录</span>}
          subtitle='清除本地保存的会话令牌与 API Key'
          onClick={() => void handleLogout()}
        />
      </ListGroup>

      <SectionHeader title={t('日志与数据')} />
      <ListGroup>
        <ListItem
          icon='activity'
          iconTone='green'
          title='请求日志'
          subtitle={
            storage?.database?.requests !== undefined
              ? `已记录 ${formatNumber(storage.database.requests)} 条下游调用明细`
              : '查看每次模型调用的状态码、耗时与 Token'
          }
          chevron
          onClick={() => store.openSheet({ kind: 'requests' })}
        />
        <ListItem
          icon='terminal'
          title='运行日志'
          subtitle='查看网关系统事件与调试日志'
          chevron
          onClick={() => store.openSheet({ kind: 'logs' })}
        />
        <ListItem
          icon='database'
          iconTone='amber'
          title='数据库空间'
          subtitle={
            storage?.database?.bytes
              ? `当前占用 ${formatBytes(storage.database.bytes)}`
              : '压缩整理历史数据库碎片'
          }
          trailing={
            <button
              type='button'
              className='fc-btn is-tonal is-sm is-pill'
              disabled={compacting}
              onClick={e => {
                e.stopPropagation()
                void handleCompactDb()
              }}
            >
              {compacting ? '整理中…' : '压缩整理'}
            </button>
          }
        />
      </ListGroup>

      <SectionHeader title={t('应用')} />
      <ListGroup>
        <ListItem
          icon='bolt'
          iconTone='blue'
          title='应用更新'
          subtitle={
            updateAvailable
              ? `发现新版本 ${mobileUpdate?.latestVersion || ''}`
              : `当前版本 v${APP_VERSION}`
          }
          trailing={updateAvailable ? <TonalChip tone='primary'>可更新</TonalChip> : undefined}
          chevron
          onClick={() => store.openSheet({ kind: 'app-update' })}
        />
      </ListGroup>


      <SectionHeader
        title={t('设置')}
        trailing={<span style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>{t('Web 设置原生移植')}</span>}
      />
      <ListGroup>
        <ListItem
          icon='edit'
          iconTone='violet'
          title='系统提示词规则'
          subtitle='默认兜底提示词，以及按提供商、客户端、模型命中条件的追加/替换规则'
          chevron
          onClick={() => store.openSheet({ kind: 'ws-prompt-rules' })}
        />
        <ListItem
          icon='globe'
          iconTone='blue'
          title='网页工具调用'
          subtitle='为网页模型启用工具模拟，查看声明支持该能力的插件与模型'
          chevron
          onClick={() => store.openSheet({ kind: 'ws-web-tools' })}
        />
        <ListItem
          icon='cube'
          iconTone='violet'
          title='会话图片压缩'
          subtitle='出站图片长边上限、JPEG 重编码质量与触发体积阈值'
          chevron
          onClick={() => store.openSheet({ kind: 'ws-image-compress' })}
        />
        <ListItem
          icon='clock'
          iconTone='amber'
          title='排队等待'
          subtitle='上游繁忙时网关代为排队的最多次数与每次等待秒数'
          chevron
          onClick={() => store.openSheet({ kind: 'ws-queue' })}
        />
        <ListItem
          icon='activity'
          iconTone='green'
          title='流式心跳保活'
          subtitle='流式响应空闲时的心跳开关与发送间隔，防中间链路断流'
          chevron
          onClick={() => store.openSheet({ kind: 'ws-stream-keepalive' })}
        />
        <ListItem
          icon='link'
          iconTone='blue'
          title='客户端识别规则'
          subtitle='来源声明开关、自定义请求头匹配规则与客户端分类管理'
          chevron
          onClick={() => store.openSheet({ kind: 'ws-client-id' })}
        />
        <ListItem
          icon='database'
          iconTone='amber'
          title='数据保留与日志记录'
          subtitle='逐条请求日志开关，以及事件、请求与聚合数据的保留上限'
          chevron
          onClick={() => store.openSheet({ kind: 'ws-retention' })}
        />
        <ListItem
          icon='shield'
          iconTone='green'
          title='登录保护与 IP 黑名单'
          subtitle='防爆破失败阈值、递增封禁、封禁范围与 IP 手动封禁/解封'
          chevron
          onClick={() => store.openSheet({ kind: 'ws-ip-blacklist' })}
        />
        <ListItem
          icon='accounts'
          iconTone='blue'
          title='修改管理员用户名'
          subtitle='更新网页管理面板的登录账号名（需验证当前密码）'
          chevron
          onClick={() => store.openSheet({ kind: 'ws-username' })}
        />
      </ListGroup>

      <div className='fc-settings-footer'>
        {`Agent2API${localGateway ? ' 本地网关' : ''} · v${APP_VERSION}`}
      </div>
    </CommonScaffold>
  )
}
