import { useEffect, useState } from 'react'
import { compactRequestsDb, fetchGatewayConfig, fetchStorageInfo, saveGatewayConfig, type StorageSummary } from '../core/api'
import { logout } from '../core/auth'
import { probe } from '../core/client'
import { formatBytes, formatNumber } from '../core/format'
import { localeOptions, rawLocale, t } from '../core/i18n'
import { baseLabel, LOCAL_SERVER_ID, localGatewayAvailable } from '../core/servers'
import { store, useStore } from '../core/store'
import { APP_VERSION } from '../core/updater'
import {
  CommonScaffold,
  CommonSwitch,
  getTabMeta,
  ListGroup,
  ListItem,
  SectionHeader,
  TAB_CATALOG,
  TonalChip,
} from '../ui/components'
import { LocalGatewayRows } from './LocalGatewayRows'

/**
 * 设置页只做「导航 + 摘要」：
 *   · 网关：本机网关 / 网关服务器 / 后台运行，一行看清状态，详情进 Sheet；
 *   · 功能与导航：更多功能（收进网格 Sheet）与底部导航自定义；
 *   · 外观与偏好：主题 / 语言 / 数据单位进 Sheet；
 *   · 运行与通知、日志与数据、账号与安全、应用更新按用途分区。
 * 具体控制项都放在对应的 Sheet 里，避免设置页堆满开关与按钮。
 */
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
  const hiddenTabs = TAB_CATALOG.filter(item => !navTabs.includes(item.id))
  const hiddenSummary = hiddenTabs.map(item => t(item.label)).join(' · ')
  const navSummary = navTabs.map(id => t(getTabMeta(id).label)).join(' · ')
  const currentLocale = rawLocale()
  const localeLabel =
    currentLocale === 'auto'
      ? t('跟随系统')
      : localeOptions().find(o => o.code === currentLocale)?.label || t('跟随系统')
  const themeLabel = theme === 'system' ? t('跟随系统') : theme === 'light' ? t('浅色') : t('深色')
  const unitsLabel = unitsPref === 'auto' ? t('跟随设置') : unitsPref === 'zh' ? '万 / 亿' : 'k / M / B'
  const appearanceSummary = `${themeLabel} · ${localeLabel} · ${unitsLabel}`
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
        {localGateway && (servers.length > 1 || server?.id !== LOCAL_SERVER_ID) ? (
          <ListItem
            icon='globe'
            iconTone='blue'
            title='网关服务器'
            subtitle={`已存 ${servers.length} 台 · 当前 ${server?.name || (server?.base ? baseLabel(server.base) : '')}`}
            chevron
            onClick={() => store.openSheet({ kind: 'servers' })}
          />
        ) : null}
      </ListGroup>

      <SectionHeader title='功能与导航' />
      <ListGroup>
        {hiddenTabs.length > 0 ? (
          <ListItem
            icon='spark'
            iconTone='amber'
            title='更多功能'
            subtitle={hiddenSummary}
            chevron
            onClick={() => store.openSheet({ kind: 'all-features' })}
          />
        ) : null}
        <ListItem
          icon='sliders'
          iconTone='violet'
          title={t('自定义底部导航栏')}
          subtitle={navSummary}
          chevron
          onClick={() => store.openSheet({ kind: 'nav-customizer' })}
        />
      </ListGroup>

      <SectionHeader title='外观与偏好' />
      <ListGroup>
        <ListItem
          icon='moon'
          iconTone='violet'
          title='主题、语言与数据单位'
          subtitle={appearanceSummary}
          chevron
          onClick={() => store.openSheet({ kind: 'appearance' })}
        />
      </ListGroup>

      <SectionHeader title='运行与通知' />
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
          icon='bell'
          iconTone='rose'
          title='系统通知'
          subtitle='登录与签到提醒（Webhook / Telegram / Bark）'
          chevron
          onClick={() => store.openSheet({ kind: 'notifications' })}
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

      <SectionHeader title='日志与数据' />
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

      <SectionHeader title='账号与安全' />
      <ListGroup>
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

      <SectionHeader title='应用' />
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

      <div className='fc-settings-footer'>
        {`Agent2API${localGateway ? ' 本地网关' : ''} · v${APP_VERSION}`}
      </div>
    </CommonScaffold>
  )
}
