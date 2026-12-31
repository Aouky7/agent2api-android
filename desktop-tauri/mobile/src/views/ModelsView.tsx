import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchCustomProviders,
  fetchFingerprintRecords,
  fetchManageModels,
  type CustomProviderRecord,
  type ManageMapping,
  type ManageModel,
  type ManageView,
  type SavedFingerprintRecord,
} from '../core/api'
import { providerDisplayName, syncProviderLabels } from '../core/format'
import { t } from '../core/i18n'
import { syncPricingDisplay } from '../core/pricing'
import { serverIdentity } from '../core/servers'
import { store, useStore } from '../core/store'
import { CommonScaffold, EmptyBlock, SegmentedControl, SearchField, TonalChip } from '../ui/components'
import { GlyphIcon, ProviderAvatar } from '../ui/icons'
import { AddModelSheet } from './models/AddModelSheet'
import { BatchActionSheet, sharedAliasConflict } from './models/BatchSheets'
import { subscribeFingerprintSaved } from './models/test-tasks-store'
import { FetchModelsSheet } from './models/FetchModelsSheet'
import { FilterSortSheet, type PageSizeValue } from './models/FilterSortSheet'
import {
  ALL_CUSTOM,
  bindingsOf,
  buildCustomView,
  isCustomProviderId,
  modelMatches,
  modelRowId,
  rowEnabled,
  rowKeyOf,
  scopeData,
  sortModels,
  type ModelSort,
  type ModelSourceFilter,
  type ModelStateFilter,
  type ModelVisibilityFilter,
} from './models/model-domain'
import { ModelCard } from './models/ModelCard'
import { ModelDetailSheet, type DetailTab } from './models/ModelDetailSheet'
import { ProviderPickerSheet } from './models/ProviderPickerSheet'
import { ConfirmSheet, InlinePicker } from './models/shared'
import { useModelMutations } from './models/useModelMutations'

const PROVIDER_STORAGE_KEY = 'agent2api.mobile.models.provider'
const FILTERS_STORAGE_KEY = 'agent2api.mobile.models.filters.v1'

type SavedFilters = {
  stateFilter: ModelStateFilter
  visibilityFilter: ModelVisibilityFilter
  sourceFilter: ModelSourceFilter
  sort: ModelSort
}

function readSavedProvider(): string {
  try {
    return localStorage.getItem(PROVIDER_STORAGE_KEY) || 'all'
  } catch {
    return 'all'
  }
}

function readSavedFilters(): SavedFilters {
  const fallback: SavedFilters = { stateFilter: 'all', visibilityFilter: 'visible', sourceFilter: 'all', sort: 'default' }
  try {
    const raw = JSON.parse(localStorage.getItem(FILTERS_STORAGE_KEY) || '{}')
    return {
      stateFilter: ['all', 'enabled', 'disabled', 'mapped'].includes(raw?.stateFilter) ? raw.stateFilter : fallback.stateFilter,
      visibilityFilter: ['visible', 'all', 'hidden', 'undeclared'].includes(raw?.visibilityFilter) ? raw.visibilityFilter : fallback.visibilityFilter,
      sourceFilter: ['all', 'remote', 'builtin', 'manual'].includes(raw?.sourceFilter) ? raw.sourceFilter : fallback.sourceFilter,
      sort: ['default', 'rate-asc', 'rate-desc', 'price-asc', 'price-desc'].includes(raw?.sort) ? raw.sort : fallback.sort,
    }
  } catch {
    return fallback
  }
}

