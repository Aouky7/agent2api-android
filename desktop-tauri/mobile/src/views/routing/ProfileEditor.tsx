import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { setAccountEnabled, promoteAccount, saveRoutingConfig, type RouteSettings } from '../../core/api'
import {
  PRIORITY_OPTIONS,
  STICKY_OPTIONS,
  STRATEGY_OPTIONS,
  editableProfile,
  fetchRoutingWorkspace,
  normalizeProfileForSave,
  profileDraftError,
  saveRoutingProfile,
  strategyText,
  stickyText,
  type RouteAccountOrderMode,
  type RouteProfile,
  type RoutingWorkspace,
} from '../../core/api-routing-config'
import { providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import {
  CommonCard,
  CommonSwitch,
  EmptyBlock,
  ListGroup,
  ListItem,
  SearchField,
  SectionHeader,
  SegmentedControl,
  TonalChip,
} from '../../ui/components'
import { ProviderAvatar } from '../../ui/icons'
import { ConfirmSheet, InlinePicker } from '../models/shared'
import { DraftSaveBar, OrderButtons, QueuePreviewCard } from './shared'

type Props = {
  scope: string // '' = 全局默认，其余为模型名
  refreshToken?: number
  onDirtyChange?: (dirty: boolean) => void
  onSaved?: () => void
  onDeleted?: () => void
  onOpenSticky: (model?: string) => void
  onOpenParallel: () => void
  onOpenTimeout: () => void
}

const profileKey = (mode: 'inherit' | 'custom', profile: RouteProfile) =>
  JSON.stringify({ mode, profile: normalizeProfileForSave(profile) })

export function profileAccountName(account: { id: string; name?: string; nickname?: string; displayName?: string; email?: string }): string {
  return (account.name || account.displayName || account.nickname || account.email || account.id || '').trim() || account.id
}

export function accountIdsForProvider(workspace: RoutingWorkspace, provider: string): string[] {
  return workspace.accounts
    .filter(a => a.provider === provider)
    .sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0))
    .map(a => a.id)
}

export function ensureAccountOrderForProvider(workspace: RoutingWorkspace, profile: RouteProfile, provider: string): string[] {
  const allIds = accountIdsForProvider(workspace, provider)
  const existing = (profile.accountOrder?.[provider] || []).filter(id => allIds.includes(id))
  const liveOrder = workspace.sorting?.accountOrder?.[provider] || []
  const ranked = [...existing]
  for (const id of [...liveOrder, ...allIds]) {
    if (allIds.includes(id) && !ranked.includes(id)) ranked.push(id)
  }
  return ranked
}

function moveItem<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta
  if (target < 0 || target >= list.length) return list
  const next = [...list]
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  return next
}

function ensureProviderInProfile(workspace: RoutingWorkspace, profile: RouteProfile, provider: string): RouteProfile {
  const providers = profile.providers.includes(provider) ? [...profile.providers] : [...profile.providers, provider]
  const accountOrder = { ...(profile.accountOrder || {}), [provider]: ensureAccountOrderForProvider(workspace, profile, provider) }
  return { ...profile, providers, accountOrder }
}

const BUSY_POLICY_OPTIONS = [
  { value: 'switch', label: '立即切换空闲' },
  { value: 'queue_primary', label: '优先主力排队' },
]

