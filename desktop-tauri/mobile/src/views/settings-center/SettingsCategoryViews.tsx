import { useEffect, useState } from 'react'
import {
  compactRequestsDb,
  fetchGatewayConfig,
  fetchStorageInfo,
  saveGatewayConfig,
  type StorageSummary,
} from '../../core/api'
import { fetchForwardingBundle, saveCompatSwitch, savePrivacyQuickSettings, type ForwardingBundle } from '../../core/api-extras'
import { logout } from '../../core/auth'
import { probe } from '../../core/client'
import { formatBytes, formatNumber } from '../../core/format'
import { localeOptions, rawLocale, setLocale, t } from '../../core/i18n'
import { baseLabel, LOCAL_SERVER_ID, localGatewayAvailable } from '../../core/servers'
import { store, useStore, type TabId } from '../../core/store'
import { APP_VERSION } from '../../core/updater'
import {
  CommonCard,
  CommonSwitch,
  getTabMeta,
  ListGroup,
  ListItem,
  SectionHeader,
  SegmentedControl,
  TonalChip,
  type IconTone,
} from '../../ui/components'
import { FeedbackSheet } from '../FeedbackSheet'
import { useLoginNoAutoOpen } from '../../../../ui-shared/login-browser-prefs'
import { LocalGatewayRows } from '../LocalGatewayRows'
import { BackupRestorePanel, CloudSyncPanel } from './BackupCloudPanels'
import { ProxyPoolPanel } from './ProxyPoolPanel'
import type { SettingsCatMeta, SettingsSheetTarget } from './catalog'
import { IpBlacklistSheet, IpWhitelistSheet, UsernameSheet } from '../web-settings/AccessSecuritySheets'
import { SanitizeRulesSheet } from '../web-settings/SanitizeRulesSheet'
import { ClientIdentificationSheet, PromptRulesSheet } from '../web-settings/RuleSheets'
import {
  ImageCompressSheet,
  QueueSheet,
  RetentionSheet,
  StreamKeepaliveSheet,
  WebToolsSheet,
} from '../web-settings/TuningSheets'