export function ModelsView({ active = true }: { active?: boolean }) {
  const { server, revision, navTabs, session, sheet } = useStore()
  const initialFilters = useMemo(() => readSavedFilters(), [])

  const [manage, setManage] = useState<ManageView | null>(null)
  const [customProviders, setCustomProviders] = useState<CustomProviderRecord[]>([])
  const [fingerprints, setFingerprints] = useState<Map<string, SavedFingerprintRecord>>(new Map())
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [selectedProvider, setSelectedProvider] = useState(readSavedProvider)
  const [stateFilter, setStateFilter] = useState<ModelStateFilter>(initialFilters.stateFilter)
  const [visibilityFilter, setVisibilityFilter] = useState<ModelVisibilityFilter>(initialFilters.visibilityFilter)
  const [sourceFilter, setSourceFilter] = useState<ModelSourceFilter>(initialFilters.sourceFilter)
  const [sort, setSort] = useState<ModelSort>(initialFilters.sort)
  const [keyword, setKeyword] = useState('')
  const [pageSize, setPageSize] = useState<PageSizeValue>(50)
  const [page, setPage] = useState(1)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())

  const [providerPickerOpen, setProviderPickerOpen] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [fetchModal, setFetchModal] = useState<{ autoFetch: boolean } | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [batchActionOpen, setBatchActionOpen] = useState(false)
  const [detailRef, setDetailRef] = useState<{ provider: string; id: string; tab: DetailTab } | null>(null)

  const loadModels = useCallback(async (signal?: AbortSignal, showSpinner = false) => {
    const id = serverIdentity()
    if (!server?.base) return
    if (showSpinner) setLoading(true)
    try {
      const [res, customRes] = await Promise.all([
        fetchManageModels(signal),
        fetchCustomProviders(signal).catch(() => ({ providers: [] as CustomProviderRecord[] })),
      ])
      if (signal?.aborted || serverIdentity() !== id) return
      const customs = Array.isArray(customRes?.providers) ? customRes.providers : []
      syncProviderLabels([
        ...(res.providers || []).map(p => ({ provider: p.provider, providerLabel: p.providerLabel })),
        ...customs.map(cp => ({ provider: cp.id, providerLabel: cp.name || cp.id })),
      ])
      if (res?.pricingSettings) {
        syncPricingDisplay({
          currency: res.pricingSettings.currency,
          exchangeRate: res.pricingSettings.fx?.rate,
          fx: res.pricingSettings.fx as never,
        })
      }
      setManage(res)
      setCustomProviders(customs)
      setLoadError('')
    } catch (err) {
      if (signal?.aborted) return
      setLoadError(err instanceof Error ? err.message : t('加载模型列表失败'))
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [server?.base])

  const reload = useCallback(async () => {
    await loadModels(undefined, false)
  }, [loadModels])

  useEffect(() => {
    if (!active) return
    const ac = new AbortController()
    void loadModels(ac.signal, true)
    return () => ac.abort()
  }, [loadModels, revision, active])

  const loadFingerprints = useCallback(async () => {
    try {
      const res = await fetchFingerprintRecords()
      const map = new Map<string, SavedFingerprintRecord>()
      for (const r of res?.records || []) {
        if (r?.provider && r.model) map.set(`${r.provider}\u0001${r.model.toLowerCase()}`, r)
      }
      setFingerprints(map)
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    void loadFingerprints()
  }, [loadFingerprints, server?.base])

  // 后台指纹任务完成时实时更新卡片上的指纹徽章（即使弹窗已关闭）
  useEffect(() => subscribeFingerprintSaved(rec => {
    setFingerprints(prev => {
      const next = new Map(prev)
      next.set(`${rec.provider}\u0001${rec.model.toLowerCase()}`, rec)
      return next
    })
  }), [])

  // 全局弹窗（测试 / 计价）关闭后重拉模型与指纹记录，让卡片价格、绑定与指纹胶囊立即刷新
  const prevGlobalSheet = useRef(sheet)
  useEffect(() => {
    const prev = prevGlobalSheet.current
    prevGlobalSheet.current = sheet
    if (prev && !sheet && (prev.kind === 'model-test' || prev.kind === 'batch-test' || prev.kind === 'pricing')) {
      void reload()
      if (prev.kind === 'model-test' || prev.kind === 'batch-test') void loadFingerprints()
    }
  }, [sheet, reload, loadFingerprints])

  // 筛选持久化
  useEffect(() => {
    try {
      localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify({ stateFilter, visibilityFilter, sourceFilter, sort }))
    } catch { /* ignore */ }
  }, [stateFilter, visibilityFilter, sourceFilter, sort])

  const customList = useMemo(() => customProviders.filter(c => isCustomProviderId(c.id)), [customProviders])

  // 提供商合法性兜底：选中的提供商已被删除时回落全部
  useEffect(() => {
    if (!manage && !customList.length) return
    if (selectedProvider === 'all' || selectedProvider === ALL_CUSTOM) return
    const inBuiltin = (manage?.providers || []).some(p => p.provider === selectedProvider)
      || (manage?.models || []).some(m => m.provider === selectedProvider)
    const inCustom = customList.some(c => c.id === selectedProvider)
    if (!inBuiltin && !inCustom) setSelectedProvider('all')
  }, [selectedProvider, manage, customList])

  useEffect(() => {
    try {
      localStorage.setItem(PROVIDER_STORAGE_KEY, selectedProvider)
    } catch { /* ignore */ }
  }, [selectedProvider])

  // 切筛选/提供商/搜索回第一页并清空勾选
  useEffect(() => {
    setPage(1)
    setSelectedKeys(new Set())
  }, [selectedProvider, stateFilter, visibilityFilter, sourceFilter, sort, keyword])

  const isCustomScope = isCustomProviderId(selectedProvider) || selectedProvider === ALL_CUSTOM
  const scope = useMemo(() => scopeData(selectedProvider, manage, customProviders), [selectedProvider, manage, customProviders])

  // 模型清单刷新后剔除已失效的勾选 key，避免残留空选择
  useEffect(() => {
    const validKeys = new Set(scope.models.map(rowKeyOf))
    setSelectedKeys(prev => {
      if (prev.size === 0) return prev
      const next = new Set([...prev].filter(k => validKeys.has(k)))
      return next.size !== prev.size ? next : prev
    })
  }, [scope.models])

  const builtinStats = useMemo(() => {
    const map = new Map<string, { label: string; n: number }>()
    for (const p of manage?.providers || []) {
      if (p.provider && !isCustomProviderId(p.provider)) map.set(p.provider, { label: p.providerLabel || p.provider, n: 0 })
    }
    for (const m of manage?.models || []) {
      const pid = m.provider || ''
      if (!pid || isCustomProviderId(pid)) continue
      const e = map.get(pid) || { label: m.providerLabel || pid, n: 0 }
      e.n++
      map.set(pid, e)
    }
    return map
  }, [manage?.providers, manage?.models])

  const titleInfo = useMemo(() => {
    if (selectedProvider === 'all') {
      return { label: t('全部内置模型'), sub: t('全部（{n} 家）', { n: builtinStats.size }) }
    }
    if (selectedProvider === ALL_CUSTOM) {
      return { label: t('自定义 · 全部'), sub: `${customList.length} ${t('家自定义提供商')}` }
    }
    if (isCustomProviderId(selectedProvider)) {
      const cp = customList.find(c => c.id === selectedProvider)
      return { label: cp?.name || selectedProvider, sub: cp?.baseUrl || t('自定义提供商') }
    }
    const entry = builtinStats.get(selectedProvider)
    return { label: entry?.label || providerDisplayName(selectedProvider), sub: t('内置提供商') }
  }, [selectedProvider, builtinStats, customList])

  const providerModels = useMemo(
    () => selectedProvider === 'all' || selectedProvider === ALL_CUSTOM
      ? scope.models
      : scope.models.filter(m => (m.provider || '') === selectedProvider),
    [scope.models, selectedProvider],
  )
  const enabledCount = useMemo(() => providerModels.filter(m => rowEnabled(m, scope.mappings)).length, [providerModels, scope.mappings])
  const mappedCount = useMemo(() => providerModels.filter(m => (m.aliases || []).length > 0).length, [providerModels])

  const sortedModels = useMemo(() => {
    const filtered = scope.models.filter(m => modelMatches(m, scope.mappings, {
      keyword,
      providerId: selectedProvider,
      stateFilter,
      visibilityFilter: isCustomScope ? 'all' : visibilityFilter,
      sourceFilter: isCustomScope ? 'all' : sourceFilter,
    }))
    const fxRate = Number(manage?.pricingSettings?.fx?.rate) || 7.2
    return sortModels(filtered, scope.mappings, sort, fxRate)
  }, [scope.models, scope.mappings, keyword, selectedProvider, stateFilter, visibilityFilter, sourceFilter, sort, isCustomScope, manage?.pricingSettings])

  const totalFiltered = sortedModels.length
  const pageCount = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(totalFiltered / pageSize))
  const safePage = Math.min(Math.max(1, page), pageCount)
  const pageItems = useMemo(() => (
    pageSize === 'all' ? sortedModels : sortedModels.slice((safePage - 1) * pageSize, safePage * pageSize)
  ), [sortedModels, pageSize, safePage])

  type Section = { key: string; label: string; items: ManageModel[]; collapsible: boolean }
  const sections = useMemo<Section[]>(() => {
    const grouped = selectedProvider === 'all' || selectedProvider === ALL_CUSTOM
    if (!grouped) {
      return [{ key: '__flat__', label: '', items: pageItems, collapsible: false }]
    }
    const groupOrder = new Map<string, number>()
    let idx = 0
    for (const m of scope.models) {
      const p = m.provider || ''
      if (!groupOrder.has(p)) groupOrder.set(p, idx++)
    }
    const buckets = new Map<string, ManageModel[]>()
    for (const m of pageItems) {
      const p = m.provider || ''
      const arr = buckets.get(p) || []
      arr.push(m)
      buckets.set(p, arr)
    }
    const keys = [...buckets.keys()].sort((a, b) => (groupOrder.get(a) ?? 999) - (groupOrder.get(b) ?? 999))
    return keys.map(pid => {
      const first = buckets.get(pid)?.[0]
      return {
        key: pid,
        label: providerDisplayName(pid, first?.providerLabel),
        items: buckets.get(pid) || [],
        collapsible: true,
      }
    })
  }, [selectedProvider, pageItems, scope.models])

  const activeFilterCount = (!isCustomScope && visibilityFilter !== 'visible' ? 1 : 0)
    + (!isCustomScope && sourceFilter !== 'all' ? 1 : 0)
    + (sort !== 'default' ? 1 : 0)

  const resetAllFilters = () => {
    setStateFilter('all')
    setVisibilityFilter('visible')
    setSourceFilter('all')
    setSort('default')
    setKeyword('')
    setPageSize(50)
  }

  const mutations = useModelMutations({
    customProviders,
    setCustomProviders,
    setManage,
    reload,
  })

  const mappingsForModel = useCallback((m: ManageModel): ManageMapping[] => {
    const pid = m.provider || ''
    if (isCustomProviderId(pid)) {
      const cp = customProviders.find(c => c.id === pid)
      return cp ? buildCustomView(cp).mappings : []
    }
    return manage?.mappings || []
  }, [customProviders, manage?.mappings])

  const detailModel = useMemo(() => {
    if (!detailRef) return null
    const domain = scopeData(detailRef.provider, manage, customProviders)
    return domain.models.find(m => (m.provider || '') === detailRef.provider && modelRowId(m) === detailRef.id) || null
  }, [detailRef, manage, customProviders])

  const openDetail = useCallback((m: ManageModel, tab: DetailTab = 'mapping') => {
    setDetailRef({ provider: m.provider || '', id: modelRowId(m), tab })
  }, [])

  const handleMasterToggle = async (m: ManageModel, next: boolean) => {
    try {
      const ok = await mutations.setMasterEnabled(m, next, mappingsForModel(m))
      if (ok === false) return
      store.toast(next ? t('已启用模型 {id}', { id: modelRowId(m) }) : t('已停用模型 {id}', { id: modelRowId(m) }), 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('修改模型状态失败'), 'danger')
      void reload()
    }
  }

  const handleBindingToggle = async (m: ManageModel, b: ReturnType<typeof bindingsOf>[number], next: boolean) => {
    try {
      await mutations.setBinding(m, b.alias, { enabled: next }, b.target)
      store.toast(next ? t('已启用映射 {alias}', { alias: b.alias }) : t('已关闭映射 {alias}', { alias: b.alias }), 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('切换映射失败'), 'danger')
    }
  }

  // 批量选择
  const selectedModels = useMemo(() => scope.models.filter(m => selectedKeys.has(rowKeyOf(m))), [scope.models, selectedKeys])
  const selectedTargets = useMemo(
    () => selectedModels.map(m => ({ model: m, bindings: bindingsOf(m, scope.mappings) })),
    [selectedModels, scope.mappings],
  )
  const visibleKeys = sortedModels.map(rowKeyOf)
  const allVisiblePicked = visibleKeys.length > 0 && visibleKeys.every(k => selectedKeys.has(k))
  const pageKeys = pageItems.map(rowKeyOf)
  const allPagePicked = pageKeys.length > 0 && pageKeys.every(k => selectedKeys.has(k))

  const togglePick = (m: ManageModel, next: boolean) => {
    const key = rowKeyOf(m)
    setSelectedKeys(prev => {
      const s = new Set(prev)
      if (next) s.add(key)
      else s.delete(key)
      return s
    })
  }

  const quickBatchToggle = async (enabled: boolean) => {
    if (!selectedTargets.length) return
    const conflict = sharedAliasConflict(selectedTargets)
    if (conflict) {
      store.toast(t('所选模型含同一提供商的同名绑定「{id}」，请分别启用，避免相互关闭', { id: conflict }), 'danger')
      return
    }
    const res = await mutations.batchBindings(selectedTargets, { enabled })
    if (res.failed === 0) {
      store.toast(t('已批量{action} {n} 个模型', { action: enabled ? t('启用') : t('禁用'), n: res.ok }), 'success')
      setSelectedKeys(new Set())
    } else {
      store.toast(t('批量操作：成功 {ok} 个，失败 {fail} 个（{err}）', { ok: res.ok, fail: res.failed, err: res.firstError }), 'danger')
    }
  }

  const accounts = useMemo(
    () => ((session?.accounts?.accounts || []) as Array<{ id: string; provider?: string; name?: string; displayName?: string; nickname?: string; email?: string; enabled?: boolean; available?: boolean; hasCredentials?: boolean }>),
    [session?.accounts?.accounts],
  )
  const hasAvailableAccount = useCallback((pid: string) =>
    accounts.some(a => a.provider === pid && a.enabled !== false && a.available !== false && a.hasCredentials !== false),
  [accounts])

  const specificProvider = selectedProvider !== 'all' && selectedProvider !== ALL_CUSTOM
  const providerPricingRule = specificProvider
    ? manage?.pricingSettings?.providerPricing?.[selectedProvider]
    : undefined
  const rateTag = providerPricingRule?.priceRate
    ? ` ×${providerPricingRule.priceRate}`
    : providerPricingRule?.rateWindows?.length
      ? ` ${providerPricingRule.rateWindows.length}${t('时段')}`
      : ''

  const stickyHeader = (
    <>
      <button type='button' className='mm-provider-bar' onClick={() => setProviderPickerOpen(true)} aria-label={t('切换提供商')}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1 }}>
          {selectedProvider === 'all' || selectedProvider === ALL_CUSTOM ? (
            <span className='fc-icon-badge' style={{ width: 32, height: 32, borderRadius: 10 }}>
              <GlyphIcon name='cube' size={17} />
            </span>
          ) : (
            <ProviderAvatar provider={selectedProvider} label={titleInfo.label} size={32} />
          )}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className='mm-provider-title'>{titleInfo.label}</div>
            <div className='mm-provider-meta'>
              {t('{n} 个模型 · 已启用 {e} · 有映射 {m}', { n: providerModels.length, e: enabledCount, m: mappedCount })}
            </div>
          </div>
        </div>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: 'var(--fc-primary)', fontSize: 12, fontWeight: 600, flex: 'none' }}>
          {t('切换')}
          <GlyphIcon name='chevron-down' size={14} />
        </span>
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <SegmentedControl
            value={stateFilter}
            onChange={setStateFilter}
            options={[
              { id: 'all', label: t('全部') },
              { id: 'enabled', label: t('已启用') },
              { id: 'disabled', label: t('已禁用') },
              { id: 'mapped', label: t('有映射') },
            ]}
            inCard
          />
        </div>
        <button
          type='button'
          className={`mm-filter-btn ${activeFilterCount > 0 ? 'is-active' : ''}`}
          style={{ width: 38, height: 38 }}
          aria-label={t('筛选与排序')}
          title={t('筛选与排序')}
          onClick={() => setFilterOpen(true)}
        >
          <GlyphIcon name='filter' size={18} />
          {activeFilterCount > 0 ? <span className='mm-filter-badge'>{activeFilterCount}</span> : null}
        </button>
      </div>

      <div style={{ marginTop: 8 }}>
        <SearchField value={keyword} onChange={setKeyword} placeholder={t('搜索模型 ID / 名称 / 映射名…')} />
      </div>
    </>
  )

  const dangling = scope.mappings.filter(m => m.dangling === true)

  return (
    <CommonScaffold
      title={t('模型管理')}
      onBack={navTabs.includes('models') ? undefined : () => store.returnFromSubPage()}
      actions={
        <button
          type='button'
          className='fc-tonal-icon-btn'
          title={t('别名映射总览')}
          aria-label={t('别名映射总览')}
          onClick={() => store.openSheet({ kind: 'model-mappings' })}
        >
          <GlyphIcon name='route' size={18} />
        </button>
      }
      stickyHeader={stickyHeader}
    >
      {/* 对齐 Web 头部操作按钮 */}
      <div className='mm-active-chips' style={{ marginBottom: 2 }}>
        <button type='button' className='mm-action-pill is-primary' onClick={() => setFetchModal({ autoFetch: false })}>
          <GlyphIcon name='refresh' size={14} />
          <span>{t('获取模型')}</span>
        </button>
        <button type='button' className='mm-action-pill' onClick={() => setAddOpen(true)}>
          <GlyphIcon name='plus' size={14} />
          <span>{t('添加模型')}</span>
        </button>
        {specificProvider ? (
          <button
            type='button'
            className='mm-action-pill'
            onClick={() => store.openSheet({ kind: 'pricing', provider: selectedProvider, tab: 'provider' })}
          >
            <GlyphIcon name='dollar' size={14} />
            <span>{t('计价倍率')}{rateTag}</span>
          </button>
        ) : null}
      </div>

      {activeFilterCount > 0 || keyword.trim() ? (
        <div className='mm-active-chips'>
          {!isCustomScope && visibilityFilter !== 'visible' ? (
            <button type='button' className='mm-active-chip' onClick={() => setVisibilityFilter('visible')}>
              {visibilityFilter === 'all' ? t('全部可见性模型') : visibilityFilter === 'hidden' ? t('仅官方不展示') : t('未声明可见性')} ×
            </button>
          ) : null}
          {!isCustomScope && sourceFilter !== 'all' ? (
            <button type='button' className='mm-active-chip' onClick={() => setSourceFilter('all')}>
              {sourceFilter === 'remote' ? t('远程目录') : sourceFilter === 'builtin' ? t('内置静态表') : t('手动登记')} ×
            </button>
          ) : null}
          {sort !== 'default' ? (
            <button type='button' className='mm-active-chip' onClick={() => setSort('default')}>
              {sort === 'rate-asc' ? t('倍率从低到高') : sort === 'rate-desc' ? t('倍率从高到低') : sort === 'price-asc' ? t('输入价从低到高') : t('输入价从高到低')} ×
            </button>
          ) : null}
          <button type='button' className='mm-active-chip' style={{ background: 'transparent', color: 'var(--fc-text-secondary)' }} onClick={resetAllFilters}>
            {t('清除筛选')}
          </button>
        </div>
      ) : null}

      {selectedModels.length > 0 ? (
        <div className='mm-batch-bar'>
          <div className='mm-summary-row'>
            <span style={{ color: 'var(--fc-primary)', fontWeight: 700 }}>{t('已选 {n} 个模型', { n: selectedModels.length })}</span>
            <div style={{ display: 'flex', gap: 10, fontSize: 12 }}>
              <button type='button' style={{ border: 'none', background: 'transparent', color: 'var(--fc-primary)', cursor: 'pointer', padding: 0 }} onClick={() => setSelectedKeys(prev => {
                const next = new Set(prev)
                if (allVisiblePicked) for (const k of visibleKeys) next.delete(k)
                else for (const k of visibleKeys) next.add(k)
                return next
              })}>
                {allVisiblePicked ? t('取消全选') : t('全选筛选结果（{n}）', { n: visibleKeys.length })}
              </button>
              <button type='button' style={{ border: 'none', background: 'transparent', color: 'var(--fc-text-secondary)', cursor: 'pointer', padding: 0 }} onClick={() => setSelectedKeys(new Set())}>
                {t('取消勾选')}
              </button>
            </div>
          </div>
          <div className='mm-batch-actions'>
            <button type='button' className='fc-btn is-sm is-primary is-pill' onClick={() => store.openSheet({ kind: 'batch-test', models: selectedModels, mode: 'connectivity' })}>
              <GlyphIcon name='bolt' size={12} />
              <span>{t('批量测试')}</span>
            </button>
            <button type='button' className='fc-btn is-sm is-tonal is-pill' onClick={() => store.openSheet({ kind: 'batch-test', models: selectedModels, mode: 'fingerprint' })}>
              {t('批量指纹')}
            </button>
            <button type='button' className='fc-btn is-sm is-pill' onClick={() => void quickBatchToggle(true)}>{t('批量启用')}</button>
            <button type='button' className='fc-btn is-sm is-pill' onClick={() => void quickBatchToggle(false)}>{t('批量禁用')}</button>
            <button type='button' className='fc-btn is-sm is-pill' onClick={() => setBatchActionOpen(true)}>{t('更多操作…')}</button>
          </div>
        </div>
      ) : null}

      <div className='mm-summary-row'>
        <span>
          {keyword.trim() || stateFilter !== 'all' || activeFilterCount > 0
            ? t('筛选出 {shown} / 共 {total} 个模型', { shown: totalFiltered, total: providerModels.length })
            : t('共 {n} 个模型', { n: totalFiltered })}
        </span>
        {totalFiltered > pageItems.length ? (
          <button type='button' style={{ border: 'none', background: 'transparent', color: 'var(--fc-primary)', fontWeight: 600, fontSize: 12, cursor: 'pointer', padding: 0 }} onClick={() => setSelectedKeys(prev => {
            const next = new Set(prev)
            for (const k of pageKeys) next.add(k)
            return next
          })}>
            {allPagePicked ? t('本页已勾选') : t('勾选本页（{n}）', { n: pageItems.length })}
          </button>
        ) : null}
      </div>

      {loading && !manage ? (
        <div className='fc-common-card' style={{ alignItems: 'center', padding: '30px 16px', color: 'var(--fc-text-secondary)', fontSize: 13 }}>
          <span className='fc-inline-loading'><span className='fc-inline-spinner' />{t('正在加载模型目录…')}</span>
        </div>
      ) : loadError && !manage ? (
        <EmptyBlock
          icon='alert'
          title={t('模型目录加载失败')}
          description={loadError}
          action={<button type='button' className='fc-btn is-primary is-sm is-pill' onClick={() => void reload()}>{t('重试')}</button>}
        />
      ) : isCustomProviderId(selectedProvider) && !customList.some(c => c.id === selectedProvider) && customProviders.length > 0 ? (
        <EmptyBlock
          icon='cube'
          title={t('该自定义提供商已被删除')}
          description={t('可以切回「全部内置」查看内置模型目录。')}
          action={<button type='button' className='fc-btn is-primary is-sm is-pill' onClick={() => setSelectedProvider('all')}>{t('返回全部')}</button>}
        />
      ) : totalFiltered === 0 ? (
        <EmptyBlock
          icon='cube'
          title={providerModels.length === 0 ? (isCustomScope ? t('该范围还没有模型') : t('暂无可管理模型')) : t('没有找到匹配的模型')}
          description={
            providerModels.length === 0
              ? isCustomScope
                ? t('点击上方「获取模型」从自定义上游拉取清单并导入，或点「添加模型」手动登记。')
                : t('点击上方「获取模型」拉取上游模型目录；若某家没有模型，请先添加并启用该提供商的账号。')
              : t('当前筛选条件下没有模型，试试切换状态标签或清除筛选条件。')
          }
          action={
            providerModels.length === 0 ? (
              <button type='button' className='fc-btn is-primary is-pill is-sm' onClick={() => setFetchModal({ autoFetch: false })}>
                <GlyphIcon name='refresh' size={14} />
                <span>{t('获取模型')}</span>
              </button>
            ) : (
              <button type='button' className='fc-btn is-pill is-sm' onClick={resetAllFilters}>{t('清除筛选条件')}</button>
            )
          }
        />
      ) : (
        <>
          {sections.map(section => {
            const collapsed = section.collapsible && collapsedGroups.has(section.key) && !keyword.trim() && stateFilter === 'all' && !activeFilterCount
            return (
              <div key={section.key} style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {section.collapsible ? (
                  <button
                    type='button'
                    className='mm-group-head'
                    style={{ border: 'none', background: 'transparent', width: '100%', textAlign: 'left', cursor: 'pointer' }}
                    onClick={() => setCollapsedGroups(prev => {
                      const s = new Set(prev)
                      if (s.has(section.key)) s.delete(section.key)
                      else s.add(section.key)
                      return s
                    })}
                  >
                    <span>{section.label} <span className='mm-group-head-sub'>· {t('{n} 个模型', { n: section.items.length })}</span></span>
                    <GlyphIcon name={collapsed ? 'chevron-right' : 'chevron-down'} size={14} />
                  </button>
                ) : null}
                {collapsed
                  ? null
                  : section.items.map(m => (
                    <ModelCard
                      key={rowKeyOf(m)}
                      model={m}
                      mappings={mappingsForModel(m)}
                      selected={selectedKeys.has(rowKeyOf(m))}
                      fingerprint={fingerprints.get(`${m.provider || ''}\u0001${modelRowId(m).toLowerCase()}`)}
                      showProvider={selectedProvider === 'all' || selectedProvider === ALL_CUSTOM}
                      onTogglePick={next => togglePick(m, next)}
                      onOpenDetail={tab => openDetail(m, tab)}
                      onMasterToggle={next => void handleMasterToggle(m, next)}
                      onBindingToggle={(b, next) => void handleBindingToggle(m, b, next)}
                      onRemoveBinding={async b => {
                        try {
                          await mutations.removeBinding(m, b.alias, b.target)
                          store.toast(t('已删除映射 {alias}', { alias: b.alias }), 'success')
                        } catch (err) {
                          store.toast(err instanceof Error ? err.message : t('删除映射失败'), 'danger')
                          throw err
                        }
                      }}
                      onOpenTest={() => store.openSheet({ kind: 'model-test', model: m, initialMode: 'connectivity' })}
                      onOpenFingerprint={() => store.openSheet({ kind: 'model-test', model: m, initialMode: 'fingerprint' })}
                    />
                  ))}
              </div>
            )
          })}

          {/* 分页栏（对齐 Web TableFooter） */}
          <div className='fc-common-card' style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 12px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11.5, color: 'var(--fc-text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
              {pageSize === 'all'
                ? t('共 {n} 条 · 已显示全部', { n: totalFiltered })
                : t('共 {n} 条 · 第 {s}–{e} 条', { n: totalFiltered, s: totalFiltered ? (safePage - 1) * pageSize + 1 : 0, e: Math.min(totalFiltered, safePage * pageSize) })}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div style={{ width: 86 }}>
                <InlinePicker
                  value={String(pageSize)}
                  options={[
                    { value: '20', label: '20 条' },
                    { value: '50', label: '50 条' },
                    { value: '100', label: '100 条' },
                    { value: '200', label: '200 条' },
                    { value: 'all', label: t('全部') },
                  ]}
                  title={t('每页条数')}
                  onSelect={next => {
                    setPageSize(next === 'all' ? 'all' : Number(next))
                    setPage(1)
                  }}
                />
              </div>
              {pageSize !== 'all' && pageCount > 1 ? (
                <>
                  <button type='button' className='fc-btn is-sm' disabled={safePage <= 1} onClick={() => {
                    setPage(p => Math.max(1, p - 1))
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                    document.querySelector('.fc-scroll-body')?.scrollTo({ top: 0, behavior: 'smooth' })
                  }}>
                    {t('上一页')}
                  </button>
                  <span className='mm-hint fc-mono'>{safePage}/{pageCount}</span>
                  <button type='button' className='fc-btn is-sm' disabled={safePage >= pageCount} onClick={() => {
                    setPage(p => Math.min(pageCount, p + 1))
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                    document.querySelector('.fc-scroll-body')?.scrollTo({ top: 0, behavior: 'smooth' })
                  }}>
                    {t('下一页')}
                  </button>
                </>
              ) : null}
            </div>
          </div>
        </>
      )}

      {/* 未挂载的模型映射（对齐 Web DanglingMappings） */}
      {dangling.length > 0 ? (
        <DanglingMappingsCard
          items={dangling}
          onRemove={async item => {
            await mutations.removeBinding({ id: item.target, provider: item.provider }, item.alias || '', item.target)
          }}
        />
      ) : null}

      {providerPickerOpen ? (
        <ProviderPickerSheet
          currentProvider={selectedProvider}
          manage={manage}
          customProviders={customList}
          onSelect={next => setSelectedProvider(next)}
          onReload={reload}
          onCreatedCustom={async prevIds => {
            const fresh = await fetchCustomProviders()
            const list = (fresh?.providers || []).filter(cp => isCustomProviderId(cp.id))
            setCustomProviders(list)
            const created = list.find(cp => cp.id && !prevIds.includes(cp.id)) || list[list.length - 1]
            if (created?.id) {
              setSelectedProvider(created.id)
              setProviderPickerOpen(false)
              setFetchModal({ autoFetch: true })
            }
            await reload()
          }}
          onClose={() => setProviderPickerOpen(false)}
        />
      ) : null}

      {filterOpen ? (
        <FilterSortSheet
          isCustomScope={isCustomScope}
          stateFilter={stateFilter}
          visibilityFilter={visibilityFilter}
          sourceFilter={sourceFilter}
          sort={sort}
          pageSize={pageSize}
          onStateFilter={setStateFilter}
          onVisibilityFilter={setVisibilityFilter}
          onSourceFilter={setSourceFilter}
          onSort={setSort}
          onPageSize={next => { setPageSize(next); setPage(1) }}
          onReset={resetAllFilters}
          onClose={() => setFilterOpen(false)}
        />
      ) : null}

      {fetchModal ? (
        <FetchModelsSheet
          initialProvider={selectedProvider}
          customProviders={customList}
          manage={manage}
          accounts={accounts}
          autoFetch={fetchModal.autoFetch}
          onManageUpdate={view => setManage(view)}
          onReload={reload}
          onClose={() => setFetchModal(null)}
        />
      ) : null}

      {addOpen ? (
        <AddModelSheet
          initialProvider={selectedProvider}
          manage={manage}
          customProviders={customList}
          accountProviders={(session?.accounts?.providers || []).map(p => ({ id: p.id, label: p.label }))}
          hasAvailableAccount={hasAvailableAccount}
          mutations={mutations}
          onClose={() => setAddOpen(false)}
        />
      ) : null}

      {batchActionOpen ? (
        <BatchActionSheet
          targets={selectedTargets}
          viewReasoningLevels={manage?.reasoningLevels}
          mutations={mutations}
          onDone={() => setSelectedKeys(new Set())}
          onClose={() => setBatchActionOpen(false)}
        />
      ) : null}



      {detailRef && detailModel ? (
        <ModelDetailSheet
          model={detailModel}
          mappings={mappingsForModel(detailModel)}
          shownModels={sortedModels}
          customProviders={customList}
          viewReasoningLevels={manage?.reasoningLevels}
          initialTab={detailRef.tab}
          mutations={mutations}
          onNavigate={next => setDetailRef(prev => prev ? { ...prev, provider: next.provider || '', id: modelRowId(next) } : null)}
          onClose={() => setDetailRef(null)}
          onOpenTest={m => store.openSheet({ kind: 'model-test', model: m, initialMode: 'connectivity' })}
        />
      ) : null}
    </CommonScaffold>
  )
}