export function ProfileEditor({
  scope,
  refreshToken = 0,
  onDirtyChange,
  onSaved,
  onDeleted,
  onOpenSticky,
  onOpenParallel,
  onOpenTimeout,
}: Props) {
  const isGlobal = scope === ''
  const [workspace, setWorkspace] = useState<RoutingWorkspace | null>(null)
  const [profile, setProfile] = useState<RouteProfile | null>(null)
  const [mode, setMode] = useState<'inherit' | 'custom'>('custom')
  const [baseline, setBaseline] = useState<{ mode: 'inherit' | 'custom'; profile: RouteProfile } | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<'reload' | 'remove' | null>(null)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [accountBusy, setAccountBusy] = useState<string>('')
  const [globalSettings, setGlobalSettings] = useState<RouteSettings | null>(null)
  const [globalParamBusy, setGlobalParamBusy] = useState(false)
  const [breakerDraft, setBreakerDraft] = useState({ threshold: '3', timeout: '60', success: '1' })

  const dirty = Boolean(profile && baseline && profileKey(mode, profile) !== profileKey(baseline.mode, baseline.profile))
  const dirtyRef = useRef(dirty)
  useEffect(() => {
    dirtyRef.current = dirty
  }, [dirty])

  const load = useCallback(async (options?: { keepDraft?: boolean }) => {
    setLoading(true)
    setError('')
    try {
      const ws = await fetchRoutingWorkspace(scope || undefined)
      if ('unchanged' in ws && ws.unchanged) return
      const full = ws as RoutingWorkspace
      if (!full.revision) throw new Error(t('路由配置版本不可用，请刷新网关后重试'))
      const keepDraft = Boolean(options?.keepDraft && dirtyRef.current)
      if (!keepDraft) {
        const base = editableProfile(full)
        if (isGlobal) {
          base.providerScope = 'all'
          base.disabledProviders = []
          base.excludedAccounts = []
        }
        const initialMode = !isGlobal && !full.customized ? 'inherit' : 'custom'
        setProfile(base)
        setMode(initialMode)
        setBaseline({ mode: initialMode, profile: base })
      }
      setWorkspace(full)
      setGlobalSettings({ ...full.settings })
      setBreakerDraft({
        threshold: String(full.settings.routingBreakerThreshold ?? 3),
        timeout: String(full.settings.routingBreakerTimeoutSeconds ?? 60),
        success: String(full.settings.routingBreakerSuccessThreshold ?? 1),
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('加载路由配置失败'))
    } finally {
      setLoading(false)
    }
  }, [isGlobal, scope])

  const prevLoadRef = useRef(load)
  useEffect(() => {
    if (prevLoadRef.current !== load) {
      prevLoadRef.current = load
      void load()
      return
    }
    void load({ keepDraft: true })
  }, [load, refreshToken])

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  const patchProfile = (mutate: (draft: RouteProfile) => RouteProfile) => {
    setProfile(current => (current ? normalizeProfileForSave(mutate({ ...current })) : current))
    setError('')
  }

  const patchGlobalSetting = async (patch: Partial<RouteSettings>) => {
    if (globalParamBusy) return
    setGlobalParamBusy(true)
    try {
      const next = await saveRoutingConfig(patch)
      setGlobalSettings(prev => ({ ...(prev || {}), ...patch, ...next }))
      setWorkspace(prev => (prev ? { ...prev, settings: { ...prev.settings, ...patch, ...next } } : prev))
      store.toast(t('参数已保存，下一个请求生效'), 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('保存失败'), 'danger')
    } finally {
      setGlobalParamBusy(false)
    }
  }

  const toggleAccountEnabled = async (id: string, enabled: boolean) => {
    if (accountBusy) return
    setAccountBusy(id)
    try {
      await setAccountEnabled(id, enabled)
      const fresh = await fetchRoutingWorkspace(scope || undefined)
      if (!('unchanged' in fresh)) {
        setWorkspace(fresh)
        // 保留未保存的 profile 草稿，只刷新账号列表与队列
      }
      store.toast(enabled ? t('账号已启用') : t('账号已停用'), 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('操作失败'), 'danger')
    } finally {
      setAccountBusy('')
    }
  }

  const handlePromote = async (id: string) => {
    if (accountBusy) return
    setAccountBusy(id)
    try {
      await promoteAccount(id)
      await load({ keepDraft: true })
      store.toast(t('已设为全局首选账号'), 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('操作失败'), 'danger')
    } finally {
      setAccountBusy('')
    }
  }

  const handleSave = async () => {
    if (!workspace || !profile || saving || !dirty) return
    if (mode === 'custom') {
      const toSave = isGlobal
        ? normalizeProfileForSave({ ...profile, providerScope: 'all', disabledProviders: [], excludedAccounts: [] })
        : normalizeProfileForSave(profile)
      const msg = isGlobal ? '' : profileDraftError(toSave)
      if (msg) {
        setError(msg)
        return
      }
      setSaving(true)
      setError('')
      try {
        const saved = await saveRoutingProfile({ model: scope || null, profile: toSave, revision: workspace.revision || '' })
        applyWorkspace(saved, 'custom')
        store.toast(t('路由配置已保存，仅影响后续选路'), 'success')
        onSaved?.()
      } catch (err) {
        setError(err instanceof Error ? err.message : t('保存路由配置失败'))
      } finally {
        setSaving(false)
      }
      return
    }
    // inherit 模式保存 = 删除模型独立配置
    setSaving(true)
    setError('')
    try {
      const saved = await saveRoutingProfile({ model: scope, profile: null, revision: workspace.revision || '' })
      applyWorkspace(saved, 'inherit')
      store.toast(t('已恢复跟随全局配置'), 'success')
      onSaved?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const applyWorkspace = (saved: RoutingWorkspace, nextMode: 'inherit' | 'custom') => {
    const nextProfile = editableProfile(saved)
    if (isGlobal) {
      nextProfile.providerScope = 'all'
      nextProfile.disabledProviders = []
      nextProfile.excludedAccounts = []
    }
    setWorkspace(saved)
    setProfile(nextProfile)
    setMode(nextMode)
    setBaseline({ mode: nextMode, profile: nextProfile })
    setGlobalSettings({ ...saved.settings })
  }

  const handleRemove = async () => {
    if (!workspace?.revision) return
    setSaving(true)
    try {
      const saved = await saveRoutingProfile({ model: scope, profile: null, revision: workspace.revision })
      applyWorkspace(saved, 'inherit')
      store.toast(t('已删除独立配置，改为跟随全局'), 'success')
      onSaved?.()
      setConfirm(null)
      onDeleted?.()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('删除失败'), 'danger')
    } finally {
      setSaving(false)
    }
  }

  const orderedProviders = useMemo(() => {
    if (!workspace || !profile) return []
    const map = new Map(workspace.providers.map(p => [p.id, p]))
    const ids: string[] = []
    for (const id of profile.providers) {
      if (!ids.includes(id) && (map.has(id) || workspace.accounts.some(a => a.provider === id))) ids.push(id)
    }
    for (const p of workspace.providers) if (!ids.includes(p.id)) ids.push(p.id)
    return ids
  }, [workspace, profile])

  if (loading && !workspace) return <EmptyBlock icon='route' title={t('正在读取路由配置…')} />
  if (!workspace || !profile) {
    return (
      <div>
        {error ? <div className='rt-error-box'>{error}</div> : null}
        <button type='button' className='fc-btn is-primary' style={{ width: '100%' }} onClick={() => void load()}>
          {t('重新读取')}
        </button>
      </div>
    )
  }

  const inherited = !isGlobal && mode === 'inherit'
  const effectiveProfile = inherited ? workspace.inheritedProfile || profile : profile
  const globalStrategy = workspace.globalSettings?.routingStrategy || workspace.settings.routingStrategy
  const globalSticky = workspace.globalSettings?.routingSticky || workspace.settings.routingSticky
  const globalBusyPolicy = workspace.globalSettings?.routingBusyPolicy || workspace.settings.routingBusyPolicy || 'switch'
  const globalPriority = workspace.globalSettings?.routingPriority || workspace.settings.routingPriority || 'sticky'

  const strategyOptions = isGlobal
    ? STRATEGY_OPTIONS
    : [{ value: '', label: `${t('跟随全局')}（${strategyText(globalStrategy)}）` }, ...STRATEGY_OPTIONS]
  const stickyOptions = isGlobal
    ? STICKY_OPTIONS
    : [{ value: '', label: `${t('跟随全局')}（${stickyText(globalSticky)}）` }, ...STICKY_OPTIONS]
  const priorityOptions = isGlobal
    ? PRIORITY_OPTIONS
    : [{ value: '', label: `${t('跟随全局')}（${globalPriority === 'consumption' ? t('消耗顺序优先') : t('会话粘滞优先')}）` }, ...PRIORITY_OPTIONS]

  const displayStrategy = inherited
    ? strategyText(workspace.inheritedProfile?.strategy || globalStrategy)
    : profile.strategy
      ? strategyText(profile.strategy)
      : strategyOptions[0]?.label || ''
  const displaySticky = inherited
    ? stickyText(workspace.inheritedProfile?.sticky || globalSticky)
    : profile.sticky
      ? stickyText(profile.sticky)
      : stickyOptions[0]?.label || ''
  const displayPriority = inherited
    ? priorityOptions.find(o => o.value === (workspace.inheritedProfile?.priority || globalPriority))?.label || ''
    : profile.priority
      ? priorityOptions.find(o => o.value === profile.priority)?.label || priorityOptions[0]?.label || ''
      : priorityOptions[0]?.label || ''

  const q = query.trim().toLowerCase()
  const labelOfProvider = (id: string) => workspace.providers.find(p => p.id === id)?.label || providerDisplayName(id)

  return (
    <div>
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, wordBreak: 'break-all' }}>{isGlobal ? t('全局默认规则') : scope}</div>
            <div className='rt-hint' style={{ marginTop: 4 }}>
              {isGlobal
                ? t('未单独配置的模型与所有新入口都沿用这里的规则')
                : t('只影响模型 {model} 的选路；策略或名单可独立于全局', { model: scope })}
            </div>
          </div>
          <TonalChip tone={inherited ? 'neutral' : 'primary'}>{isGlobal ? t('全局基础') : inherited ? t('跟随全局') : t('独立配置')}</TonalChip>
        </div>

        {!isGlobal ? (
          <div style={{ marginTop: 12 }}>
            <SegmentedControl<'inherit' | 'custom'>
              value={mode}
              onChange={next => {
                if (next === mode) return
                if (next === 'custom') {
                  setProfile(ensureCustomDefaults(workspace, profile))
                }
                setMode(next)
                setError('')
              }}
              options={[
                { id: 'inherit', label: t('跟随全局') },
                { id: 'custom', label: t('独立配置') },
              ]}
            />
          </div>
        ) : null}
      </CommonCard>

      {error ? (
        <div className='rt-error-box'>
          <div>{error}</div>
          <button type='button' className='rt-link-btn' style={{ marginTop: 4 }} onClick={() => setConfirm('reload')}>
            {t('重新读取最新配置（放弃未保存修改）')}
          </button>
        </div>
      ) : null}

      <SectionHeader title={t('策略与粘性')} />
      <CommonCard>
        {inherited ? (
          <div className='rt-kv-grid' style={{ marginTop: 0 }}>
            <div className='rt-kv-cell'>
              <div className='rt-kv-k'>{t('当前生效策略')}</div>
              <div className='rt-kv-v'>{displayStrategy}</div>
            </div>
            <div className='rt-kv-cell'>
              <div className='rt-kv-k'>{t('当前会话粘性')}</div>
              <div className='rt-kv-v'>{displaySticky}</div>
            </div>
            <div className='rt-kv-cell'>
              <div className='rt-kv-k'>{t('当前生效优先级')}</div>
              <div className='rt-kv-v'>{displayPriority}</div>
            </div>
          </div>
        ) : (
          <>
            <div className='rt-field'>
              <div className='rt-field-label'>{t('账号选路策略')}</div>
              <InlinePicker
                value={profile.strategy || ''}
                options={strategyOptions}
                title={t('选择账号选路策略')}
                onSelect={next => patchProfile(p => ({ ...p, strategy: next || undefined }))}
              />
            </div>
            <div className='rt-field'>
              <div className='rt-field-label'>{t('会话粘性')}</div>
              <InlinePicker
                value={profile.sticky || ''}
                options={stickyOptions}
                title={t('选择会话粘性')}
                onSelect={next => patchProfile(p => ({ ...p, sticky: next || undefined }))}
              />
            </div>
              <div className='rt-field' style={{ marginBottom: 2 }}>
                <div className='rt-field-label'>{t('生效优先级')}</div>
                <InlinePicker
                  value={profile.priority || ''}
                  options={priorityOptions}
                  title={t('选择生效优先级')}
                  onSelect={next => patchProfile(p => ({ ...p, priority: next || undefined }))}
                />
              </div>
              <div className='rt-field' style={{ marginBottom: 0 }}>
                <div className='rt-field-label'>{t('主力满载策略')}</div>
                <InlinePicker
                  value={profile.busyPolicy || ''}
                  title={t('选择主力满载策略')}
                  options={
                    isGlobal
                      ? BUSY_POLICY_OPTIONS
                      : [
                          {
                            value: '',
                              label: `${t('跟随全局')}（${globalBusyPolicy === 'queue_primary' ? t('优先主力排队') : t('立即切换空闲')}）`,
                          },
                          ...BUSY_POLICY_OPTIONS,
                        ]
                  }
                  onSelect={next => patchProfile(p => ({ ...p, busyPolicy: next || undefined }))}
                />
              </div>
          </>
        )}
      </CommonCard>

      <ListGroup>
        <ListItem
          icon='key'
          title={t('活跃粘性会话')}
          subtitle={t('查看、解绑或把会话改绑到指定账号')}
          chevron
          onClick={() => onOpenSticky(scope || undefined)}
        />
        <ListItem
          icon='bolt'
          title={t('并发请求设置')}
          subtitle={isGlobal ? t('配置多路发车与单模型单独覆盖') : t('查看或修改该模型在并发请求中的单独覆盖')}
          chevron
          onClick={onOpenParallel}
        />
        {isGlobal ? (
          <ListItem
            icon='sliders'
            title={t('转发与超时参数')}
            subtitle={t('同家/跨家重试次数、连接与流空闲超时')}
            chevron
            onClick={onOpenTimeout}
          />
        ) : null}
      </ListGroup>

      {isGlobal && globalSettings ? (
        <>
          <SectionHeader title={t('容错保护与模型名后缀')} />
          <ListGroup>
            <ListItem
              icon='shield'
              title={t('失败退避冷却')}
              subtitle={t('请求报错后按退避时长短暂跳过该账号')}
              trailing={
                <CommonSwitch
                  checked={Boolean(globalSettings.routingFailoverBackoff)}
                  disabled={globalParamBusy}
                  onChange={next => void patchGlobalSetting({ routingFailoverBackoff: next })}
                />
              }
            />
            <ListItem
              icon='bolt'
              title={t('报错账号自动下沉')}
              subtitle={t('异常账号自动排到候选队尾')}
              trailing={
                <CommonSwitch
                  checked={Boolean(globalSettings.routingSink)}
                  disabled={globalParamBusy}
                  onChange={next => void patchGlobalSetting({ routingSink: next })}
                />
              }
            />
            <ListItem
              icon='alert'
              title={t('连续失败熔断保护')}
              subtitle={t('达到阈值后隔离保护，到期半开探测')}
              trailing={
                <CommonSwitch
                  checked={Boolean(globalSettings.routingBreakerEnabled)}
                  disabled={globalParamBusy}
                  onChange={next => void patchGlobalSetting({ routingBreakerEnabled: next })}
                />
              }
            />
            <ListItem
              icon='route'
              title={t('供应商后缀模型名')}
              subtitle={t('额外输出「模型名/供应商名」，便于按供应商定向调用（旧格式兼容保留）')}
              trailing={
                <CommonSwitch
                  checked={Boolean(globalSettings.providerPrefixedModels)}
                  disabled={globalParamBusy}
                  onChange={next => void patchGlobalSetting({ providerPrefixedModels: next })}
                />
              }
            />
          </ListGroup>
          {globalSettings.routingBreakerEnabled ? (
            <CommonCard>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 8 }}>{t('熔断器参数')}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                <div>
                  <div className='rt-hint'>{t('连续失败(次)')}</div>
                  <input
                    className='fc-input fc-mono'
                    type='number'
                    min={1}
                    value={breakerDraft.threshold}
                    onChange={e => setBreakerDraft(d => ({ ...d, threshold: e.target.value }))}
                  />
                </div>
                <div>
                  <div className='rt-hint'>{t('隔离冷却(秒)')}</div>
                  <input
                    className='fc-input fc-mono'
                    type='number'
                    min={1}
                    value={breakerDraft.timeout}
                    onChange={e => setBreakerDraft(d => ({ ...d, timeout: e.target.value }))}
                  />
                </div>
                <div>
                  <div className='rt-hint'>{t('恢复成功(次)')}</div>
                  <input
                    className='fc-input fc-mono'
                    type='number'
                    min={1}
                    value={breakerDraft.success}
                    onChange={e => setBreakerDraft(d => ({ ...d, success: e.target.value }))}
                  />
                </div>
              </div>
              <button
                type='button'
                className='fc-btn is-tonal is-sm'
                style={{ width: '100%', marginTop: 10 }}
                disabled={globalParamBusy}
                onClick={() =>
                  void patchGlobalSetting({
                    routingBreakerThreshold: Math.max(1, Number(breakerDraft.threshold) || 3),
                    routingBreakerTimeoutSeconds: Math.max(1, Number(breakerDraft.timeout) || 60),
                    routingBreakerSuccessThreshold: Math.max(1, Number(breakerDraft.success) || 1),
                  })
                }
              >
                {t('保存熔断器参数')}
              </button>
            </CommonCard>
          ) : null}
        </>
      ) : null}

      <SectionHeader
        title={isGlobal ? t('参与账号与选号顺序') : t('参与名单与账号顺序')}
        trailing={
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type='button'
              className='rt-link-btn'
              onClick={() => {
                const next: Record<string, boolean> = {}
                for (const id of orderedProviders) next[id] = true
                setCollapsed(next)
              }}
            >
              {t('收起全部')}
            </button>
            <button type='button' className='rt-link-btn' onClick={() => setCollapsed({})}>
              {t('展开全部')}
            </button>
          </div>
        }
      />

      {isGlobal ? (
        <div className='rt-hint' style={{ margin: '0 2px 10px' }}>
          {t('全局默认的参与由「账号启用开关」决定（开关立即对所有路由生效）；左侧 ↑↓ 调整提供商顺序、展开后 ↑↓ 调整账号手动顺序，随底部「保存」一起提交。若提供商启用了自动消耗排序，需先关闭自动排序规则才能手动改序。')}
        </div>
      ) : inherited ? (
        <div className='rt-hint' style={{ margin: '0 2px 10px' }}>
          {t('当前跟随全局参与名单；切到「独立配置」后可单独圈定提供商、排除账号和设置本路由账号顺序。')}
        </div>
      ) : (
        <CommonCard>
          <div className='rt-field-label' style={{ marginBottom: 6 }}>{t('参与方式')}</div>
          <SegmentedControl<'all' | 'selected'>
            value={profile.providerScope || 'all'}
            onChange={next => patchProfile(p => ({ ...p, providerScope: next }))}
            options={[
              { id: 'all', label: t('全部自动参与') },
              { id: 'selected', label: t('仅加入的参与') },
            ]}
          />
          <div className='rt-hint' style={{ marginTop: 6 }}>
            {profile.providerScope === 'selected'
              ? t('只有下方「加入」的提供商参与本路由；新出现的提供商会自动保持未加入状态。')
              : t('所有提供商默认参与；可用右侧开关单独排除某家，或勾选账号排除个别账号。')}
          </div>
        </CommonCard>
      )}

      <div style={{ margin: '4px 0 10px' }}>
        <SearchField value={query} onChange={setQuery} placeholder={t('搜索提供商或账号…')} />
      </div>

      {orderedProviders.length === 0 ? <EmptyBlock icon='accounts' title={t('还没有可配置的提供商账号')} /> : null}

      {orderedProviders.map(providerId => {
        const label = labelOfProvider(providerId)
        const accounts = workspace.accounts.filter(a => a.provider === providerId)
        const matchedAccounts = q
          ? accounts.filter(a => `${label} ${profileAccountName(a)} ${a.email || ''}`.toLowerCase().includes(q))
          : accounts
        if (q && !label.toLowerCase().includes(q) && matchedAccounts.length === 0) return null

        if (isGlobal) {
          const enabledIds = accounts.filter(a => a.enabled !== false).map(a => a.id)
          const allEnabled = accounts.length > 0 && enabledIds.length === accounts.length
          const globalOrder = (profile.accountOrder[providerId] || []).length ? profile.accountOrder[providerId] : enabledIds
          const fullOrder = [
            ...globalOrder.filter(id => accounts.some(a => a.id === id)),
            ...accounts.map(a => a.id).filter(id => !globalOrder.includes(id)),
          ]
          const providerIndex = orderedProviders.indexOf(providerId)
          return (
            <div key={providerId} className='rt-provider-block'>
              <div className='rt-provider-head'>
                <button
                  type='button'
                  style={{ border: 0, background: 'transparent', padding: 0, display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, textAlign: 'left' }}
                  onClick={() => setCollapsed(c => ({ ...c, [providerId]: !c[providerId] }))}
                >
                  <ProviderAvatar provider={providerId} label={label} size={28} />
                  <div style={{ minWidth: 0 }}>
                    <div className='rt-ellipsis' style={{ fontSize: 13.5, fontWeight: 700 }}>{label}</div>
                    <div className='rt-hint'>
                      {t('{a}/{b} 账号启用 · {order}顺序', {
                        a: enabledIds.length,
                        b: accounts.length,
                        order: collapsed[providerId] ? t('展开看') : t(''),
                      })}
                    </div>
                  </div>
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <OrderButtons
                    index={providerIndex}
                    total={orderedProviders.length}
                    disabled={saving}
                    onMove={delta => {
                      patchProfile(p => {
                        const list = [...orderedProviders]
                        const moved = moveItem(list, providerIndex, delta)
                        const next = { ...p, providers: moved }
                        return next
                      })
                    }}
                  />
                  <button
                    type='button'
                    className='rt-link-btn'
                    style={{ minWidth: 36, textAlign: 'center' }}
                    onClick={() => setCollapsed(c => ({ ...c, [providerId]: !c[providerId] }))}
                  >
                    {collapsed[providerId] ? t('展开') : t('收起')}
                  </button>
                </div>
              </div>
              {!collapsed[providerId] ? (
                <div style={{ marginTop: 6 }}>
                  {matchedAccounts.map(account => {
                    const orderIdx = fullOrder.indexOf(account.id)
                    return (
                      <div key={account.id} className='rt-account-row'>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className='rt-ellipsis' style={{ fontSize: 13, fontWeight: 600 }}>{profileAccountName(account)}</div>
                          <div className='rt-hint'>#{orderIdx + 1}{account.enabled === false ? ` · ${t('已停用')}` : ''}</div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type='button'
                            className='fc-btn is-sm'
                            disabled={Boolean(accountBusy)}
                            onClick={() => void handlePromote(account.id)}
                            title={t('设为全局首选')}
                          >
                            {t('首选')}
                          </button>
                          <OrderButtons
                            index={orderIdx}
                            total={fullOrder.length}
                            disabled={saving || Boolean(accountBusy)}
                            onMove={delta => {
                              const nextOrder = moveItem(fullOrder, orderIdx, delta)
                              patchProfile(p => ({ ...p, accountOrder: { ...p.accountOrder, [providerId]: nextOrder } }))
                            }}
                          />
                          <CommonSwitch
                            checked={account.enabled !== false}
                            disabled={accountBusy === account.id}
                            onChange={next => void toggleAccountEnabled(account.id, next)}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </div>
          )
        }

        // 模型独立配置
        const inScope = profile.providerScope === 'all' || profile.providers.includes(providerId)
        const joined = inScope && !profile.disabledProviders.includes(providerId)
        const orderMode: RouteAccountOrderMode = profile.accountOrderMode?.[providerId] === 'manual' ? 'manual' : 'followGroup'
        const manualOrder = ensureAccountOrderForProvider(workspace, profile, providerId)
        const displayAccounts = q ? matchedAccounts : accounts
        const peersInSection = orderedProviders.filter(id => {
          const active = (profile.providerScope === 'all' || profile.providers.includes(id)) && !profile.disabledProviders.includes(id)
          return active === joined
        })
        const peerIndex = peersInSection.indexOf(providerId)
        const providerIndex = orderedProviders.indexOf(providerId)
        void providerIndex

        return (
          <div key={providerId} className='rt-provider-block' style={{ opacity: joined ? 1 : 0.8 }}>
            <div className='rt-provider-head'>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                <ProviderAvatar provider={providerId} label={label} size={28} />
                <div style={{ minWidth: 0 }}>
                  <div className='rt-ellipsis' style={{ fontSize: 13.5, fontWeight: 700 }}>{label}</div>
                  <div className='rt-hint'>{t('{n} 个账号', { n: accounts.length })}</div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {joined ? <OrderButtons index={peerIndex} total={peersInSection.length} disabled={saving || inherited} onMove={delta => {
                  patchProfile(p => {
                    const providers = [...p.providers]
                    const curPos = providers.indexOf(providerId)
                    if (curPos < 0) return p
                    const peerId = peersInSection[peerIndex + delta]
                    const targetPos = providers.indexOf(peerId)
                    if (targetPos < 0) return p
                    const next = [...providers]
                    next[curPos] = peerId
                    next[targetPos] = providerId
                    return { ...p, providers: next }
                  })
                }} /> : null}
                <CommonSwitch
                  checked={joined}
                  disabled={inherited || saving}
                  onChange={on => {
                    patchProfile(p => {
                      let next: RouteProfile = ensureProviderInProfile(workspace, p, providerId)
                      if (next.providerScope === 'selected') {
                        if (on) next = { ...next, disabledProviders: next.disabledProviders.filter(id => id !== providerId) }
                        else next = { ...next, disabledProviders: [...new Set([...next.disabledProviders, providerId])] }
                      } else {
                        next = { ...next, disabledProviders: on ? next.disabledProviders.filter(id => id !== providerId) : [...new Set([...next.disabledProviders, providerId])] }
                      }
                      return next
                    })
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8 }}>
              <span className='rt-hint'>{t('账号顺序与排除（本路由专用，不影响账号全局启停）')}</span>
              <button
                type='button'
                className='rt-link-btn'
                onClick={() => setCollapsed(c => ({ ...c, [providerId]: !c[providerId] }))}
              >
                {collapsed[providerId] ? t('展开账号 ({n})', { n: accounts.length }) : t('收起')}
              </button>
            </div>

            {!collapsed[providerId] ? (
              <div style={{ marginTop: 8 }}>
                <div style={{ marginBottom: 6 }}>
                  <InlinePicker
                    value={orderMode}
                    disabled={inherited}
                    title={t('{provider} 账号顺序方式', { provider: label })}
                    options={[
                      { value: 'followGroup', label: t('跟随提供商组顺序（消耗规则）') },
                      { value: 'manual', label: t('本路由手动顺序') },
                    ]}
                    onSelect={next => {
                      patchProfile(p => {
                        const withOrder = ensureProviderInProfile(workspace, p, providerId)
                        return {
                          ...withOrder,
                          accountOrderMode: { ...(withOrder.accountOrderMode || {}), [providerId]: next as RouteAccountOrderMode },
                        }
                      })
                    }}
                  />
                </div>
                {displayAccounts.length === 0 ? <div className='rt-hint'>{t('无匹配账号')}</div> : null}
                {displayAccounts.map(account => {
                  const excluded = profile.excludedAccounts.includes(account.id)
                  const manualIdx = manualOrder.indexOf(account.id)
                  return (
                    <div key={account.id} className='rt-account-row' style={{ opacity: excluded ? 0.55 : 1 }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className='rt-ellipsis' style={{ fontSize: 13, fontWeight: 600 }}>
                          {profileAccountName(account)}
                          {account.enabled === false ? `（${t('全局已停用')}）` : ''}
                        </div>
                        <div className='rt-hint'>
                          {orderMode === 'manual' ? `#${manualIdx + 1} · ${t('本路由手动')}` : t('跟随组内顺序')}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {orderMode === 'manual' ? (
                          <OrderButtons
                            index={manualIdx}
                            total={manualOrder.length}
                            disabled={inherited || saving}
                            onMove={delta =>
                              patchProfile(p => ({
                                ...p,
                                accountOrder: { ...p.accountOrder, [providerId]: moveItem(manualOrder, manualIdx, delta) },
                              }))
                            }
                          />
                        ) : null}
                        <CommonSwitch
                          checked={!excluded}
                          disabled={inherited || saving}
                          onChange={on =>
                            patchProfile(p => ({
                              ...p,
                              excludedAccounts: on ? p.excludedAccounts.filter(id => id !== account.id) : [...new Set([...p.excludedAccounts, account.id])],
                            }))
                          }
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : null}
          </div>
        )
      })}

      <SectionHeader title={t('选路预演')} />
      <QueuePreviewCard
        showModelInput={isGlobal}
        disabled={mode === 'custom' && !isGlobal && Boolean(profileDraftError(normalizeProfileForSave(profile)))}
        buildInput={({ failFirst, needs }) => {
          if (inherited) return { model: scope, needs, failFirst }
          const clean = isGlobal
            ? normalizeProfileForSave({ ...profile, providerScope: 'all', disabledProviders: [], excludedAccounts: [] })
            : normalizeProfileForSave(profile)
          return isGlobal
            ? { model: '', global: true, profile: clean, needs, failFirst }
            : { model: scope, profile: clean, needs, failFirst }
        }}
      />

      {!isGlobal && (workspace.customized || mode === 'custom') ? (
        <CommonCard>
          <button
            type='button'
            className='fc-btn is-danger is-sm'
            style={{ width: '100%' }}
            disabled={saving}
            onClick={() => setConfirm('remove')}
          >
            {t('删除模型独立配置（恢复跟随全局）')}
          </button>
        </CommonCard>
      ) : null}

      <DraftSaveBar
        sticky
        dirty={dirty}
        saving={saving}
        saveLabel={mode === 'inherit' ? t('保存并恢复跟随全局') : t('保存路由配置')}
        onSave={() => void handleSave()}
        onDiscard={() => {
          if (baseline) {
            setProfile(JSON.parse(JSON.stringify(baseline.profile)) as RouteProfile)
            setMode(baseline.mode)
          }
          setError('')
        }}
        onReload={() => {
          if (dirty) setConfirm('reload')
          else void load()
        }}
      />

      {confirm === 'reload' ? (
        <ConfirmSheet
          title={t('重新读取配置')}
          message={t('重新读取会丢弃当前范围的未保存修改，确定继续吗？')}
          confirmLabel={t('重新读取')}
          onConfirm={() => {
            setConfirm(null)
            void load()
          }}
          onClose={() => setConfirm(null)}
        />
      ) : null}
      {confirm === 'remove' ? (
        <ConfirmSheet
          title={t('删除独立配置')}
          message={t('删除后模型 {model} 将重新跟随全局配置，已保存的独立设置和当前未保存修改都会被移除。', { model: scope })}
          confirmLabel={t('删除')}
          danger
          busy={saving}
          onConfirm={() => void handleRemove()}
          onClose={() => setConfirm(null)}
        />
      ) : null}
    </div>
  )
}

function ensureCustomDefaults(workspace: RoutingWorkspace, current: RouteProfile): RouteProfile {
  const next: RouteProfile = { ...current, providers: [...current.providers], accountOrder: { ...current.accountOrder } }
  next.strategy = next.strategy || workspace.globalSettings?.routingStrategy || workspace.settings.routingStrategy
  next.sticky = next.sticky || workspace.globalSettings?.routingSticky || workspace.settings.routingSticky
  next.priority = next.priority || workspace.globalSettings?.routingPriority || workspace.settings.routingPriority || 'sticky'
  if (!next.providerScope) next.providerScope = 'all'
  next.accountOrderMode = { ...(next.accountOrderMode || {}) }
  for (const provider of workspace.providers) {
    if (!next.accountOrderMode[provider.id]) next.accountOrderMode[provider.id] = 'followGroup'
  }
  return normalizeProfileForSave(next)
}