export const FEATURE_TAB_ORDER: readonly TabId[] = [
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

export const FEATURE_TAB_TONES: Partial<Record<TabId, IconTone>> = {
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

function SubEntry({
  icon,
  tone,
  title,
  subtitle,
  onClick,
}: {
  icon: Parameters<typeof ListItem>[0]['icon']
  tone: Parameters<typeof ListItem>[0]['iconTone']
  title: string
  subtitle?: string
  onClick: () => void
}) {
  return <ListItem icon={icon} iconTone={tone} title={title} subtitle={subtitle} chevron onClick={onClick} />
}

function LegacyJump({
  icon,
  tone,
  title,
  subtitle,
  kind,
}: {
  icon: Parameters<typeof ListItem>[0]['icon']
  tone: Parameters<typeof ListItem>[0]['iconTone']
  title: string
  subtitle?: string
  kind: SettingsSheetTarget
}) {
  return (
    <ListItem
      icon={icon}
      iconTone={tone}
      title={title}
      subtitle={subtitle}
      chevron
      onClick={() => store.openSheet({ kind } as Parameters<typeof store.openSheet>[0])}
    />
  )
}

/** 分类概览（整页内容）：由 SettingsView 套上 CommonScaffold 渲染 */
export function renderCategoryOverview(
  categoryId: string,
  setPage: (p: string) => void,
  goBack: () => void,
) {
  switch (categoryId) {
    case 'account':
      return <AccountOverview setPage={setPage} />
    case 'notifications':
      return <NotificationsOverview />
    case 'general':
      return <GeneralOverview />
    case 'display':
      return <DisplayOverview />
    case 'gateway':
      return <GatewayOverview setPage={setPage} />
    case 'proxy':
      return <ProxyPoolPanel />
    case 'security':
      return <SecurityOverview setPage={setPage} />
    case 'data':
      return <DataOverview setPage={setPage} />
    case 'navigation':
      return <NavigationOverview goBack={goBack} />
    case 'system':
      return <SystemOverview />
    case 'about':
      return <AboutOverview />
    default:
      return null
  }
}

/** 分类内二级整页（整页内容）：由 SettingsView 套上 CommonScaffold（带返回）渲染 */
export function renderCategorySubPage(page: string, cat: SettingsCatMeta, back: () => void) {
  switch (page) {
    case 'username':
      return <UsernameSheet embedded onClose={back} />
    case 'ip-blacklist':
      return <IpBlacklistSheet embedded onClose={back} />
    case 'ip-whitelist':
      return <IpWhitelistSheet embedded onClose={back} />
    case 'sanitize-rules':
      return <SanitizeRulesSheet embedded onClose={back} />
    case 'queue':
      return <QueueSheet embedded onClose={back} />
    case 'keepalive':
      return <StreamKeepaliveSheet embedded onClose={back} />
    case 'image-compress':
      return <ImageCompressSheet embedded onClose={back} />
    case 'web-tools':
      return <WebToolsSheet embedded onClose={back} />
    case 'retention':
      return <RetentionSheet embedded onClose={back} />
    case 'prompt-rules':
      return <PromptRulesSheet embedded onClose={back} />
    case 'client-id':
      return <ClientIdentificationSheet embedded onClose={back} />
    case 'proxy':
      return <ProxyPoolPanel />
    case 'backup':
      return <BackupRestorePanel />
    case 'cloud-sync':
      return <CloudSyncPanel />
    default:
      return renderCategoryOverview(cat.id, () => {}, back)
  }
}

/* ─── 各分类整页内容 ─────────────────────────────────── */

function AccountOverview({ setPage }: { setPage: (p: string) => void }) {
  const { session } = useStore()
  const [disabled, setDisabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)

  useEffect(() => {
    if (!session) return
    let cancelled = false
    fetchGatewayConfig()
      .then(cfg => {
        if (!cancelled) setDisabled(cfg?.newAccountsDisabledByDefault === true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [session])

  const toggle = async (next: boolean) => {
    if (busy) return
    const prev = disabled
    setDisabled(next)
    setBusy(true)
    try {
      const saved = await saveGatewayConfig({ newAccountsDisabledByDefault: next })
      const val = typeof saved?.newAccountsDisabledByDefault === 'boolean' ? saved.newAccountsDisabledByDefault : next
      setDisabled(val)
      store.toast(val ? '新导入账号将默认设为禁用' : '新导入账号将默认启用', 'success')
    } catch (e) {
      setDisabled(prev)
      store.toast(e instanceof Error ? e.message : '保存失败', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleLogout = async () => {
    if (loggingOut) return
    if (loggingOut === false) {
      setLoggingOut(true)
      await logout()
      store.clearCredentials()
      store.toast('已退出当前网关会话', 'info')
    }
  }

  return (
    <ListGroup>
      <SubEntry icon='accounts' tone='blue' title='修改管理员用户名' subtitle='更新面板登录账号名' onClick={() => setPage('username')} />
      <LegacyJump icon='shield' tone='violet' title='修改管理员密码' subtitle='更新管理面板登录密码' kind='password' />
      <LegacyJump icon='link' tone='blue' title='第三方登录 (OAuth)' subtitle='Google / GitHub / OIDC 绑定与白名单' kind='oauth' />
      {session ? (
        <ListItem
          icon='shield'
          iconTone='amber'
          title='新账号默认禁用'
          subtitle='新添加账号先禁用，配好独立代理后手动启用'
          trailing={<CommonSwitch checked={disabled} disabled={busy} onChange={next => void toggle(next)} />}
        />
      ) : null}
      <SubEntry icon='shield' tone='green' title='登录保护与 IP 黑名单' subtitle='防爆破阈值与封禁列表' onClick={() => setPage('ip-blacklist')} />
      <SubEntry icon='shield' tone='blue' title='IP 白名单' subtitle='按来源 IP / CIDR 放行接口访问' onClick={() => setPage('ip-whitelist')} />
      <ListItem
        icon='logout'
        iconTone='rose'
        title={<span style={{ color: 'var(--fc-danger)' }}>退出当前网关登录</span>}
        subtitle='清除本地保存的会话令牌与 API Key'
        onClick={() => void handleLogout()}
      />
    </ListGroup>
  )
}

function NotificationsOverview() {
  return (
    <>
      <CommonCard>
        <div style={{ fontSize: 12.5, lineHeight: 1.65, color: 'var(--fc-text-secondary)' }}>
          支持 Webhook、Telegram Bot 与 Bark（iOS 推送）等通知渠道，可配置账号登录、签到与限流等事件的推送开关并测试发送。
        </div>
      </CommonCard>
      <ListGroup>
        <LegacyJump icon='bell' tone='rose' title='通知渠道与事件设置' subtitle='Webhook / Telegram / Bark 配置与测试推送' kind='notifications' />
      </ListGroup>
    </>
  )
}

function GeneralOverview() {
  const [loginNoAutoOpen, setLoginNoAutoOpen] = useLoginNoAutoOpen()
  return (
    <ListGroup>
      <ListItem
        icon='link'
        iconTone='blue'
        title='不自动打开系统浏览器'
        subtitle='仅生成只读授权链接供复制，不自动跳转浏览器'
        trailing={<CommonSwitch checked={loginNoAutoOpen} onChange={setLoginNoAutoOpen} />}
      />
      <LegacyJump icon='dollar' tone='green' title='模型计价与汇率' subtitle='自定义单价、提供商倍率与货币' kind='pricing' />
      <LegacyJump icon='clock' tone='amber' title='余额查询调度' subtitle='调用后补查与空闲降频' kind='usage-schedule' />
    </ListGroup>
  )
}

function DisplayOverview() {
  const { theme, unitsPref } = useStore()
  const currentLocale = rawLocale()
  return (
    <>
      <SectionHeader title='界面主题' />
      <SegmentedControl
        inCard
        options={[
          { id: 'system', label: '跟随系统' },
          { id: 'light', label: '浅色' },
          { id: 'dark', label: '深色' },
        ]}
        value={theme}
        onChange={next => store.setTheme(next)}
      />
      <SectionHeader title='界面语言' />
      <CommonCard>
        <select className='fc-input' value={currentLocale} onChange={e => setLocale(e.target.value)}>
          <option value='auto'>{t('跟随系统')}</option>
          {localeOptions().map(o => (
            <option key={o.code} value={o.code}>
              {o.label}
            </option>
          ))}
        </select>
        <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>切换后立即应用，只保存在本机。</div>
      </CommonCard>
      <SectionHeader title='数据单位' />
      <SegmentedControl
        inCard
        options={[
          { id: 'auto', label: '跟随设置' },
          { id: 'zh', label: '万 / 亿' },
          { id: 'en', label: 'k / M / B' },
        ]}
        value={unitsPref}
        onChange={next => store.setUnitsPref(next as 'auto' | 'zh' | 'en')}
      />
    </>
  )
}

function GatewayOverview({ setPage }: { setPage: (p: string) => void }) {
  const { server, servers, packaged, session, loading, sessionError } = useStore()
  const [probing, setProbing] = useState(false)
  const localGateway = localGatewayAvailable()

  const checkServer = async () => {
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

  return (
    <>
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
                    void checkServer()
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

      <SectionHeader title='转发与请求处理' />
      <ListGroup>
        <LegacyJump icon='sliders' tone='blue' title='转发与超时' subtitle='自动续写、失败重试、连接超时与协议兼容' kind='forwarding-config' />
        <SubEntry icon='edit' tone='violet' title='系统提示词规则' subtitle='默认提示词与按条件追加/替换' onClick={() => setPage('prompt-rules')} />
        <SubEntry icon='clock' tone='amber' title='排队等待' subtitle='上游繁忙时的排队次数与等待秒数' onClick={() => setPage('queue')} />
        <SubEntry icon='activity' tone='green' title='流式心跳保活' subtitle='流式空闲期心跳开关与间隔' onClick={() => setPage('keepalive')} />
        <SubEntry icon='cube' tone='violet' title='会话图片压缩' subtitle='图片缩放边长、质量与阈值' onClick={() => setPage('image-compress')} />
        <SubEntry icon='globe' tone='blue' title='网页工具调用' subtitle='网页模型工具模拟与能力列表' onClick={() => setPage('web-tools')} />
        <SubEntry icon='link' tone='blue' title='客户端识别规则' subtitle='请求头识别与来源声明' onClick={() => setPage('client-id')} />
      </ListGroup>
    </>
  )
}

function SecurityOverview({ setPage }: { setPage: (p: string) => void }) {
  const [bundle, setBundle] = useState<ForwardingBundle | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reloadNonce, setReloadNonce] = useState(0)

  useEffect(() => {
    let cancelled = false
    setError('')
    fetchForwardingBundle()
      .then(b => { if (!cancelled) setBundle(b) })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)) })
    return () => { cancelled = true }
  }, [reloadNonce])

  const toggleCompat = async (kind: Parameters<typeof saveCompatSwitch>[0], field: keyof ForwardingBundle, next: boolean) => {
    if (!bundle || busy) return
    const prev = bundle
    setBundle({ ...bundle, [field]: next })
    setBusy(true)
    try {
      await saveCompatSwitch(kind, next)
      store.toast('设置已保存', 'success')
    } catch (e) {
      setBundle(prev)
      store.toast(e instanceof Error ? e.message : '保存失败', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const toggleEphemeral = async (next: boolean) => {
    if (!bundle || busy) return
    const prev = bundle
    setBundle({ ...bundle, privacyEphemeral: next })
    setBusy(true)
    try {
      const res = await savePrivacyQuickSettings({ ephemeralPlaceholders: next })
      setBundle(cur => (cur ? { ...cur, privacyEphemeral: res.ephemeralPlaceholders ?? next } : cur))
      store.toast('隐私设置已保存', 'success')
    } catch (e) {
      setBundle(prev)
      store.toast(e instanceof Error ? e.message : '保存失败', 'danger')
    } finally {
      setBusy(false)
    }
  }

  if (!bundle) {
    return (
      <div style={{ padding: 24, textAlign: 'center', fontSize: 12.5, color: error ? 'var(--fc-danger)' : 'var(--fc-text-secondary)' }}>
        {error || '正在读取安全设置…'}
      </div>
    )
  }

  const hasSwitchLoadFailure =
    bundle.privacyLoaded === false ||
    bundle.sanitizeLoaded === false ||
    bundle.corsLoaded === false ||
    bundle.quotaApiLoaded === false

  return (
    <>
      {hasSwitchLoadFailure ? (
        <div
          style={{
            margin: '0 16px 12px',
            padding: '10px 12px',
            borderRadius: 12,
            border: '1px solid var(--fc-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            fontSize: 12.5,
            color: 'var(--fc-danger)',
          }}
        >
          <span>部分安全开关读取失败，已暂时锁定以免覆盖原配置</span>
          <button
            type='button'
            className='fc-btn is-tonal is-sm is-pill'
            onClick={() => setReloadNonce(n => n + 1)}
          >
            重试
          </button>
        </div>
      ) : null}
      <ListGroup>
      <ListItem
        icon='shield'
        iconTone='blue'
        title='隐私脱敏'
        subtitle='转发前遮罩密钥、钱包与个人隐私并在响应时还原'
        trailing={<CommonSwitch checked={bundle.privacyEnabled} disabled={busy || bundle.privacyLoaded === false} onChange={next => void toggleCompat('privacy', 'privacyEnabled', next)} />}
      />
      <ListItem
        icon='shield'
        iconTone='violet'
        title='随机隐藏占位符类型'
        subtitle='隐私更强但会降低提示词缓存命中率'
        trailing={<CommonSwitch checked={bundle.privacyEphemeral} disabled={busy || bundle.privacyLoaded === false} onChange={next => void toggleEphemeral(next)} />}
      />
      <ListItem
        icon='sliders'
        iconTone='blue'
        title='关键词替换'
        subtitle='按词表替换或删除出站请求中的指定文本'
        trailing={<CommonSwitch checked={bundle.sanitize} disabled={busy || bundle.sanitizeLoaded === false} onChange={next => void toggleCompat('sanitize', 'sanitize', next)} />}
      />
      <SubEntry icon='edit' tone='violet' title='关键词替换词表与规则' subtitle='编辑替换词表、匹配方式与作用提供商范围' onClick={() => setPage('sanitize-rules')} />
      <ListItem
        icon='globe'
        iconTone='green'
        title='允许浏览器跨域 (CORS)'
        subtitle='允许外部网页前端直连网关 /v1 接口'
        trailing={<CommonSwitch checked={bundle.corsEnabled} disabled={busy || bundle.corsLoaded === false} onChange={next => void toggleCompat('cors', 'corsEnabled', next)} />}
      />
      <ListItem
        icon='database'
        iconTone='amber'
        title='额度快照只读接口'
        subtitle='允许网关 Key 只读查询缓存额度（/v1/quota）'
        trailing={<CommonSwitch checked={bundle.quotaApiEnabled} disabled={busy || bundle.quotaApiLoaded === false} onChange={next => void toggleCompat('quota-api', 'quotaApiEnabled', next)} />}
      />
      </ListGroup>
    </>
  )
}

function DataOverview({ setPage }: { setPage: (p: string) => void }) {
  const [storage, setStorage] = useState<StorageSummary | null>(null)
  const [compacting, setCompacting] = useState(false)

  useEffect(() => {
    fetchStorageInfo().then(setStorage).catch(() => {})
  }, [])

  const compact = async () => {
    if (compacting) return
    setCompacting(true)
    try {
      await compactRequestsDb()
      store.toast('数据库压缩整理完成', 'success')
      const fresh = await fetchStorageInfo().catch(() => null)
      if (fresh) setStorage(fresh)
    } catch (e) {
      store.toast(e instanceof Error ? e.message : '压缩失败', 'danger')
    } finally {
      setCompacting(false)
    }
  }

  return (
    <>
      <ListGroup>
        <SubEntry icon='database' tone='blue' title='整库备份与恢复' subtitle='导出加密 .a2ab 备份 / 从备份恢复' onClick={() => setPage('backup')} />
        <SubEntry icon='refresh' tone='green' title='云同步' subtitle='WebDAV / S3 自动同步与远端快照恢复' onClick={() => setPage('cloud-sync')} />
        <SubEntry icon='clock' tone='amber' title='数据保留与日志记录' subtitle='日志开关与自动清理上限' onClick={() => setPage('retention')} />
        <LegacyJump icon='activity' tone='green' title='请求日志' subtitle='查看每次模型调用的状态码、耗时与 Token' kind='requests' />
        <LegacyJump icon='terminal' tone='blue' title='运行日志' subtitle='查看网关系统事件与调试日志' kind='logs' />
      </ListGroup>
      <SectionHeader title='数据库存储' />
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 600 }}>
              {storage?.database?.bytes ? formatBytes(storage.database.bytes) : '读取中…'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)', marginTop: 2 }}>
              {storage?.database?.requests !== undefined ? `已记录 ${formatNumber(storage.database.requests)} 条请求` : '数据库占用与碎片整理'}
            </div>
          </div>
          <button type='button' className='fc-btn is-tonal is-sm is-pill' disabled={compacting} onClick={() => void compact()}>
            {compacting ? '整理中…' : '压缩整理'}
          </button>
        </div>
      </CommonCard>
    </>
  )
}

function NavigationOverview({ goBack }: { goBack: () => void }) {
  const { navTabs, packaged } = useStore()
  return (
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
            onClick={() => {
              goBack()
              store.setTab(id)
            }}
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
      {!packaged ? (
        <ListItem
          icon='monitor'
          title={t('切换到桌面版网页')}
          subtitle={t('在电脑版完整管理界面中打开当前网关')}
          chevron
          onClick={() => {
            const w = window.innerWidth || document.documentElement.clientWidth || 0
            const h = window.innerHeight || document.documentElement.clientHeight || 0
            const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches)
            const narrowNow = (w > 0 && w <= 767) || (coarse && h > 0 && h <= 500)
            try { sessionStorage.removeItem('agent2api.autoMobile') } catch { /* ignore */ }
            if (narrowNow) {
              try { localStorage.setItem('agent2api.uiView', 'desktop') } catch { /* ignore */ }
              window.location.href = '/?view=desktop'
            } else {
              try { localStorage.removeItem('agent2api.uiView') } catch { /* ignore */ }
              window.location.href = '/'
            }
          }}
        />
      ) : null}
    </ListGroup>
  )
}

function SystemOverview() {
  const { session, server } = useStore()
  const [storage, setStorage] = useState<StorageSummary | null>(null)
  const [gwVersion, setGwVersion] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    fetchStorageInfo().then(setStorage).catch(() => {})
    if (server?.base) {
      probe(server.base).then(res => setGwVersion(res.version || '')).catch(() => {})
    }
  }, [server?.base])

  const isLocal = localGatewayAvailable() && server?.id === LOCAL_SERVER_ID
  const infoText = [
    `App 版本：${APP_VERSION}`,
    `网关版本：${gwVersion || '未知'}`,
    `网关地址：${server?.base || '未连接'}`,
    `运行模式：${isLocal ? 'Android 本机网关' : '远程网关管理'}`,
    `账号数量：${session?.accounts?.total ?? '-'}`,
    `数据库大小：${storage?.database?.bytes ? formatBytes(storage.database.bytes) : '-'}`,
    `请求日志：${storage?.database?.requests ?? '-'}`,
  ].join('\n')

  const copyInfo = async () => {
    try {
      await navigator.clipboard.writeText(infoText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      store.toast('版本信息已复制', 'success')
    } catch {
      store.toast('复制失败，请手动长按选择文本', 'danger')
    }
  }

  return (
    <CommonCard>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {[
          ['App 版本', `v${APP_VERSION}`],
          ['网关版本', gwVersion ? `v${gwVersion}` : '未知'],
          ['网关地址', server?.base || '未配置'],
          ['运行模式', isLocal ? 'Android 本机网关' : '远程服务器'],
          ['账号数量', String(session?.accounts?.total ?? '-')],
          ['数据库大小', storage?.database?.bytes ? formatBytes(storage.database.bytes) : '-'],
          ['请求日志', storage?.database?.requests !== undefined ? `${formatNumber(storage.database.requests)} 条` : '-'],
        ].map(([k, v]) => (
          <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
            <span style={{ color: 'var(--fc-text-secondary)' }}>{k}</span>
            <span className='fc-mono' style={{ textAlign: 'right', wordBreak: 'break-all' }}>{v}</span>
          </div>
        ))}
      </div>
      <button type='button' className='fc-btn is-tonal is-pill' style={{ width: '100%' }} onClick={() => void copyInfo()}>
        {copied ? '已复制' : '复制版本与诊断信息'}
      </button>
    </CommonCard>
  )
}

function AboutOverview() {
  const { mobileUpdate } = useStore()
  const hasUpdate = mobileUpdate?.hasUpdate === true
  const [feedbackKind, setFeedbackKind] = useState<'bug' | 'feature' | null>(null)
  return (
    <>
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>Agent2API 本地网关</div>
            <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)', marginTop: 2 }}>当前版本 v{APP_VERSION}</div>
          </div>
          <TonalChip tone={hasUpdate ? 'primary' : 'success'}>{hasUpdate ? `可更新 ${mobileUpdate?.latestVersion || ''}` : '已是最新'}</TonalChip>
        </div>
      </CommonCard>
      <ListGroup>
        <LegacyJump icon='bolt' tone='blue' title='应用更新与下载通道' subtitle='检查更新、更新日志与镜像下载设置' kind='app-update' />
        <LegacyJump icon='cube' tone='green' title='插件批量更新与自动更新' subtitle='统一检查并更新插件，配置自动更新' kind='plugin-updates' />
        <ListItem title='问题反馈' subtitle='反馈问题或异常到本仓库 Issues' chevron onClick={() => setFeedbackKind('bug')} />
        <ListItem title='功能建议' subtitle='提交新功能想法到本仓库 Issues' chevron onClick={() => setFeedbackKind('feature')} />
      </ListGroup>
      {feedbackKind ? <FeedbackSheet kind={feedbackKind} onClose={() => setFeedbackKind(null)} /> : null}
    </>
  )
}