function DanglingMappingsCard({
  items,
  onRemove,
}: {
  items: ManageMapping[]
  onRemove: (item: ManageMapping) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [confirmAll, setConfirmAll] = useState(false)
  const [confirmItem, setConfirmItem] = useState<ManageMapping | null>(null)

  return (
    <div className='fc-common-card' style={{ borderColor: 'var(--fc-warning)', background: 'var(--fc-card)', gap: 8 }}>
      <div className='mm-bind-top'>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>{t('未挂载的模型映射')}</span>
          <TonalChip tone='warning'>{items.length}</TonalChip>
        </div>
        <button type='button' className='fc-btn is-danger is-sm is-pill' disabled={busy} onClick={() => setConfirmAll(true)}>
          {t('全部删除')}
        </button>
      </div>
      <div className='mm-hint'>{t('这些映射的目标模型已不在目录清单里，不会出现在 /v1/models。删除后同名别名才能重新绑定。')}</div>
      {items.map(item => (
        <div key={`${item.alias}-${item.target}-${item.provider}`} className='mm-field-row' style={{ padding: '6px 0', borderTop: '1px solid var(--fc-divider)' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className='fc-mono' style={{ fontSize: 12.5, fontWeight: 700, wordBreak: 'break-all' }}>
              {item.alias === item.target ? `${item.alias}（${t('默认绑定')}）` : `${item.alias} → ${item.target}`}
            </div>
            <div className='mm-hint'>
              {providerDisplayName(item.provider)} · {item.carried === false ? t('目标已下线') : t('未接入')}
            </div>
          </div>
          <button
            type='button'
            className='fc-btn is-danger is-sm'
            disabled={busy}
            onClick={() => setConfirmItem(item)}
          >
            {t('删除')}
          </button>
        </div>
      ))}

      {confirmItem ? (
        <ConfirmSheet
          title={t('删除这条未挂载映射？')}
          message={`${confirmItem.alias} → ${confirmItem.target}`}
          confirmLabel={t('删除')}
          danger
          busy={busy}
          onConfirm={async () => {
            setBusy(true)
            try {
              await onRemove(confirmItem)
              setConfirmItem(null)
            } catch (err) {
              store.toast(err instanceof Error ? err.message : t('删除失败'), 'danger')
            } finally {
              setBusy(false)
            }
          }}
          onClose={() => setConfirmItem(null)}
        />
      ) : null}

      {confirmAll ? (
        <ConfirmSheet
          title={t('全部删除 {n} 条未挂载映射？', { n: items.length })}
          message={t('将逐条删除当前未挂载的所有映射规则。')}
          confirmLabel={t('全部删除')}
          danger
          busy={busy}
          onConfirm={async () => {
            setBusy(true)
            let failed = 0
            for (const item of items) {
              try {
                await onRemove(item)
              } catch {
                failed++
              }
            }
            setBusy(false)
            setConfirmAll(false)
            store.toast(failed ? t('部分映射删除失败（{n} 条）', { n: failed }) : t('已清理全部未挂载映射'), failed ? 'danger' : 'success')
          }}
          onClose={() => setConfirmAll(false)}
        />
      ) : null}
    </div>
  )
}
