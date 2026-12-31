import { useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchCustomProviderUpstreamModels,
  refreshModelsCatalog,
  saveCustomProviderModels,
  setAutoEnableNewModels,
  setModelStatesBatch,
  type CustomProviderRecord,
  type ManageModel,
  type ManageView,
  type ModelRefreshItem,
} from '../../core/api'
import { providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import { CommonCard, CommonSwitch, EmptyBlock, SearchField, SegmentedControl, TonalChip } from '../../ui/components'
import { GlyphIcon, ProviderAvatar } from '../../ui/icons'
import {
  ALL_CUSTOM,
  draftOfCustom,
  inferPresetModelProtocol,
  isCustomProviderId,
  modelRowId,
  norm,
} from './model-domain'
import { AppModal, CheckBox, ConfirmSheet, InlinePicker } from './shared'
import { FetchErrorCard, FetchErrorSheet, parseModelFetchError } from './FetchErrorDetails'

type AccountLite = {
  id: string
  provider?: string
  name?: string
  displayName?: string
  nickname?: string
  email?: string
  enabled?: boolean
  available?: boolean
  hasCredentials?: boolean
}

const SOURCE_KEY = 'workbuddy-desktop-fetch-model-source'

function readSavedSources(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(SOURCE_KEY) || '{}')
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function writeSavedSources(map: Record<string, string>): void {
  try {
    localStorage.setItem(SOURCE_KEY, JSON.stringify(map))
  } catch { /* ignore */ }
}

function accountLabel(a: AccountLite): string {
  return a.displayName || a.nickname || (a.name && a.name !== a.id ? a.name : '') || a.email || a.id.slice(0, 8)
}

function formatTime(ms?: number): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '—'
  const d = new Date(ms < 1e11 ? ms * 1000 : ms)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export function FetchModelsSheet({
  initialProvider,
  customProviders,
  manage,
  accounts,
  autoFetch = false,
  onManageUpdate,
  onReload,
  onClose,
}: {
  initialProvider: string
  customProviders: CustomProviderRecord[]
  manage: ManageView | null
  accounts: AccountLite[]
  autoFetch?: boolean
  onManageUpdate: (view: ManageView) => void
  onReload: () => Promise<void>
  onClose: () => void
}) {
  const defaultCustomId = isCustomProviderId(initialProvider)
    ? initialProvider
    : String(customProviders.find(c => isCustomProviderId(c.id))?.id || '')
  const initialIsCustom = (isCustomProviderId(initialProvider) || initialProvider === ALL_CUSTOM)
    && customProviders.some(c => isCustomProviderId(c.id))
  const [mode, setMode] = useState<'builtin' | 'custom'>(initialIsCustom ? 'custom' : 'builtin')
  const [customPid, setCustomPid] = useState(defaultCustomId)
  const initialModeRef = useRef<'builtin' | 'custom'>(mode)

  return (
    <AppModal
      title={t('获取模型')}
      onClose={onClose}
      fixedHeader={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {customProviders.some(c => isCustomProviderId(c.id)) ? (
            <SegmentedControl
              value={mode}
              onChange={setMode}
              options={[
                { id: 'builtin', label: t('内置目录刷新') },
                { id: 'custom', label: t('自定义上游导入') },
              ]}
              inCard
            />
          ) : null}
        </div>
      }
    >
      {mode === 'custom' ? (
        <CustomFetchBody
          providerId={customPid}
          onProviderChange={setCustomPid}
          customProviders={customProviders}
          autoFetch={autoFetch && initialModeRef.current === 'custom'}
          onReload={onReload}
          onClose={onClose}
        />
      ) : (
        <BuiltinFetchBody
          initialProvider={initialProvider}
          manage={manage}
          accounts={accounts}
          autoFetch={autoFetch && initialModeRef.current === 'builtin'}
          onManageUpdate={onManageUpdate}
          onReload={onReload}
        />
      )}
    </AppModal>
  )
}

/* ─── A. 自定义：拉上游 → 勾选导入 / 清理失效 ─────────────── */

function CustomFetchBody({
  providerId,
  onProviderChange,
  customProviders,
  autoFetch,
  onReload,
  onClose,
}: {
  providerId: string
  onProviderChange: (id: string) => void
  customProviders: CustomProviderRecord[]
  autoFetch: boolean
  onReload: () => Promise<void>
  onClose: () => void
}) {
  const customs = useMemo(() => customProviders.filter(c => isCustomProviderId(c.id)), [customProviders])
  const cp = customs.find(c => c.id === providerId)
  const draft = useMemo(() => draftOfCustom(cp), [cp])
  const localIds = useMemo(() => new Set(draft.models.map(m => norm(m.id))), [draft.models])
  const localModels = draft.models

  const [upstream, setUpstream] = useState<string[] | null>(null)
  const [fetching, setFetching] = useState(false)
  const [fetchError, setFetchError] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'all' | 'unadded' | 'stale' | 'added'>('all')
  const [confirmClean, setConfirmClean] = useState<'all' | string | null>(null)
  const [cleaning, setCleaning] = useState(false)
  const [importing, setImporting] = useState(false)
  const autoTriggered = useRef(false)
  const fetchSeqRef = useRef(0)
  const providerIdRef = useRef(providerId)

  useEffect(() => {
    providerIdRef.current = providerId
    fetchSeqRef.current += 1
    setFetching(false)
    setUpstream(null)
    setPicked(new Set())
    setFetchError('')
    setTab('all')
    return () => {
      fetchSeqRef.current += 1
    }
  }, [providerId])

  const runFetch = async () => {
    if (!providerId || fetching) return
    const seq = ++fetchSeqRef.current
    const pid = providerId
    setFetching(true)
    setFetchError('')
    try {
      const res = await fetchCustomProviderUpstreamModels(pid)
      if (seq !== fetchSeqRef.current || providerIdRef.current !== pid) return
      const seen = new Set<string>()
      const ids: string[] = []
      for (const raw of res?.models || []) {
        const s = String(raw ?? '').trim()
        if (!s || seen.has(s.toLowerCase())) continue
        seen.add(s.toLowerCase())
        ids.push(s)
      }
      setUpstream(ids)
      const upstreamLower = new Set(ids.map(s => s.toLowerCase()))
      setPicked(new Set(ids.filter(id => !localIds.has(id.toLowerCase()))))
      void upstreamLower
    } catch (err) {
      if (seq !== fetchSeqRef.current || providerIdRef.current !== pid) return
      setFetchError(err instanceof Error ? err.message : t('拉取上游模型失败'))
    } finally {
      if (seq === fetchSeqRef.current) setFetching(false)
    }
  }

  useEffect(() => {
    if (autoFetch && providerId && !autoTriggered.current) {
      autoTriggered.current = true
      void runFetch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFetch, providerId])

  const mappingNamesFor = (id: string): string[] =>
    (cp?.mappings || [])
      .filter(m => norm(m.target) === norm(id) && String(m.alias || '').trim() !== id.trim())
      .map(m => String(m.alias || '').trim())
      .filter(Boolean)

  const staleLocal = useMemo(() => {
    if (!upstream || upstream.length === 0) return []
    const upSet = new Set(upstream.map(s => s.toLowerCase()))
    return localModels.filter(m => !upSet.has(m.id.toLowerCase()))
  }, [upstream, localModels])

  const staleIds = useMemo(() => new Set(staleLocal.map(m => m.id.toLowerCase())), [staleLocal])

  type RowItem =
    | { kind: 'unadded'; id: string }
    | { kind: 'stale'; id: string; mappings: string[] }
    | { kind: 'added'; id: string }

  const rows = useMemo<RowItem[]>(() => {
    const list: RowItem[] = []
    for (const id of upstream || []) {
      if (!localIds.has(id.toLowerCase())) list.push({ kind: 'unadded', id })
    }
    for (const m of staleLocal) {
      list.push({ kind: 'stale', id: m.id, mappings: mappingNamesFor(m.id) })
    }
    for (const id of upstream || []) {
      if (localIds.has(id.toLowerCase())) list.push({ kind: 'added', id })
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upstream, localIds, staleLocal, cp?.mappings])

  const filteredRows = rows.filter(row => {
    if (tab === 'unadded' && row.kind !== 'unadded') return false
    if (tab === 'stale' && row.kind !== 'stale') return false
    if (tab === 'added' && row.kind !== 'added') return false
    const q = search.trim().toLowerCase()
    return !q || row.id.toLowerCase().includes(q)
  })

  const togglePick = (id: string, next: boolean) => {
    setPicked(prev => {
      const s = new Set(prev)
      if (next) s.add(id)
      else s.delete(id)
      return s
    })
  }

  const unaddedCount = (upstream || []).filter(id => !localIds.has(id.toLowerCase())).length

  const doClean = async () => {
    if (!confirmClean || cleaning) return
    const ids = confirmClean === 'all' ? staleLocal.map(m => m.id) : [confirmClean]
    setCleaning(true)
    try {
      const targets = new Set(ids.map(s => s.toLowerCase()))
      const modelsToKeep = localModels
        .filter(m => !targets.has(m.id.toLowerCase()))
      const mappingsToKeep = (draft.mappings || [])
        .filter(m => !targets.has(m.target.toLowerCase()))
      await saveCustomProviderModels({
        providerId,
        models: modelsToKeep,
        mappings: mappingsToKeep,
      })
      await onReload()
      // 更新当前弹窗的 upstream 保持展示，本地 localIds 已由 onReload 更新
      store.toast(t('已清理 {n} 个失效模型及其关联映射', { n: ids.length }), 'success')
      setConfirmClean(null)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('清理失败'), 'danger')
    } finally {
      setCleaning(false)
    }
  }

  const doImport = async () => {
    if (!cp || importing) return
    const values = [...picked].filter(id => !localIds.has(id.toLowerCase()))
    if (!values.length) return
    setImporting(true)
    try {
      const freshDraft = draftOfCustom(cp)
      let added = 0
      for (const id of values) {
        if (freshDraft.models.some(m => m.id.toLowerCase() === id.toLowerCase())) continue
        const inferred = inferPresetModelProtocol(cp, id)
        freshDraft.models.push({
          id,
          enabled: true,
          reasoning: '',
          ...(inferred ? { protocol: inferred } : {}),
        })
        added++
      }
      await saveCustomProviderModels({
        providerId,
        models: freshDraft.models,
        mappings: freshDraft.mappings,
      })
      await onReload()
      store.toast(t('已导入 {added} 个模型（跳过已存在的 {skipped} 个）', { added, skipped: values.length - added }), 'success')
      onClose()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('导入失败'), 'danger')
    } finally {
      setImporting(false)
    }
  }

  return (
    <>
      {customs.length > 1 ? (
        <div className='mm-field'>
          <span className='mm-label'>{t('选择自定义提供商')}</span>
          <InlinePicker
            value={providerId}
            options={customs.map(c => ({ value: String(c.id), label: c.name || String(c.id), subtitle: `${c.models?.length || 0} 个本地模型` }))}
            title={t('选择自定义提供商')}
            onSelect={onProviderChange}
          />
        </div>
      ) : null}

      {!cp ? (
        <EmptyBlock icon='cube' title={t('还没有自定义提供商')} description={t('请先关闭此弹窗并点击底部「新建自定义提供商」。')} />
      ) : (
        <>
          <div className='mm-summary-row'>
            <span>{upstream ? t('上游共 {n} 个模型', { n: upstream.length }) : t('尚未拉取上游清单')}</span>
            <span>{t('已选 {n} 个未添加', { n: picked.size })}</span>
          </div>
          <div className='mm-active-chips'>
            <button type='button' className='fc-btn is-sm is-tonal' disabled={fetching} onClick={() => void runFetch()}>
              <GlyphIcon name='refresh' size={14} />
              <span>{fetching ? t('正在拉取上游…') : upstream ? t('重新获取') : t('获取模型')}</span>
            </button>
            {upstream ? (
              <>
                <button
                  type='button'
                  className='fc-btn is-sm'
                  onClick={() => setPicked(new Set((upstream || []).filter(id => !localIds.has(id.toLowerCase()))))}
                >
                  {t('全选未添加')}
                </button>
                <button type='button' className='fc-btn is-sm' onClick={() => setPicked(new Set())}>{t('清空选择')}</button>
              </>
            ) : null}
          </div>

          {fetchError ? <FetchErrorCard message={fetchError} compact /> : null}

          {upstream ? (
            <>
              <SearchField inSheet value={search} onChange={setSearch} placeholder={t('搜索模型 ID…')} />
              <SegmentedControl
                value={tab}
                onChange={setTab}
                options={[
                  { id: 'all', label: `${t('全部')} ${rows.length}` },
                  { id: 'unadded', label: `${t('未添加')} ${unaddedCount}` },
                  { id: 'stale', label: `${t('失效')} ${staleLocal.length}` },
                  { id: 'added', label: `${t('已添加')} ${upstream.length - unaddedCount}` },
                ]}
                inCard
              />

              {filteredRows.length === 0 ? (
                <EmptyBlock icon='search' title={t('当前分类没有模型')} description={t('换个分类或关键词试试。')} />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {filteredRows.map(row => {
                    if (row.kind === 'unadded') {
                      const on = picked.has(row.id)
                      return (
                        <div key={`u-${row.id}`} className={`mm-bind-card ${on ? '' : 'is-off'}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <CheckBox checked={on} onChange={next => togglePick(row.id, next)} label={row.id} />
                          <div className='fc-mono' style={{ flex: 1, fontSize: 13, fontWeight: 600, wordBreak: 'break-all' }}>{row.id}</div>
                          <span className='mm-mini-tag is-blue'>{t('未添加')}</span>
                        </div>
                      )
                    }
                    if (row.kind === 'stale') {
                      return (
                        <div key={`s-${row.id}`} className='mm-bind-card' style={{ borderColor: 'var(--fc-danger)', background: 'var(--fc-danger-soft)' }}>
                          <div className='mm-bind-top'>
                            <span className='fc-mono' style={{ fontSize: 12.5, fontWeight: 700, wordBreak: 'break-all' }}>{row.id}</span>
                            <span className='mm-mini-tag is-red'>{t('已失效')}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <span className='mm-hint'>
                              {row.mappings.length ? t('含 {n} 条别名映射', { n: row.mappings.length }) : t('上游目录已不再提供该模型')}
                            </span>
                            <button type='button' className='fc-btn is-danger is-sm is-pill' onClick={() => setConfirmClean(row.id)}>
                              {t('移除')}
                            </button>
                          </div>
                        </div>
                      )
                    }
                    return (
                      <div key={`a-${row.id}`} className='mm-bind-card is-off' style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <CheckBox checked={false} disabled onChange={() => {}} label={row.id} />
                        <div className='fc-mono' style={{ flex: 1, fontSize: 13, fontWeight: 600, wordBreak: 'break-all' }}>{row.id}</div>
                        <span className='mm-mini-tag'>{t('已添加')}</span>
                      </div>
                    )
                  })}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                {staleLocal.length > 0 ? (
                  <button type='button' className='fc-btn is-danger' style={{ width: '100%' }} onClick={() => setConfirmClean('all')}>
                    {t('一键清理失效（{n}）', { n: staleLocal.length })}
                  </button>
                ) : null}
                <button
                  type='button'
                  className='fc-btn is-primary'
                  style={{ width: '100%' }}
                  disabled={picked.size === 0 || importing || fetching}
                  onClick={() => void doImport()}
                >
                  {importing ? t('导入中…') : t('导入选中的 {n} 个模型', { n: picked.size })}
                </button>
              </div>
            </>
          ) : null}
        </>
      )}

      {confirmClean ? (
        <ConfirmSheet
          title={confirmClean === 'all' ? t('一键清理失效模型') : t('移除失效模型')}
          message={(() => {
            const targets = confirmClean === 'all' ? staleLocal.map(m => m.id) : [confirmClean]
            const mapNames = targets.flatMap(id => mappingNamesFor(id))
            return `${t('将移除以下上游已下线的本地模型：')}\n${targets.slice(0, 12).join('、')}${targets.length > 12 ? ` …共 ${targets.length} 个` : ''}\n\n${
              mapNames.length ? t('将同时删除 {n} 条指向它们的别名映射：{names}', { n: mapNames.length, names: mapNames.slice(0, 8).join('、') }) : t('这些模型当前没有关联的别名映射。')
            }`
          })()}
          confirmLabel={t('确认清理')}
          danger
          busy={cleaning}
          onConfirm={doClean}
          onClose={() => setConfirmClean(null)}
        />
      ) : null}
    </>
  )
}

/* ─── B. 内置：多家刷新结果 + 单家选模型批量启停 ─────────── */

function BuiltinFetchBody({
  initialProvider,
  manage,
  accounts,
  autoFetch,
  onManageUpdate,
  onReload,
}: {
  initialProvider: string
  manage: ManageView | null
  accounts: AccountLite[]
  autoFetch: boolean
  onManageUpdate: (view: ManageView) => void
  onReload: () => Promise<void>
}) {
  const [sources, setSources] = useState<Record<string, string>>(() => readSavedSources())
  const [autoEnable, setAutoEnable] = useState(Boolean(manage?.autoEnableNewModels))
  const [results, setResults] = useState<Record<string, ModelRefreshItem>>({})
  const [busyScope, setBusyScope] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'all' | 'pending' | 'done' | 'failed'>('all')
  const [managePid, setManagePid] = useState<string | null>(null)
  const [diagItem, setDiagItem] = useState<ModelRefreshItem | null>(null)
  const autoTriggered = useRef(false)

  const usableAccounts = useMemo(
    () => accounts.filter(a => a.enabled !== false && a.available !== false && a.hasCredentials !== false),
    [accounts],
  )

  const scopeProviders = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number; enabledCount: number; refreshedAt: number }>()
    for (const p of manage?.providers || []) {
      if (!p.provider || isCustomProviderId(p.provider)) continue
      map.set(p.provider, { id: p.provider, label: p.providerLabel || p.provider, count: 0, enabledCount: 0, refreshedAt: p.refreshedAt || 0 })
    }
    for (const m of manage?.models || []) {
      const pid = m.provider || ''
      if (!pid || isCustomProviderId(pid)) continue
      const entry = map.get(pid) || { id: pid, label: m.providerLabel || pid, count: 0, enabledCount: 0, refreshedAt: 0 }
      entry.count++
      if (m.enabled !== false) entry.enabledCount++
      const rAt = Number(m.refreshedAt || 0)
      if (rAt > entry.refreshedAt) entry.refreshedAt = rAt
      map.set(pid, entry)
    }
    for (const a of usableAccounts) {
      const pid = a.provider || ''
      if (!pid || isCustomProviderId(pid) || map.has(pid)) continue
      map.set(pid, { id: pid, label: providerDisplayName(pid), count: 0, enabledCount: 0, refreshedAt: 0 })
    }

    const all = [...map.values()]
    const filtered = initialProvider && initialProvider !== 'all' && !isCustomProviderId(initialProvider) && initialProvider !== 'custom-all'
      ? all.filter(p => p.id === initialProvider)
      : all
    filtered.sort((a, b) => {
      if (initialProvider && initialProvider !== 'all') {
        if (a.id === initialProvider) return -1
        if (b.id === initialProvider) return 1
      }
      const ap = a.refreshedAt <= 0 && !results[a.id] ? 0 : 1
      const bp = b.refreshedAt <= 0 && !results[b.id] ? 0 : 1
      return ap - bp
    })
    return filtered
  }, [manage?.models, manage?.providers, usableAccounts, initialProvider, results])

  const accountOptionsFor = (pid: string) => {
    if (pid === 'cline-free') return null
    const list = usableAccounts.filter(a => a.provider === pid)
    if (!list.length) return null
    return [
      { value: '', label: t('自动选择（队首可用账号）') },
      ...list.map(a => ({ value: a.id, label: accountLabel(a) })),
    ]
  }

  const chosenAccountId = (pid: string): string => {
    const opts = accountOptionsFor(pid)
    if (!opts) return ''
    const saved = sources[pid]
    if (saved && opts.some(o => o.value === saved)) return saved
    const fromResult = results[pid]?.accountId
    if (fromResult && opts.some(o => o.value === fromResult)) return fromResult
    return ''
  }

  const runRefresh = async (targetIds: string[]) => {
    if (busyScope || targetIds.length === 0) return
    const scopeKey = targetIds.join(',')
    setBusyScope(scopeKey)
    setError('')
    try {
      const pickedAccounts: Record<string, string> = {}
      for (const pid of targetIds) {
        const acc = chosenAccountId(pid)
        if (acc) pickedAccounts[pid] = acc
      }
      const res = await refreshModelsCatalog({
        providers: targetIds,
        ...(Object.keys(pickedAccounts).length ? { accounts: pickedAccounts } : {}),
      })
      const rows = Array.isArray(res?.results) ? res.results : []
      setResults(prev => {
        const next = { ...prev }
        for (const item of rows) {
          if (item?.provider) next[item.provider] = item
        }
        return next
      })
      await onReload()
      const failed = Number(res?.failed || 0)
      store.toast(
        failed > 0
          ? t('刷新完成：成功 {ok} 家，失败 {fail} 家', { ok: Number(res?.refreshed || 0), fail: failed })
          : t('已刷新 {n} 家模型目录', { n: Number(res?.refreshed || 0) || targetIds.length }),
        failed > 0 ? 'danger' : 'success',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : t('刷新模型目录失败'))
    } finally {
      setBusyScope(null)
    }
  }

  useEffect(() => {
    if (autoFetch && !autoTriggered.current && scopeProviders.length > 0) {
      autoTriggered.current = true
      const ids = initialProvider && initialProvider !== 'all' && initialProvider !== 'custom-all' && !isCustomProviderId(initialProvider)
        ? [initialProvider]
        : scopeProviders.map(p => p.id)
      void runRefresh(ids)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFetch, scopeProviders.length])

  const pendingIds = scopeProviders.filter(p => p.refreshedAt <= 0 && !results[p.id]).map(p => p.id)

  const visible = scopeProviders.filter(p => {
    const r = results[p.id]
    const isDone = Boolean(r) || p.refreshedAt > 0
    if (tab === 'pending' && isDone) return false
    if (tab === 'done' && (!isDone || r?.status === 'failed')) return false
    if (tab === 'failed' && r?.status !== 'failed') return false
    if (search.trim() && !`${p.label} ${p.id}`.toLowerCase().includes(search.trim().toLowerCase())) return false
    return true
  })

  const handleAutoEnable = async (next: boolean) => {
    setAutoEnable(next)
    try {
      const view = await setAutoEnableNewModels(next)
      if (view?.models) onManageUpdate(view)
      store.toast(next ? t('目录刷新发现的新模型将默认启用') : t('新发现的模型将默认保持关闭'), 'success')
    } catch (err) {
      setAutoEnable(!next)
      store.toast(err instanceof Error ? err.message : t('设置失败'), 'danger')
    }
  }

  return (
    <>
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>{t('新模型自动启用')}</div>
            <div className='mm-hint'>{t('目录刷新时发现的新模型默认开启对外绑定')}</div>
          </div>
          <CommonSwitch checked={autoEnable} onChange={next => void handleAutoEnable(next)} />
        </div>
      </CommonCard>

      <div className='mm-active-chips'>
        <button
          type='button'
          className='fc-btn is-primary is-sm is-pill'
          disabled={Boolean(busyScope) || scopeProviders.length === 0}
          onClick={() => void runRefresh(scopeProviders.map(p => p.id))}
        >
          <GlyphIcon name='refresh' size={13} />
          <span>{busyScope ? t('正在获取模型…') : t('获取全部（{n} 家）', { n: scopeProviders.length })}</span>
        </button>
        {pendingIds.length > 0 && pendingIds.length < scopeProviders.length ? (
          <button
            type='button'
            className='fc-btn is-tonal is-sm is-pill'
            disabled={Boolean(busyScope)}
            onClick={() => void runRefresh(pendingIds)}
          >
            {t('获取未同步（{n}）', { n: pendingIds.length })}
          </button>
        ) : null}
      </div>

      {error ? <FetchErrorCard message={error} compact /> : null}
      {busyScope ? <div className='mm-hint'>{t('正在从上游拉取模型目录，部分提供商会耗时十几秒，请稍候…')}</div> : null}

      {scopeProviders.length > 3 ? (
        <SearchField inSheet value={search} onChange={setSearch} placeholder={t('搜索提供商…')} />
      ) : null}
      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { id: 'all', label: t('全部') },
          { id: 'pending', label: t('未获取') },
          { id: 'done', label: t('已获取') },
          { id: 'failed', label: t('失败') },
        ]}
        inCard
      />

      {visible.length === 0 ? (
        <EmptyBlock icon='cube' title={t('没有匹配的提供商')} description={t('可切换上方分类或调整搜索词。')} />
      ) : (
        visible.map(p => {
          const r = results[p.id]
          const opts = accountOptionsFor(p.id)
          const isFetchingThis = Boolean(busyScope && busyScope.split(',').includes(p.id))
          const statusChip = r
            ? r.status === 'refreshed'
              ? <TonalChip tone='success'>{t('已刷新')}</TonalChip>
              : r.status === 'failed'
                ? <TonalChip tone='danger'>{t('失败')}</TonalChip>
                : <TonalChip>{t('跳过')}</TonalChip>
            : p.refreshedAt > 0 || p.count > 0
              ? <TonalChip tone='primary'>{t('已获取')}</TonalChip>
              : <TonalChip>{t('未获取')}</TonalChip>
          const note = r
            ? r.status === 'refreshed'
              ? r.message || t('远程目录已更新，「来源」标签会显示为远程')
              : r.message
                ? parseModelFetchError(r.message).message
                : (r.fixed ? t('该家使用固定模型清单，无需拉取') : t('本次没有取到新内容'))
            : p.refreshedAt > 0
              ? t('最近拉取：{time}', { time: formatTime(p.refreshedAt) })
              : t('尚未同步远程模型目录，点「刷新」立即拉取')
          return (
            <CommonCard key={p.id}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <ProviderAvatar provider={p.id} label={p.label} size={28} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--fc-text)' }}>{p.label}</div>
                    <div className='mm-hint'>{t('{n} 个模型', { n: r?.count ?? p.count })}</div>
                  </div>
                </div>
                {statusChip}
              </div>

              {opts ? (
                <div className='mm-field-row' style={{ marginTop: 8 }}>
                  <span className='mm-label' style={{ fontSize: 12, flex: 'none' }}>{t('模型来源')}</span>
                  <InlinePicker
                    value={chosenAccountId(p.id)}
                    options={opts}
                    title={t('选择模型来源账号')}
                    searchable={opts.length > 8}
                    onSelect={next => {
                      const updated = { ...sources, [p.id]: next }
                      setSources(updated)
                      writeSavedSources(updated)
                    }}
                  />
                </div>
              ) : null}

              <div className='mm-hint' style={{ marginTop: 6 }}>{note}</div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--fc-divider)', flexWrap: 'wrap' }}>
                {r?.status === 'failed' && r.message ? (
                  <button type='button' className='fc-btn is-danger is-sm is-pill' disabled={Boolean(busyScope)} onClick={() => setDiagItem(r)}>
                    {t('诊断与原文')}
                  </button>
                ) : null}
                {p.count > 0 ? (
                  <button type='button' className='fc-btn is-sm is-pill' disabled={Boolean(busyScope)} onClick={() => setManagePid(p.id)}>
                    {t('选模型')}
                  </button>
                ) : null}
                <button
                  type='button'
                  className='fc-btn is-tonal is-sm is-pill'
                  disabled={Boolean(busyScope)}
                  onClick={() => void runRefresh([p.id])}
                >
                  {isFetchingThis ? t('获取中…') : t('刷新')}
                </button>
              </div>
            </CommonCard>
          )
        })
      )}

      {diagItem ? (
        <FetchErrorSheet
          message={diagItem.message || t('获取失败')}
          providerLabel={diagItem.providerLabel || diagItem.provider}
          onClose={() => setDiagItem(null)}
        />
      ) : null}

      {managePid ? (
        <BuiltinManageSubView
          providerId={managePid}
          label={scopeProviders.find(p => p.id === managePid)?.label || providerDisplayName(managePid)}
          models={(manage?.models || []).filter(m => m.provider === managePid)}
          onManageUpdate={onManageUpdate}
          onReload={onReload}
          onClose={() => setManagePid(null)}
        />
      ) : null}
    </>
  )
}

function BuiltinManageSubView({
  providerId,
  label,
  models,
  onManageUpdate,
  onReload,
  onClose,
}: {
  providerId: string
  label: string
  models: ManageModel[]
  onManageUpdate: (view: ManageView) => void
  onReload: () => Promise<void>
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Map<string, boolean>>(() => new Map())
  const [tab, setTab] = useState<'all' | 'off' | 'on'>('all')
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)

  const effEnabled = (m: ManageModel) => draft.has(modelRowId(m)) ? draft.get(modelRowId(m))! : m.enabled !== false

  const shown = models.filter(m => {
    const on = effEnabled(m)
    if (tab === 'on' && !on) return false
    if (tab === 'off' && on) return false
    return !search.trim() || modelRowId(m).toLowerCase().includes(search.trim().toLowerCase())
  })

  const diffItems = models
    .filter(m => draft.has(modelRowId(m)) && draft.get(modelRowId(m)) !== (m.enabled !== false))
    .map(m => ({ id: modelRowId(m), enabled: draft.get(modelRowId(m))! }))

  const setMany = (list: ManageModel[], next: boolean) => {
    setDraft(prev => {
      const map = new Map(prev)
      for (const m of list) map.set(modelRowId(m), next)
      return map
    })
  }

  const apply = async () => {
    if (!diffItems.length || saving) return
    setSaving(true)
    try {
      const view = await setModelStatesBatch({ provider: providerId, items: diffItems })
      if (view?.models) onManageUpdate(view)
      else await onReload()
      store.toast(t('已应用 {n} 项启停更改', { n: diffItems.length }), 'success')
      onClose()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('保存失败'), 'danger')
    } finally {
      setSaving(false)
    }
  }

  const enabledTotal = models.filter(m => m.enabled !== false).length

  return (
    <AppModal
      title={t('选模型 · {label}', { label })}
      onClose={onClose}
      blockClose={saving}
      fixedHeader={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <SegmentedControl
            value={tab}
            onChange={setTab}
            options={[
              { id: 'all', label: `${t('全部')} ${models.length}` },
              { id: 'off', label: `${t('未启用')} ${models.length - enabledTotal}` },
              { id: 'on', label: `${t('已启用')} ${enabledTotal}` },
            ]}
            inCard
          />
          <SearchField inSheet value={search} onChange={setSearch} placeholder={t('搜索模型 ID…')} />
        </div>
      }
      footer={
        <>
          <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={saving} onClick={onClose}>{t('取消')}</button>
          <button type='button' className='fc-btn is-primary' style={{ flex: 2 }} disabled={!diffItems.length || saving} onClick={() => void apply()}>
            {saving ? t('应用中…') : t('应用更改（{n}）', { n: diffItems.length })}
          </button>
        </>
      }
    >
      <div className='mm-active-chips'>
        <span className='mm-hint'>{t('勾选用于批量调整默认绑定启停状态')}</span>
        <button type='button' className='mm-active-chip' onClick={() => setMany(shown, true)}>{t('全选当前')}</button>
        <button type='button' className='mm-active-chip' onClick={() => setMany(shown, false)}>{t('取消当前')}</button>
      </div>
      {shown.map(m => {
        const id = modelRowId(m)
        const on = effEnabled(m)
        const dirty = draft.has(id) && draft.get(id) !== (m.enabled !== false)
        return (
          <div key={id} className='mm-bind-card' style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <CheckBox checked={on} onChange={next => setDraft(prev => new Map(prev).set(id, next))} label={id} />
            <span className='fc-mono' style={{ flex: 1, fontSize: 13, fontWeight: 600, wordBreak: 'break-all' }}>{id}</span>
            <span className={`mm-mini-tag ${dirty ? 'is-amber' : on ? 'is-blue' : ''}`}>
              {dirty ? (on ? t('待启用') : t('待停用')) : on ? t('已启用') : t('未启用')}
            </span>
          </div>
        )
      })}
    </AppModal>
  )
}
