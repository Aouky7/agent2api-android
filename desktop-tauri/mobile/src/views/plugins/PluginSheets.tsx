import { useEffect, useMemo, useState } from 'react'
import { resolveUrl } from '../../core/client'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import {
  addPluginSource,
  confirmThirdParty,
  fetchPluginSettings,
  fetchPluginPermissions,
  importTaskScript,
  installPluginPack,
  parseTaskScript,
  prepareThirdParty,
  previewPluginPack,
  savePluginSettings,
  savePluginPermissions,
  type AccountOriginPermission,
  type CollectorPack,
  type PluginInstallResult,
  type PluginPack,
  type PluginSettings,
  type PluginUpdate,
  type TaskPlugin,
} from '../../core/api-plugins'
import { BottomSheet, CommonSwitch, SegmentedControl, TonalChip } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'

export type BusyState = { label: string; percent?: number | null } | null

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

export function sourceLabel(pack: PluginPack): string {
  const source = pack.source || {}
  switch (source.kind) {
    case 'official': return t('官方')
    case 'community_wasm': return t('Agent2API 社区')
    case 'custom_source': return source.source_name ? t('自定义源 · {name}', { name: source.source_name }) : t('自定义源')
    case 'github_repo': return t('GitHub 仓库')
    case 'local': return t('本地导入')
    default: return t('未知来源')
  }
}

export function pluginIcon(pack: { icon?: string | null; name?: string | null; id?: string }, size = 36) {
  const label = String(pack.name || pack.id || '?').slice(0, 1).toUpperCase()
  if (pack.icon) {
    return (
      <span className='fc-plugin-icon' style={{ width: size, height: size }}>
        <img src={pack.icon.startsWith('/') ? resolveUrl(pack.icon) : pack.icon} alt='' />
      </span>
    )
  }
  return (
    <span className='fc-plugin-icon is-letter' style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
      {label}
    </span>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className='fc-plugin-kv'>
      <span className='fc-plugin-kv-label'>{label}</span>
      <span className='fc-plugin-kv-value'>{children}</span>
    </div>
  )
}

/* ─── 提供商插件详情 ─────────────────────────────────────── */

export function PluginPackDetailSheet({
  pack,
  update,
  busy,
  onClose,
  onToggle,
  onUpdate,
  onUninstall,
  onReload,
  onProviderToggle,
}: {
  pack: PluginPack
  update?: PluginUpdate | null
  busy: BusyState
  onClose: () => void
  onToggle: (enabled: boolean) => void
  onUpdate: () => void
  onUninstall: () => void
  onReload: () => void
  onProviderToggle: (provider: string, enabled: boolean) => void
}) {
  const phase = pack.startup?.phase || ''
  const failed = phase === 'failed' || phase === 'timeout'
  const disabled = Boolean(busy)
  const providers = pack.providers || []
  const [origins, setOrigins] = useState<AccountOriginPermission[]>([])
  const [originBusy, setOriginBusy] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetchPluginPermissions(pack.id, controller.signal)
      .then(data => {
        if (!controller.signal.aborted) {
          setOrigins((data?.accountOrigins || []).filter(row => row.pack === pack.id))
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setOrigins([])
      })
    return () => controller.abort()
  }, [pack.id])

  const toggleOrigin = async (row: AccountOriginPermission, authorized: boolean) => {
    if (originBusy) return
    setOriginBusy(row.provider)
    try {
      const saved = await savePluginPermissions({
        pack: pack.id,
        provider: row.provider,
        callerDigest: String(row.callerDigest || ''),
        declarationDigest: String(row.declarationDigest || ''),
        authorized,
        confirmed: true,
      })
      setOrigins((saved?.accountOrigins || []).filter(item => item.pack === pack.id))
      store.toast(authorized ? t('已授权账号来源访问') : t('已撤销账号来源访问'), 'success')
    } catch (cause) {
      store.toast(errorText(cause), 'danger')
    } finally {
      setOriginBusy('')
    }
  }

  return (
    <BottomSheet
      open
      title={pack.name || pack.id}
      onClose={onClose}
      footer={
        <>
          {update?.available ? (
            <button type='button' className='fc-btn is-primary' style={{ flex: 1 }} disabled={disabled} onClick={onUpdate}>
              {t('更新到 {version}', { version: update.latest || '' })}
            </button>
          ) : null}
          <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={disabled} onClick={onReload}>
            {t('重载')}
          </button>
          <button type='button' className='fc-btn is-danger' style={{ flex: 1 }} disabled={disabled} onClick={onUninstall}>
            {t('卸载')}
          </button>
        </>
      }
    >
      <div className='fc-plugin-detail-head'>
        {pluginIcon(pack, 48)}
        <div className='fc-plugin-detail-title'>
          <strong>{pack.name || pack.id}</strong>
          <span>{t('版本 {version}', { version: pack.version || '—' })}</span>
        </div>
      </div>

      {pack.description ? <p className='fc-plugin-desc'>{pack.description}</p> : null}

      <div className='fc-plugin-chips'>
        <TonalChip tone={pack.enabled ? 'success' : 'neutral'}>{pack.enabled ? t('已启用') : t('已停用')}</TonalChip>
        <TonalChip tone={pack.signed ? 'primary' : 'neutral'}>{pack.signed ? t('已签名') : t('未签名')}</TonalChip>
        {failed ? <TonalChip tone='danger'>{t('启动异常')}</TonalChip> : null}
        {update?.available ? <TonalChip tone='warning'>{t('可更新')}</TonalChip> : null}
      </div>

      <div className='fc-plugin-kv-list'>
        <Row label={t('标识')}>{pack.id}</Row>
        <Row label={t('来源')}>{sourceLabel(pack)}</Row>
        {pack.installedAt ? <Row label={t('安装时间')}>{new Date(pack.installedAt).toLocaleString()}</Row> : null}
        {pack.homepage ? (
          <Row label={t('主页')}>
            <a href={pack.homepage} target='_blank' rel='noreferrer'>{pack.homepage}</a>
          </Row>
        ) : null}
      </div>

      {pack.startup?.error || pack.unavailableReason || pack.compatibilityError ? (
        <div className='fc-plugin-error'>{pack.startup?.error || pack.unavailableReason || pack.compatibilityError}</div>
      ) : null}

      {providers.length ? (
        <div className='fc-plugin-section'>
          <div className='fc-plugin-section-title'>{t('提供商')}</div>
          <div className='fc-plugin-provider-list'>
            {providers.map(provider => (
              <div key={provider.id || provider.label || ''} className='fc-plugin-provider-row'>
                <div className='fc-plugin-provider-name'>
                  <strong>{provider.label || provider.id}</strong>
                  <span>
                    {provider.loaded ? t('已加载') : t('未加载')}
                    {provider.overridden_by ? t(' · 被 {pack} 接管', { pack: provider.overridden_by }) : ''}
                  </span>
                </div>
                <CommonSwitch
                  checked={provider.enabled !== false}
                  disabled={disabled}
                  onChange={next => onProviderToggle(String(provider.id || ''), next)}
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {(pack.wasmOrigins?.length || pack.wasmRequires?.length) ? (
        <div className='fc-plugin-section'>
          <div className='fc-plugin-section-title'>{t('权限')}</div>
          {pack.wasmOrigins?.length ? (
            <div className='fc-plugin-perm'>
              <span>{t('联网域名')}</span>
              <div className='fc-plugin-perm-list'>
                {pack.wasmOrigins.map(origin => <code key={origin}>{origin}</code>)}
              </div>
            </div>
          ) : null}
          {pack.wasmRequires?.length ? (
            <div className='fc-plugin-perm'>
              <span>{t('沙箱能力')}</span>
              <div className='fc-plugin-perm-list'>
                {pack.wasmRequires.map(cap => <code key={cap}>{cap}</code>)}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {origins.length ? (
        <div className='fc-plugin-section'>
          <div className='fc-plugin-section-title'>{t('账号来源访问授权')}</div>
          <div className='fc-plugin-provider-list'>
            {origins.map(row => (
              <div key={row.provider} className='fc-plugin-provider-row'>
                <div className='fc-plugin-provider-name'>
                  <strong>{row.provider}</strong>
                  <span>
                    {row.hostSuffix || row.basePath || t('插件账号来源')}
                    {row.authorized ? t(' · 已授权') : t(' · 未授权')}
                    {row.available === false ? t(' · 插件未就绪') : ''}
                  </span>
                </div>
                <CommonSwitch
                  checked={Boolean(row.authorized)}
                  disabled={Boolean(busy) || Boolean(originBusy) || row.available === false}
                  onChange={next => void toggleOrigin(row, next)}
                />
              </div>
            ))}
          </div>
          <div className='fc-plugin-note'>
            {t('授权后插件可以访问该提供商的账号来源地址；插件更新或声明变化后授权会自动失效。')}
          </div>
        </div>
      ) : null}
    </BottomSheet>
  )
}

/* ─── 定时任务插件详情 ───────────────────────────────────── */

export function TaskPluginDetailSheet({
  plugin,
  busy,
  onClose,
  onToggle,
  onDelete,
  onOpenScheduled,
}: {
  plugin: TaskPlugin
  busy: BusyState
  onClose: () => void
  onToggle: (enabled: boolean) => void
  onDelete: () => void
  onOpenScheduled: () => void
}) {
  const disabled = Boolean(busy)
  return (
    <BottomSheet
      open
      title={plugin.name || plugin.id}
      onClose={onClose}
      footer={
        <>
          <button type='button' className='fc-btn is-primary' style={{ flex: 1 }} onClick={onOpenScheduled}>
            {t('去定时任务使用')}
          </button>
          <button type='button' className='fc-btn is-danger' style={{ flex: 1 }} disabled={disabled} onClick={onDelete}>
            {t('删除插件')}
          </button>
        </>
      }
    >
      <div className='fc-plugin-detail-head'>
        {pluginIcon({ icon: plugin.icon || null, name: plugin.name, id: plugin.id }, 48)}
        <div className='fc-plugin-detail-title'>
          <strong>{plugin.name || plugin.id}</strong>
          <span>{t('版本 {version}', { version: plugin.version || '—' })}</span>
        </div>
      </div>
      {plugin.description ? <p className='fc-plugin-desc'>{plugin.description}</p> : null}
      <div className='fc-plugin-chips'>
        <TonalChip tone={plugin.enabled ? 'success' : 'neutral'}>{plugin.enabled ? t('已启用') : t('已停用')}</TonalChip>
        <TonalChip tone={plugin.signed ? 'primary' : 'neutral'}>{plugin.signed ? t('已签名') : t('未签名')}</TonalChip>
      </div>
      <div className='fc-plugin-kv-list'>
        <Row label={t('标识')}>{plugin.id}</Row>
        <Row label={t('来源')}>{plugin.source === 'official' ? t('官方') : plugin.source === 'local' ? t('本地') : t('第三方')}</Row>
        <Row label={t('默认计划')}>{plugin.defaultCron || '—'}</Row>
        <Row label={t('超时')}>{t('{n} 秒', { n: plugin.defaultTimeout || 60 })}</Row>
      </div>
      {plugin.domains?.length ? (
        <div className='fc-plugin-section'>
          <div className='fc-plugin-section-title'>{t('联网域名')}</div>
          <div className='fc-plugin-perm-list'>
            {plugin.domains.map(domain => <code key={domain}>{domain}</code>)}
          </div>
        </div>
      ) : null}
      <div className='fc-plugin-switch-row'>
        <span>{t('启用插件')}</span>
        <CommonSwitch checked={plugin.enabled} disabled={disabled} onChange={onToggle} />
      </div>
    </BottomSheet>
  )
}

/* ─── 用量采集插件详情 ───────────────────────────────────── */

export function CollectorDetailSheet({
  pack,
  busy,
  onClose,
  onToggle,
  onUninstall,
}: {
  pack: CollectorPack
  busy: BusyState
  onClose: () => void
  onToggle: (enabled: boolean) => void
  onUninstall: () => void
}) {
  const disabled = Boolean(busy)
  return (
    <BottomSheet
      open
      title={pack.name || pack.id}
      onClose={onClose}
      footer={
        <button type='button' className='fc-btn is-danger' style={{ flex: 1 }} disabled={disabled} onClick={onUninstall}>
          {t('卸载')}
        </button>
      }
    >
      <div className='fc-plugin-detail-head'>
        {pluginIcon({ icon: pack.iconUrl || null, name: pack.name, id: pack.id }, 48)}
        <div className='fc-plugin-detail-title'>
          <strong>{pack.name || pack.id}</strong>
          <span>{t('版本 {version}', { version: pack.version || '—' })}</span>
        </div>
      </div>
      {pack.description ? <p className='fc-plugin-desc'>{pack.description}</p> : null}
      <div className='fc-plugin-chips'>
        <TonalChip tone={pack.enabled ? 'success' : 'neutral'}>{pack.enabled ? t('已启用') : t('已停用')}</TonalChip>
        <TonalChip tone={pack.signed ? 'primary' : 'neutral'}>{pack.signed ? t('已签名') : t('未签名')}</TonalChip>
      </div>
      <div className='fc-plugin-kv-list'>
        <Row label={t('标识')}>{pack.id}</Row>
        {pack.pathHint ? <Row label={t('读取目录')}>{pack.pathHint}</Row> : null}
        {typeof pack.requests === 'number' ? <Row label={t('已采集请求')}>{pack.requests}</Row> : null}
      </div>
      {pack.pathNote ? <div className='fc-plugin-note'>{pack.pathNote}</div> : null}
      <div className='fc-plugin-switch-row'>
        <span>{t('启用插件')}</span>
        <CommonSwitch checked={pack.enabled !== false} disabled={disabled} onChange={onToggle} />
      </div>
    </BottomSheet>
  )
}

/* ─── 通用确认 ───────────────────────────────────────────── */

export function ConfirmSheet({
  title,
  message,
  confirmLabel,
  busy,
  onConfirm,
  onClose,
}: {
  title: string
  message: string
  confirmLabel: string
  busy: BusyState
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <BottomSheet
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={Boolean(busy)} onClick={onClose}>
            {t('取消')}
          </button>
          <button type='button' className='fc-btn is-danger' style={{ flex: 1 }} disabled={Boolean(busy)} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className='fc-plugin-desc'>{message}</p>
    </BottomSheet>
  )
}

/* ─── 安装插件 ───────────────────────────────────────────── */

type InstallPreview =
  | { kind: 'task_script'; id: string; name: string; version: string; description?: string; domains?: string[]; declaresNotify?: boolean; signed?: boolean; origins?: string[]; requires?: string[]; rawScript: string }
  | { kind: 'pack'; id: string; name: string; version: string; description?: string; signed?: boolean; origins?: string[]; requires?: string[]; packB64: string; sha256: string }
  | { kind: 'third_party'; token: string; sha256: string; id: string; name: string; version: string; description?: string; signed?: boolean; origins?: string[]; requires?: string[]; previousVersion?: string | null }
  | { kind: 'source'; id: string; name: string; url: string }

async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk) as unknown as number[])
  }
  return btoa(binary)
}

export function PluginInstallSheet({
  onClose,
  onInstalled,
  onThirdPartyOperation,
}: {
  onClose: () => void
  onInstalled: () => void
  onThirdPartyOperation: (operation: import('../../core/api-plugins').PluginOperation, label: string) => Promise<void>
}) {
  const [tab, setTab] = useState<'file' | 'url'>('file')
  const [preview, setPreview] = useState<InstallPreview | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const [sourceName, setSourceName] = useState('')

  const close = () => {
    if (busy) return
    onClose()
  }

  const handleFile = async (file: File) => {
    if (busy) return
    setError('')
    setPreview(null)
    setBusy(true)
    try {
      const lower = file.name.toLowerCase()
      if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.txt')) {
        if (file.size > 256 * 1024) throw new Error(t('定时任务脚本不能超过 256 KB'))
        const rawScript = await file.text()
        const parsed = await parseTaskScript(rawScript)
        const plugin = parsed?.plugin
        if (!plugin?.id) throw new Error(t('无法解析定时任务脚本声明'))
        setPreview({
          kind: 'task_script',
          id: plugin.id,
          name: plugin.name || plugin.id,
          version: plugin.version || '',
          description: plugin.description || '',
          domains: plugin.domains || [],
          declaresNotify: Boolean(plugin.declaresNotify),
          rawScript,
        })
        return
      }
      if (!lower.endsWith('.zip')) throw new Error(t('仅支持 .zip 插件包，或 .js / .mjs / .txt 定时任务脚本'))
      if (file.size > 96 * 1024 * 1024) throw new Error(t('插件包不能超过 96 MB'))
      const packB64 = await fileToBase64(file)
      const response = await previewPluginPack(packB64)
      const p = response?.preview
      if (!p?.id) throw new Error(t('无法读取插件包信息，请更新网关后重试'))
      setPreview({
        kind: 'pack',
        id: p.id,
        name: p.name || p.id,
        version: p.version || '',
        description: p.description || '',
        signed: p.signed,
        origins: p.origins,
        requires: p.requires,
        packB64,
        sha256: p.sha256 || '',
      })
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  const inspectUrl = async () => {
    const value = url.trim()
    if (!value || busy) return
    setError('')
    setPreview(null)
    setBusy(true)
    try {
      if (/\.json(\?.*)?$/i.test(value)) {
        setPreview({ kind: 'source', id: value, name: sourceName.trim() || t('自定义插件源'), url: value })
        return
      }
      const data = await prepareThirdParty({ sourceKind: 'github_repo', repository: value })
      const pack = data?.pack
      if (!data?.token || !pack?.sha256) throw new Error(t('无法读取插件仓库信息'))
      setPreview({
        kind: 'third_party',
        token: data.token,
        sha256: pack.sha256,
        id: pack.id || '',
        name: pack.name || pack.id || value,
        version: pack.version || '',
        description: pack.description || '',
        signed: pack.signed,
        origins: pack.origins,
        requires: pack.requires,
        previousVersion: pack.previousVersion,
      })
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  const confirmInstall = async () => {
    if (!preview || busy) return
    setError('')
    setBusy(true)
    try {
      if (preview.kind === 'task_script') {
        await importTaskScript(preview.rawScript)
        store.toast(t('定时任务插件已安装'), 'success')
        onInstalled()
        onClose()
        return
      }
      if (preview.kind === 'source') {
        const res = await addPluginSource(preview.name, preview.url)
        if (res?.refreshError) store.toast(t('插件源已添加，但首次拉取失败：{error}', { error: res.refreshError }), 'danger')
        else store.toast(t('插件源已添加'), 'success')
        onInstalled()
        onClose()
        return
      }
      if (preview.kind === 'third_party') {
        const result = await confirmThirdParty(preview.token, preview.sha256)
        if (result.kind === 'task_script') {
          store.toast(t('定时任务插件已安装'), 'success')
          onInstalled()
          onClose()
          return
        }
        if (result.kind === 'local_collector') {
          store.toast(t('用量采集插件已安装'), 'success')
          onInstalled()
          onClose()
          return
        }
        if (result.operation) {
          onClose()
          await onThirdPartyOperation(result.operation, preview.name)
          return
        }
        store.toast(t('安装结果尚未确认，请刷新插件状态'), 'danger')
        onInstalled()
        onClose()
        return
      }
      // pack
      const result: PluginInstallResult = await installPluginPack(preview.packB64, {
        id: preview.id,
        version: preview.version,
        sha256: preview.sha256,
      })
      if ('taskPlugin' in result && result.kind === 'task_script') {
        store.toast(t('定时任务插件已安装'), 'success')
        onInstalled()
        onClose()
        return
      }
      if ('collectorPack' in result && result.kind === 'local_collector') {
        store.toast(t('用量采集插件已安装'), 'success')
        onInstalled()
        onClose()
        return
      }
      if ('operation' in result && result.operation) {
        onClose()
        await onThirdPartyOperation(result.operation, preview.name)
        return
      }
      store.toast(t('安装结果尚未确认，请刷新插件状态'), 'danger')
      onInstalled()
      onClose()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  const confirmLabel = useMemo(() => {
    if (!preview) return t('安装')
    if (preview.kind === 'source') return t('添加插件源')
    return t('确认安装')
  }, [preview])

  return (
    <BottomSheet
      open
      title={t('安装插件')}
      onClose={close}
      footer={
        preview ? (
          <>
            <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={busy} onClick={() => setPreview(null)}>
              {t('返回')}
            </button>
            <button type='button' className='fc-btn is-primary' style={{ flex: 1 }} disabled={busy} onClick={confirmInstall}>
              {busy ? t('正在处理…') : confirmLabel}
            </button>
          </>
        ) : (
          <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={busy} onClick={close}>
            {t('关闭')}
          </button>
        )
      }
    >
      {preview ? (
        <div className='fc-plugin-preview'>
          <div className='fc-plugin-detail-head'>
            {pluginIcon({ name: preview.name, id: preview.id }, 48)}
            <div className='fc-plugin-detail-title'>
              <strong>{preview.name}</strong>
              <span>
                {preview.kind === 'source'
                  ? t('自定义插件源')
                  : t('版本 {version}', { version: preview.version || '—' })}
              </span>
            </div>
          </div>
          {preview.kind !== 'source' && preview.description ? (
            <p className='fc-plugin-desc'>{preview.description}</p>
          ) : null}
          {preview.kind === 'source' ? (
            <p className='fc-plugin-desc'>{preview.url}</p>
          ) : null}
          {preview.kind !== 'source' ? (
            <div className='fc-plugin-chips'>
              <TonalChip tone={preview.signed ? 'primary' : 'warning'}>
                {preview.signed ? t('已签名') : t('未签名')}
              </TonalChip>
              {preview.kind === 'task_script' ? <TonalChip tone='primary'>{t('定时任务插件')}</TonalChip> : null}
              {preview.kind === 'third_party' && preview.previousVersion ? (
                <TonalChip tone='warning'>{t('更新 {from} → {to}', { from: preview.previousVersion, to: preview.version })}</TonalChip>
              ) : null}
            </div>
          ) : null}
          {preview.kind !== 'source' && preview.origins?.length ? (
            <div className='fc-plugin-perm'>
              <span>{t('联网域名')}</span>
              <div className='fc-plugin-perm-list'>
                {preview.origins.map(origin => <code key={origin}>{origin}</code>)}
              </div>
            </div>
          ) : null}
          {preview.kind === 'task_script' && preview.domains?.length ? (
            <div className='fc-plugin-perm'>
              <span>{t('联网域名')}</span>
              <div className='fc-plugin-perm-list'>
                {preview.domains.map(domain => <code key={domain}>{domain}</code>)}
              </div>
            </div>
          ) : null}
          {preview.kind !== 'source' && preview.requires?.length ? (
            <div className='fc-plugin-perm'>
              <span>{t('沙箱能力')}</span>
              <div className='fc-plugin-perm-list'>
                {preview.requires.map(cap => <code key={cap}>{cap}</code>)}
              </div>
            </div>
          ) : null}
          {preview.kind !== 'source' && !preview.signed ? (
            <div className='fc-plugin-note'>{t('未签名插件来源不受官方校验，请确认信任后再安装。')}</div>
          ) : null}
        </div>
      ) : (
        <>
          <SegmentedControl
            options={[
              { id: 'file', label: t('本地文件') },
              { id: 'url', label: t('在线地址') },
            ]}
            value={tab}
            onChange={next => {
              setTab(next)
              setError('')
            }}
          />
          {tab === 'file' ? (
            <div className='fc-plugin-install-body'>
              <label className='fc-plugin-file-btn'>
                <GlyphIcon name='plus' size={16} />
                <span>{t('选择插件包（.zip）或定时任务脚本（.js）')}</span>
                <input
                  type='file'
                  accept='.zip,.js,.mjs,.txt'
                  onChange={event => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) void handleFile(file)
                  }}
                />
              </label>
              <p className='fc-plugin-note'>
                {t('支持提供商插件（WASM）、定时任务插件（QuickJS 脚本）与用量采集插件（WASM）。安装前会先解析包内容并展示权限。')}
              </p>
            </div>
          ) : (
            <div className='fc-plugin-install-body'>
              <input
                className='fc-input'
                type='url'
                inputMode='url'
                autoCapitalize='off'
                autoCorrect='off'
                placeholder='https://github.com/owner/repo'
                value={url}
                onChange={event => setUrl(event.target.value)}
              />
              {/\.json(\?.*)?$/i.test(url.trim()) ? (
                <input
                  className='fc-input'
                  type='text'
                  placeholder={t('插件源名称（可选）')}
                  value={sourceName}
                  onChange={event => setSourceName(event.target.value)}
                />
              ) : null}
              <button type='button' className='fc-btn' disabled={busy || !url.trim()} onClick={inspectUrl}>
                {busy ? t('正在解析…') : t('解析地址')}
              </button>
              <p className='fc-plugin-note'>
                {t('填 GitHub 仓库地址安装插件包；填插件源目录（.json）地址则添加为自定义插件源。')}
              </p>
            </div>
          )}
        </>
      )}
      {error ? <div className='fc-plugin-error'>{error}</div> : null}
      {busy && !preview ? <div className='fc-plugin-note'>{t('正在校验文件内容…')}</div> : null}
      {preview ? (
        <div className='fc-plugin-note'>
          {preview.kind === 'task_script' ? t('任务脚本会在内置沙箱中运行，仅能访问声明的域名。') : null}
          {preview.kind === 'source' ? t('添加后会在商店中展示该目录内的插件。') : null}
          {preview.kind === 'pack' ? t('安装包会先校验签名与内容，再安装到网关。') : null}
          {preview.kind === 'third_party' ? t('安装前会从仓库下载并校验插件包。') : null}
        </div>
      ) : null}
    </BottomSheet>
  )
}

/* ─── 插件更新设置 ───────────────────────────────────────── */

const INTERVALS = [15, 30, 60, 120, 360, 720, 1440]

export function PluginSettingsSheet({
  onClose,
  onSaved,
}: {
  onClose: () => void
  onSaved: () => void
}) {
  const [settings, setSettings] = useState<PluginSettings | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetchPluginSettings(controller.signal)
      .then(data => setSettings(data))
      .catch(cause => setError(errorText(cause)))
    return () => controller.abort()
  }, [])

  const patch = async (next: Partial<PluginSettings>) => {
    setError('')
    setBusy(true)
    try {
      const saved = await savePluginSettings(next)
      setSettings(previous => ({ ...(previous || {}), ...saved }))
      onSaved()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  const interval = Number(settings?.interval || 0)
  return (
    <BottomSheet
      open
      title={t('插件更新设置')}
      onClose={onClose}
      footer={
        <button type='button' className='fc-btn' style={{ flex: 1 }} onClick={onClose}>
          {t('关闭')}
        </button>
      }
    >
      {!settings ? (
        <div className='fc-plugin-note'>{error || t('正在加载…')}</div>
      ) : (
        <>
          <div className='fc-plugin-switch-row'>
            <div>
              <span>{t('自动检查更新')}</span>
              <small>{t('按下面的间隔检查插件仓库')}</small>
            </div>
            <CommonSwitch
              checked={settings.autoCheck !== false}
              disabled={busy}
              onChange={next => void patch({ autoCheck: next, checkMode: 'custom' })}
            />
          </div>
          <div className='fc-plugin-interval'>
            <span>{t('检查间隔')}</span>
            <div className='fc-plugin-interval-list'>
              {INTERVALS.map(minutes => (
                <button
                  key={minutes}
                  type='button'
                  className={`fc-stat-range-chip ${interval === minutes ? 'is-active' : ''}`}
                  disabled={busy || settings.autoCheck === false}
                  onClick={() => void patch({ interval: minutes, checkMode: 'custom' })}
                >
                  {minutes < 60 ? t('{n} 分钟', { n: minutes }) : t('{n} 小时', { n: Math.round(minutes / 60) })}
                </button>
              ))}
            </div>
          </div>
          <div className='fc-plugin-switch-row'>
            <div>
              <span>{t('自动更新插件')}</span>
              <small>{t('发现新版本后自动安装')}</small>
            </div>
            <CommonSwitch
              checked={settings.autoUpdate !== false}
              disabled={busy}
              onChange={next => void patch({ autoUpdate: next })}
            />
          </div>
          <div className='fc-plugin-switch-row'>
            <div>
              <span>{t('关注正式版通道')}</span>
              <small>{t('stable')}</small>
            </div>
            <CommonSwitch
              checked={settings.stable !== false}
              disabled={busy}
              onChange={next => void patch({ stable: next, channelMode: 'custom' })}
            />
          </div>
          <div className='fc-plugin-switch-row'>
            <div>
              <span>{t('关注 beta 通道')}</span>
              <small>{t('beta')}</small>
            </div>
            <CommonSwitch
              checked={settings.beta === true}
              disabled={busy}
              onChange={next => void patch({ beta: next, channelMode: 'custom' })}
            />
          </div>
          {error ? <div className='fc-plugin-error'>{error}</div> : null}
          <p className='fc-plugin-note'>
            {t('修改后立即保存。通道与检查计划默认跟随软件设置，改过之后按自定义执行。')}
          </p>
        </>
      )}
    </BottomSheet>
  )
}

/* ─── 商店插件详情 ───────────────────────────────────────── */

export type StoreItemDetail = {
  id: string
  name?: string
  version?: string | null
  description?: string | null
  icon?: string | null
  category?: string
  sourceKind?: string
  sourceName?: string | null
  homepage?: string | null
  repository?: string | null
  page?: string | null
  notes?: string | null
  origins?: string[]
  requires?: string[]
  domains?: string[]
  downloads?: number | null
  stars?: number | null
  requireSigned?: boolean
  prerelease?: boolean
  reason?: string | null
  error?: boolean
  providers?: Array<{ id?: string; label?: string }>
  publishedAt?: string | null
}

export function storeSourceText(item: StoreItemDetail): string {
  const kind = item.sourceKind || 'official'
  if (kind === 'community_wasm') return t('Agent2API 社区')
  if (kind === 'custom_source') {
    return item.sourceName ? t('自定义源 · {name}', { name: item.sourceName }) : t('自定义源')
  }
  if (kind === 'magpie' || kind.startsWith('magpie_')) return item.sourceName || t('Magpie')
  return t('官方')
}

export function storeCategoryText(item: StoreItemDetail): string {
  if (item.category === 'scheduled_task') return t('定时任务插件')
  if (item.category === 'local_collector') return t('用量采集插件')
  return t('提供商插件')
}

export function StoreItemDetailSheet({
  item,
  installed,
  busy,
  onClose,
  onInstall,
  onOpenInstalled,
}: {
  item: StoreItemDetail
  installed: boolean
  busy: BusyState
  onClose: () => void
  onInstall: () => void
  onOpenInstalled?: () => void
}) {
  const origins = item.origins || item.domains || []
  const blocked = item.error === true
  const link = (value?: string | null) => {
    if (!value) return null
    if (!/^https?:\/\//i.test(value)) return value
    return (
      <a href={value} target='_blank' rel='noreferrer'>{value}</a>
    )
  }
  return (
    <BottomSheet
      open
      title={item.name || item.id}
      onClose={onClose}
      footer={
        installed ? (
          onOpenInstalled ? (
            <button type='button' className='fc-btn is-primary' style={{ flex: 1 }} onClick={onOpenInstalled}>
              {t('查看已安装详情')}
            </button>
          ) : (
            <button type='button' className='fc-btn' style={{ flex: 1 }} onClick={onClose}>
              {t('关闭')}
            </button>
          )
        ) : (
          <>
            <button type='button' className='fc-btn' style={{ flex: 1 }} onClick={onClose}>
              {t('关闭')}
            </button>
            <button
              type='button'
              className='fc-btn is-primary'
              style={{ flex: 1 }}
              disabled={Boolean(busy) || blocked}
              onClick={onInstall}
            >
              {t('安装')}
            </button>
          </>
        )
      }
    >
      <div className='fc-plugin-detail-head'>
        {pluginIcon({ icon: item.icon || null, name: item.name, id: item.id }, 48)}
        <div className='fc-plugin-detail-title'>
          <strong>{item.name || item.id}</strong>
          <span>{t('版本 {version}', { version: item.version || '—' })}</span>
        </div>
      </div>

      {item.description ? <p className='fc-plugin-desc'>{item.description}</p> : null}

      <div className='fc-plugin-chips'>
        <TonalChip tone={item.sourceKind === 'official' || !item.sourceKind ? 'primary' : 'neutral'}>
          {storeSourceText(item)}
        </TonalChip>
        <TonalChip tone='neutral'>{storeCategoryText(item)}</TonalChip>
        {item.requireSigned ? <TonalChip tone='primary'>{t('需签名')}</TonalChip> : null}
        {item.prerelease ? <TonalChip tone='warning'>{t('预发布')}</TonalChip> : null}
        {installed ? <TonalChip tone='success'>{t('已安装')}</TonalChip> : null}
      </div>

      <div className='fc-plugin-kv-list'>
        <Row label={t('标识')}>{item.id}</Row>
        <Row label={t('分类')}>{storeCategoryText(item)}</Row>
        <Row label={t('来源')}>{storeSourceText(item)}</Row>
        {item.homepage ? <Row label={t('主页')}>{link(item.homepage)}</Row> : null}
        {item.repository ? <Row label={t('仓库')}>{link(item.repository)}</Row> : null}
        {item.page ? <Row label={t('发布说明')}>{link(item.page)}</Row> : null}
        {typeof item.downloads === 'number' ? <Row label={t('下载量')}>{item.downloads}</Row> : null}
        {typeof item.stars === 'number' ? <Row label={t('星标')}>{item.stars}</Row> : null}
        {item.publishedAt ? <Row label={t('发布时间')}>{item.publishedAt}</Row> : null}
        {item.providers?.length ? (
          <Row label={t('提供方')}>{item.providers.map(provider => provider.label || provider.id).filter(Boolean).join('、')}</Row>
        ) : null}
      </div>

      {origins.length ? (
        <div className='fc-plugin-perm'>
          <span>{t('联网域名')}</span>
          <div className='fc-plugin-perm-list'>
            {origins.map(origin => <code key={origin}>{origin}</code>)}
          </div>
        </div>
      ) : null}

      {item.requires?.length ? (
        <div className='fc-plugin-perm'>
          <span>{t('沙箱能力')}</span>
          <div className='fc-plugin-perm-list'>
            {item.requires.map(cap => <code key={cap}>{cap}</code>)}
          </div>
        </div>
      ) : null}

      {item.notes ? (
        <div className='fc-plugin-section'>
          <div className='fc-plugin-section-title'>{t('更新说明')}</div>
          <p className='fc-plugin-desc'>{item.notes}</p>
        </div>
      ) : null}

      {item.reason ? <div className='fc-plugin-note'>{item.reason}</div> : null}
      {blocked ? <div className='fc-plugin-error'>{t('该插件当前不可安装')}</div> : null}
    </BottomSheet>
  )
}
