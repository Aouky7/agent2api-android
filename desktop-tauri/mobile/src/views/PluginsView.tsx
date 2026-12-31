import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  changeScriptPlugin,
  checkPluginUpdates,
  checkScriptUpdates,
  confirmThirdParty,
  deleteTaskPlugin,
  fetchCollectors,
  fetchPluginProgress,
  fetchPluginsInstalled,
  fetchPluginsStore,
  installCollectorFromStore,
  installPluginFromRelease,
  installScriptPlugin,
  installTaskPluginFromStore,
  patchTaskPlugin,
  prepareThirdParty,
  refreshPluginRelease,
  reloadPlugin,
  setCollectorEnabled,
  setPluginEnabled,
  setPluginProviderEnabled,
  uninstallCollector,
  uninstallPlugin,
  updatePlugin,
  type CollectorsPayload,
  type PluginOperation,
  type PluginPack,
  type PluginStoreItem,
  type PluginsInstalledPayload,
  type PluginsStorePayload,
  type ScriptOperation,
  type ScriptPackage,
  type ScriptRecommendation,
  type TaskPluginStoreItem,
  type ThirdPartyPrepareResult,
} from '../core/api-plugins'
import { fetchTaskPlugins } from '../core/api-task-plugins'
import { formatNumber } from '../core/format'
import { t } from '../core/i18n'
import { serverIdentity } from '../core/servers'
import { store, useStore } from '../core/store'
import {
  BottomSheet,
  CommonScaffold,
  CommonSwitch,
  EmptyBlock,
  SectionHeader,
  TonalChip,
  TonalIconButton,
} from '../ui/components'
import { GlyphIcon } from '../ui/icons'
import {
  CollectorDetailSheet,
  ConfirmSheet,
  PluginInstallSheet,
  PluginPackDetailSheet,
  PluginSettingsSheet,
  StoreItemDetailSheet,
  TaskPluginDetailSheet,
  pluginIcon,
  sourceLabel,
  type BusyState,
  type StoreItemDetail,
} from './plugins/PluginSheets'
import { ScriptDetailSheet, ScriptInstallConfirmSheet } from './plugins/ScriptSheets'
import { PluginFilterSheet, type PluginFilterRail } from './plugins/PluginFilterSheet'
import {
  buildCatalogRows,
  countRows,
  filterCatalogRows,
  type AgentTier,
  type CatalogCounts,
  type CatalogEcosystem,
  type CatalogKind,
  type CatalogRow,
  type CatalogSort,
  type CatalogStatus,
  type MagpieTier,
} from './plugins/catalog-rows'
import {
  isRecommendationInstalled,
  recommendedDescription,
  reinstallRequest,
  scriptPluginDescription,
  scriptPluginName,
  scriptSourceLabel,
  updateLabel,
  scriptUpdate as findScriptUpdate,
} from '../../../ui-shared/plugins-script-display'

type Rail = 'installed' | 'updatable' | 'providers' | 'scheduled' | 'collectors' | 'store'
type StoreDetailState =
  | { kind: 'store'; item: PluginStoreItem }
  | { kind: 'task'; item: TaskPluginStoreItem }
  | { kind: 'collector'; item: PluginStoreItem }
  | { kind: 'script'; item: ScriptRecommendation }
type ScriptInstallState = {
  id?: string
  source: string
  version: string
  label: string
  updating: boolean
}
type FilterState = {
  eco: CatalogEcosystem
  agentTier: AgentTier
  magpieTier: MagpieTier
  onlyTrusted: boolean
  installStatus: CatalogStatus
  sortBy: CatalogSort
  storeType: CatalogKind | 'all'
}
const DEFAULT_FILTER: FilterState = {
  eco: 'all',
  agentTier: 'all',
  magpieTier: 'all',
  onlyTrusted: false,
  installStatus: 'all',
  sortBy: 'default',
  storeType: 'all',
}

const RAILS: ReadonlyArray<{ id: Rail; label: string }> = [
  { id: 'installed', label: '已安装' },
  { id: 'updatable', label: '可更新' },
  { id: 'providers', label: '提供商' },
  { id: 'scheduled', label: '定时任务' },
  { id: 'collectors', label: '用量采集' },
  { id: 'store', label: '商店' },
]

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function sameOperation(initial: PluginOperation, current: PluginOperation): boolean {
  if (current.id !== initial.id) return false
  if (initial.operationId) return current.operationId === initial.operationId
  return current.action === initial.action
    && current.version === initial.version
    && (current.updatedAt || 0) >= (initial.updatedAt || 0)
}

function phaseText(pack: PluginPack): { label: string; tone: 'danger' | 'warning' | 'neutral' } | null {
  const phase = pack.startup?.phase
  if (phase === 'failed' || phase === 'timeout') return { label: t('启动异常'), tone: 'danger' }
  if (phase === 'blocked' || phase === 'unsupported') return { label: t('不可用'), tone: 'warning' }
  if (phase && ['queued', 'runtime', 'starting', 'loading', 'waiting', 'registering'].includes(phase)) {
    return { label: t('加载中'), tone: 'neutral' }
  }
  return null
}

function railTitle(rail: Rail): string {
  switch (rail) {
    case 'installed': return t('已安装插件')
    case 'updatable': return t('可更新插件')
    case 'providers': return t('提供商插件')
    case 'scheduled': return t('定时任务插件')
    case 'collectors': return t('用量采集插件')
    case 'store': return t('插件商店')
  }
}

function kindTitle(kind: CatalogKind): string {
  if (kind === 'scheduled_task') return t('定时任务插件')
  if (kind === 'local_collector') return t('用量采集插件')
  return t('提供商插件')
}

function scriptLabel(item: ScriptRecommendation): string {
  return item.label ? t(item.label) : item.name
}

function scriptStoreSourceKind(item: ScriptRecommendation): string {
  if (item.publisher === 'official' || item.magpieOfficial || item.publisher === 'recommended' || item.magpieRecommended) return 'magpie_official'
  return 'magpie_community'
}

/** 插件管理：已安装 / 可更新 / 提供商 / 定时任务 / 用量采集 / 商店。 */
export function PluginsView({ active = true }: { active?: boolean }) {
  const { server, revision } = useStore()
  const [rail, setRail] = useState<Rail>('installed')
  const [installed, setInstalled] = useState<PluginsInstalledPayload | null>(null)
  const [tasks, setTasks] = useState<Awaited<ReturnType<typeof fetchTaskPlugins>> | null>(null)
  const [collectors, setCollectors] = useState<CollectorsPayload | null>(null)
  const [storeData, setStoreData] = useState<PluginsStorePayload | null>(null)
  const [storeLoading, setStoreLoading] = useState(false)
  const [storeError, setStoreError] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)
  const [busy, setBusy] = useState<BusyState>(null)
  const [detail, setDetail] = useState<{ kind: 'pack' | 'task' | 'collector' | 'script'; id: string } | null>(null)
  const [storeDetail, setStoreDetail] = useState<StoreDetailState | null>(null)
  const [installOpen, setInstallOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [confirm, setConfirm] = useState<{
    title: string
    message: string
    confirmLabel: string
    action: () => Promise<void> | void
  } | null>(null)
  const [thirdParty, setThirdParty] = useState<{
    item: PluginStoreItem
    token: string
    sha256: string
    pack: ThirdPartyPrepareResult['pack']
  } | null>(null)
  const [scriptInstall, setScriptInstall] = useState<ScriptInstallState | null>(null)
  const [keyword, setKeyword] = useState('')
  const deferredKeyword = useDeferredValue(keyword)
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTER)
  const [filterOpen, setFilterOpen] = useState(false)
  const [visibleLimit, setVisibleLimit] = useState(60)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const refreshAll = () => setReloadTick(n => n + 1)

  /* ─── 数据加载 ─────────────────────────────────────────── */

  useEffect(() => {
    const controller = new AbortController()
    const id = serverIdentity()
    if (!server?.base) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    Promise.all([
      fetchPluginsInstalled(controller.signal),
      fetchTaskPlugins(controller.signal),
      fetchCollectors(controller.signal).catch(() => null),
    ])
      .then(([installedData, taskData, collectorData]) => {
        if (controller.signal.aborted || serverIdentity() !== id) return
        setInstalled(installedData)
        setTasks(taskData)
        setCollectors(collectorData)
      })
      .catch(cause => {
        if (controller.signal.aborted || serverIdentity() !== id) return
        setError(errorText(cause))
      })
      .finally(() => {
        if (!controller.signal.aborted && serverIdentity() === id) setLoading(false)
      })
    return () => controller.abort()
  }, [revision, server?.base, reloadTick])

  useEffect(() => {
    const controller = new AbortController()
    const id = serverIdentity()
    if (!server?.base) return
    setStoreLoading(true)
    setStoreError('')
    fetchPluginsStore(controller.signal)
      .then(data => {
        if (controller.signal.aborted || serverIdentity() !== id) return
        setStoreData(data)
      })
      .catch(cause => {
        if (controller.signal.aborted || serverIdentity() !== id) return
        setStoreError(errorText(cause))
      })
      .finally(() => {
        if (!controller.signal.aborted && serverIdentity() === id) setStoreLoading(false)
      })
    return () => controller.abort()
  }, [revision, server?.base, reloadTick])

  useEffect(() => {
    setVisibleLimit(60)
  }, [rail, deferredKeyword, filters.eco, filters.agentTier, filters.magpieTier, filters.onlyTrusted, filters.installStatus, filters.sortBy, filters.storeType])

  // 页面保持打开时定期重读服务端已缓存的目录；回到前台时也立即重读。
  useEffect(() => {
    const tick = () => {
      if (!active) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      setReloadTick(n => n + 1)
    }
    const timer = window.setInterval(tick, 120_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [active])

  /* ─── 操作与轮询 ───────────────────────────────────────── */

  const runOperation = async (initial: PluginOperation, label: string) => {
    setBusy({ label, percent: null })
    try {
      let operation = initial
      const deadline = Date.now() + 15 * 60_000
      let failCount = 0
      while (operation.active) {
        if (!mountedRef.current) return
        if (Date.now() > deadline) throw new Error(t('操作超时，请刷新后查看结果'))
        await sleep(1000)
        if (!mountedRef.current) return
        let payload: Awaited<ReturnType<typeof fetchPluginProgress>>
        try {
          payload = await fetchPluginProgress()
          failCount = 0
        } catch {
          failCount += 1
          if (failCount >= 8 || Date.now() > deadline) {
            throw new Error(t('网络异常导致进度查询失败，请刷新后查看结果'))
          }
          continue
        }
        if (!mountedRef.current) return
        const next = payload.operations?.find(item => sameOperation(initial, item))
        if (!next) throw new Error(t('操作状态丢失，请刷新后查看结果'))
        operation = next
        setBusy({
          label,
          percent: operation.stage === 'downloading' ? (operation.percent ?? null) : null,
        })
      }
      if (!mountedRef.current) return
      if (operation.error) throw new Error(operation.error)
      if (operation.hostError) store.toast(operation.hostError, 'danger')
      else store.toast(t('{label} 完成', { label }), 'success')
    } catch (cause) {
      if (!mountedRef.current) return
      store.toast(errorText(cause), 'danger')
    } finally {
      if (mountedRef.current) {
        setBusy(null)
        refreshAll()
      }
    }
  }

  const withBusy = async (label: string, action: () => Promise<void>) => {
    if (busy) return
    setBusy({ label })
    try {
      await action()
    } catch (cause) {
      if (mountedRef.current) store.toast(errorText(cause), 'danger')
    } finally {
      if (mountedRef.current) setBusy(null)
    }
  }

  const waitScriptOperation = async (initial: ScriptOperation) => {
    const operationId = initial.operationId
    const deadline = Date.now() + 15 * 60_000
    let current: ScriptOperation | undefined = initial.active ? undefined : initial
    let mismatches = 0
    let failCount = 0
    while (!current) {
      if (!mountedRef.current) return
      if (Date.now() > deadline) throw new Error(t('操作超时，请刷新后查看结果'))
      await sleep(1000)
      if (!mountedRef.current) return
      let data: Awaited<ReturnType<typeof fetchPluginsInstalled>>
      try {
        data = await fetchPluginsInstalled()
        failCount = 0
      } catch {
        failCount += 1
        if (failCount >= 8 || Date.now() > deadline) {
          throw new Error(t('网络异常导致进度查询失败，请刷新后查看结果'))
        }
        continue
      }
      if (!mountedRef.current) return
      const next = data.scripts?.operation
      if (next && (!operationId || next.operationId === operationId)) {
        mismatches = 0
        if (!next.active) {
          current = next
          break
        }
      } else {
        mismatches += 1
        if (mismatches >= 5) {
          throw new Error(t('操作状态已被其他端的新任务覆盖，请刷新插件列表确认本任务结果'))
        }
      }
    }
    if (current?.error) throw new Error(current.error)
  }

  const runScriptAction = async (
    label: string,
    action: () => Promise<{ operation?: ScriptOperation }>,
    doneLabel: string,
  ) => {
    if (busy) return
    setBusy({ label })
    try {
      const res = await action()
      if (!mountedRef.current) return
      if (res.operation) await waitScriptOperation(res.operation)
      if (!mountedRef.current) return
      store.toast(doneLabel, 'success')
    } catch (cause) {
      if (!mountedRef.current) return
      store.toast(errorText(cause), 'danger')
    } finally {
      if (mountedRef.current) {
        setBusy(null)
        refreshAll()
      }
    }
  }

  const togglePack = (pack: PluginPack, enabled: boolean) => {
    void withBusy(enabled ? t('正在启用…') : t('正在停用…'), async () => {
      const res = await setPluginEnabled(pack.id, enabled)
      if (res.hostError) store.toast(res.hostError, 'danger')
      store.toast(enabled ? t('已启用 {name}', { name: pack.name || pack.id }) : t('已停用 {name}', { name: pack.name || pack.id }), 'success')
      refreshAll()
    })
  }

  const toggleProvider = (pack: PluginPack, provider: string, enabled: boolean) => {
    void withBusy(t('正在更新提供商…'), async () => {
      await setPluginProviderEnabled(pack.id, provider, enabled)
      refreshAll()
    })
  }

  const reloadPack = (pack: PluginPack) => {
    void withBusy(t('正在重载…'), async () => {
      await reloadPlugin(pack.id)
      store.toast(t('已重载 {name}', { name: pack.name || pack.id }), 'success')
      refreshAll()
    })
  }

  const updatePack = (pack: PluginPack) => {
    void (async () => {
      setBusy({ label: t('正在更新…') })
      try {
        const res = await updatePlugin(pack.id)
        if (!res.operation) throw new Error(t('更新结果尚未确认，请刷新后查看'))
        await runOperation(res.operation, t('更新 {name}', { name: pack.name || pack.id }))
      } catch (cause) {
        if (!mountedRef.current) return
        store.toast(errorText(cause), 'danger')
        setBusy(null)
      }
    })()
  }

  const removePack = (pack: PluginPack) => {
    setConfirm({
      title: t('卸载插件'),
      message: t('确定要卸载「{name}」吗？插件提供的提供商与账号配置会被移除。', { name: pack.name || pack.id }),
      confirmLabel: t('卸载'),
      action: () =>
        withBusy(t('正在卸载…'), async () => {
          await uninstallPlugin(pack.id)
          store.toast(t('已卸载 {name}', { name: pack.name || pack.id }), 'success')
          setDetail(null)
          refreshAll()
        }),
    })
  }

  const toggleScript = (pack: ScriptPackage, enabled: boolean) => {
    void runScriptAction(
      enabled ? t('正在启用…') : t('正在停用…'),
      () => changeScriptPlugin({ id: pack.id, action: 'enable', enabled }),
      enabled ? t('已启用 {name}', { name: pack.name || pack.id }) : t('已停用 {name}', { name: pack.name || pack.id }),
    )
  }

  const reloadScript = (pack: ScriptPackage) => {
    void runScriptAction(
      t('正在重载…'),
      () => changeScriptPlugin({ id: pack.id, action: 'reload' }),
      t('已重载 {name}', { name: pack.name || pack.id }),
    )
  }

  const toggleScriptProvider = (pack: ScriptPackage, provider: string, enabled: boolean) => {
    void runScriptAction(
      t('正在更新提供商…'),
      () => changeScriptPlugin({ id: pack.id, action: 'provider', provider, enabled }),
      t('已更新提供商'),
    )
  }

  const removeScript = (pack: ScriptPackage) => {
    setConfirm({
      title: t('卸载插件'),
      message: t('确定要卸载「{name}」吗？插件提供的提供商与账号配置会被移除。', { name: pack.name || pack.id }),
      confirmLabel: t('卸载'),
      action: () =>
        runScriptAction(
          t('正在卸载…'),
          () => changeScriptPlugin({ id: pack.id, action: 'remove' }),
          t('已卸载 {name}', { name: pack.name || pack.id }),
        ),
    })
  }

  const toggleTask = (plugin: NonNullable<typeof tasks>['plugins'][number], enabled: boolean) => {
    void withBusy(enabled ? t('正在启用…') : t('正在停用…'), async () => {
      await patchTaskPlugin(plugin.id, { enabled })
      refreshAll()
    })
  }

  const removeTask = (plugin: NonNullable<typeof tasks>['plugins'][number]) => {
    setConfirm({
      title: t('删除定时任务插件'),
      message: t('确定要删除「{name}」吗？已创建的任务会保留，但插件删除后无法继续运行。', { name: plugin.name || plugin.id }),
      confirmLabel: t('删除'),
      action: () =>
        withBusy(t('正在删除…'), async () => {
          await deleteTaskPlugin(plugin.id)
          store.toast(t('已删除 {name}', { name: plugin.name || plugin.id }), 'success')
          setDetail(null)
          refreshAll()
        }),
    })
  }

  const toggleCollector = (id: string, enabled: boolean) => {
    void withBusy(t('正在更新…'), async () => {
      await setCollectorEnabled(id, enabled)
      refreshAll()
    })
  }

  const removeCollector = (id: string, name: string) => {
    setConfirm({
      title: t('卸载用量采集插件'),
      message: t('确定要卸载「{name}」吗？', { name }),
      confirmLabel: t('卸载'),
      action: () =>
        withBusy(t('正在卸载…'), async () => {
          await uninstallCollector(id)
          store.toast(t('已卸载 {name}', { name }), 'success')
          setDetail(null)
          refreshAll()
        }),
    })
  }

  const checkUpdates = () => {
    void withBusy(t('正在检查更新…'), async () => {
      const [plugins, scripts] = await Promise.allSettled([checkPluginUpdates(), checkScriptUpdates()])
      const failed = plugins.status === 'rejected' || scripts.status === 'rejected'
      if (failed) {
        const reason = plugins.status === 'rejected'
          ? errorText(plugins.reason)
          : scripts.status === 'rejected'
            ? errorText(scripts.reason)
            : ''
        store.toast(t('检查更新失败：{error}', { error: reason }), 'danger')
      } else {
        store.toast(t('已检查插件更新'), 'success')
      }
      refreshAll()
    })
  }

  /* ─── 商店安装 ─────────────────────────────────────────── */

  const scriptPackages = installed?.scripts?.packages || []
  const scriptRecommendations = storeData?.scripts?.recommendations || []
  const packs = installed?.packs || []
  const packUpdates = (installed?.updates || []).filter(item => item.available)
  const taskPlugins = tasks?.plugins || []
  const taskUpdates = tasks?.updates || []
  const collectorPacks = collectors?.packs || []
  const collectorUpdates = collectors?.updates || []
  const host = installed?.host || null

  const installedPackIds = useMemo(() => new Set(packs.map(pack => pack.id)), [packs])
  const installedTaskIds = useMemo(() => new Set(taskPlugins.map(plugin => plugin.id)), [taskPlugins])
  const installedCollectorIds = useMemo(
    () => new Set(collectorPacks.map(pack => pack.packId || pack.id)),
    [collectorPacks],
  )

  const thirdPartyInput = (item: { id: string; sourceKind?: string; sourceId?: string | null; category?: string }) => {
    if (item.sourceKind === 'community_wasm') {
      return { sourceKind: 'community_wasm' as const, id: item.id, category: item.category }
    }
    if (item.sourceKind === 'custom_source' && item.sourceId) {
      return { sourceKind: 'custom_source' as const, id: item.id, sourceId: item.sourceId, category: item.category }
    }
    return null
  }

  const beginThirdParty = (input: ReturnType<typeof thirdPartyInput>, item: PluginStoreItem) => {
    if (!input) return
    void (async () => {
      setBusy({ label: t('正在准备…') })
      try {
        const data = await prepareThirdParty(input)
        if (!data?.token || !data.pack?.sha256) throw new Error(t('无法读取插件信息'))
        setBusy(null)
        setThirdParty({ item, token: data.token, sha256: data.pack.sha256, pack: data.pack })
      } catch (cause) {
        store.toast(errorText(cause), 'danger')
        setBusy(null)
      }
    })()
  }

  const installStoreItem = (item: PluginStoreItem) => {
    void (async () => {
      if (busy) return
      const label = t('安装 {name}', { name: item.name || item.id })
      const thirdParty = thirdPartyInput(item)
      if (thirdParty) {
        beginThirdParty(thirdParty, item)
        return
      }
      try {
        if (item.category === 'scheduled_task') {
          setBusy({ label })
          await installTaskPluginFromStore(item.id)
          store.toast(t('定时任务插件已安装'), 'success')
          setBusy(null)
          refreshAll()
          return
        }
        if (item.category === 'local_collector') {
          setBusy({ label })
          await installCollectorFromStore(item.id)
          store.toast(t('用量采集插件已安装'), 'success')
          setBusy(null)
          refreshAll()
          return
        }
        setBusy({ label })
        const res = await installPluginFromRelease(item.id)
        if (!res.operation) throw new Error(t('安装结果尚未确认，请刷新后查看'))
        await runOperation(res.operation, label)
      } catch (cause) {
        store.toast(errorText(cause), 'danger')
        setBusy(null)
      }
    })()
  }

  const confirmStoreThirdParty = () => {
    if (!thirdParty) return
    const { token, sha256, item, pack } = thirdParty
    setThirdParty(null)
    void (async () => {
      setBusy({ label: t('正在安装…') })
      try {
        const result = await confirmThirdParty(token, sha256)
        if (result.operation) {
          await runOperation(result.operation, t('安装 {name}', { name: pack?.name || item.name || item.id }))
          return
        }
        if (result.kind === 'task_script') store.toast(t('定时任务插件已安装'), 'success')
        else if (result.kind === 'local_collector') store.toast(t('用量采集插件已安装'), 'success')
        else store.toast(t('安装完成'), 'success')
        setBusy(null)
        refreshAll()
      } catch (cause) {
        store.toast(errorText(cause), 'danger')
        setBusy(null)
      }
    })()
  }

  const beginScriptInstall = (item: ScriptRecommendation) => {
    const source = item.source || item.name
    setStoreDetail(null)
    setScriptInstall({
      source,
      version: item.selector || item.version || '',
      label: scriptLabel(item),
      updating: false,
    })
  }

  const beginScriptUpdate = (pack: ScriptPackage) => {
    const matched = scriptRecommendations.filter(item => isRecommendationInstalled(item, [pack]))
    const req = reinstallRequest(pack)
    setDetail(null)
    setScriptInstall({
      id: req.id,
      source: req.name,
      version: req.version,
      label: scriptPluginName(pack, matched, t),
      updating: true,
    })
  }

  const confirmScriptInstall = () => {
    if (!scriptInstall || busy) return
    const request = scriptInstall
    setScriptInstall(null)
    void runScriptAction(
      request.updating ? t('正在更新…') : t('正在安装…'),
      () => installScriptPlugin({
        id: request.id,
        name: request.source,
        source: request.source,
        version: request.version,
      }),
      request.updating ? t('更新完成') : t('安装完成'),
    )
  }

  const refreshStore = () => {
    void withBusy(t('正在刷新商店…'), async () => {
      await refreshPluginRelease().catch(() => undefined)
      await sleep(2500)
      refreshAll()
    })
  }

  /* ─── 派生数据 ─────────────────────────────────────────── */

  const allRows = useMemo(
    () => buildCatalogRows({
      packs,
      updates: installed?.updates || [],
      storeData,
      scripts: installed?.scripts,
      tasks,
      collectors,
    }),
    [packs, installed?.updates, installed?.scripts, storeData, tasks, collectors],
  )
  const counts = useMemo(() => countRows(allRows), [allRows])
  const providerCounts = useMemo(() => countRows(allRows.filter(row => row.kind === 'provider')), [allRows])
  const storeCounts = useMemo(() => countRows(allRows.filter(row => !row.installed)), [allRows])
  const scheduledCounts = useMemo(() => countRows(allRows.filter(row => row.kind === 'scheduled_task')), [allRows])
  const collectorCounts = useMemo(() => countRows(allRows.filter(row => row.kind === 'local_collector')), [allRows])

  const baseRows = useMemo(() => {
    switch (rail) {
      case 'installed': return allRows.filter(row => row.installed)
      case 'updatable': return allRows.filter(row => row.installed && row.updatable)
      case 'providers': return allRows.filter(row => row.kind === 'provider')
      case 'scheduled': return allRows.filter(row => row.kind === 'scheduled_task')
      case 'collectors': return allRows.filter(row => row.kind === 'local_collector')
      case 'store': return allRows.filter(row => !row.installed)
    }
  }, [allRows, rail])

  const sourceRail = rail === 'providers' || rail === 'store'
  const statusRail = rail === 'providers' || rail === 'scheduled' || rail === 'collectors'
  const activeFilter = {
    eco: sourceRail ? filters.eco : 'all' as CatalogEcosystem,
    agentTier: sourceRail ? filters.agentTier : 'all' as AgentTier,
    magpieTier: sourceRail ? filters.magpieTier : 'all' as MagpieTier,
    onlyTrusted: sourceRail ? filters.onlyTrusted : false,
    installStatus: statusRail ? filters.installStatus : 'all' as CatalogStatus,
    sortBy: filters.sortBy,
    keyword: deferredKeyword,
    kind: rail === 'store' ? filters.storeType : 'all' as const,
  }
  const filteredRows = useMemo(
    () => filterCatalogRows(baseRows, activeFilter),
    [baseRows, activeFilter.eco, activeFilter.agentTier, activeFilter.magpieTier, activeFilter.onlyTrusted, activeFilter.installStatus, activeFilter.sortBy, activeFilter.keyword, activeFilter.kind],
  )
  const visibleRows = filteredRows.slice(0, visibleLimit)
  const hasMore = filteredRows.length > visibleRows.length

  const sheetCounts: CatalogCounts = rail === 'providers'
    ? providerCounts
    : rail === 'scheduled'
      ? scheduledCounts
      : rail === 'collectors'
        ? collectorCounts
        : rail === 'store'
          ? storeCounts
          : counts

  const sourceCounts = rail === 'store' ? storeCounts : providerCounts
  const railCounts: Record<Rail, number> = {
    installed: counts.installed,
    updatable: counts.updatable,
    providers: storeData
      ? counts.providers
      : Math.max(counts.providers, installed?.providerStoreCounts?.total || 0),
    scheduled: counts.scheduled,
    collectors: counts.collectors,
    store: counts.store,
  }

  const activeFilterCount = [
    filters.eco !== 'all',
    filters.agentTier !== 'all',
    filters.magpieTier !== 'all',
    filters.onlyTrusted,
    statusRail && filters.installStatus !== 'all',
    filters.sortBy !== 'default',
  ].filter(Boolean).length

  const hasActiveFilters = Boolean(keyword.trim())
    || filters.eco !== 'all'
    || filters.agentTier !== 'all'
    || filters.magpieTier !== 'all'
    || filters.onlyTrusted
    || filters.installStatus !== 'all'
    || filters.sortBy !== 'default'
    || filters.storeType !== 'all'

  const clearFilters = () => {
    setKeyword('')
    setFilters(DEFAULT_FILTER)
  }

  const updateFilter = (patch: Partial<FilterState>) => {
    setFilters(previous => {
      const next = { ...previous, ...patch }
      if (patch.eco !== undefined && next.eco !== 'all') next.onlyTrusted = false
      return next
    })
  }

  const detailPack = detail?.kind === 'pack' ? packs.find(pack => pack.id === detail.id) || null : null
  const detailTask = detail?.kind === 'task' ? taskPlugins.find(plugin => plugin.id === detail.id) || null : null
  const detailCollector = detail?.kind === 'collector'
    ? collectorPacks.find(pack => pack.id === detail.id || pack.packId === detail.id) || null
    : null
  const detailScript = detail?.kind === 'script'
    ? scriptPackages.find(pack => pack.id === detail.id) || null
    : null
  const detailScriptRec = detailScript
    ? scriptRecommendations.find(item => isRecommendationInstalled(item, [detailScript]))
    : undefined
  const detailScriptUpdate = detailScript
    ? findScriptUpdate(installed?.scripts, detailScript.id)
    : undefined

  const updateForPack = (id: string) => packUpdates.find(item => item.id === id) || null

  const isInstalledStoreItem = (item: PluginStoreItem): boolean => {
    if (item.category === 'scheduled_task') return installedTaskIds.has(item.id)
    if (item.category === 'local_collector') return installedCollectorIds.has(item.id)
    return installedPackIds.has(item.id)
  }

  const storeDetailView = (() => {
    if (!storeDetail) return null
    if (storeDetail.kind === 'script') {
      const item = storeDetail.item
      const matchedPack = scriptPackages.find(pack => isRecommendationInstalled(item, [pack]))
      const detail: StoreItemDetail = {
        id: item.name,
        name: scriptLabel(item),
        version: item.version,
        description: recommendedDescription(item, t),
        icon: item.icon || null,
        category: 'provider',
        sourceKind: 'magpie',
        sourceName: scriptSourceLabel(item, t),
        homepage: item.repositoryUrl || (item.repository ? `https://github.com/${item.repository}` : null),
        repository: item.repository || null,
        downloads: item.downloads,
        stars: item.stars,
        providers: item.providers.map(provider => ({ id: provider, label: provider })),
        reason: item.unavailableReason || null,
        error: item.installable === false,
      }
      return {
        detail,
        installed: Boolean(matchedPack),
        onInstall: () => beginScriptInstall(item),
        onOpenInstalled: matchedPack
          ? () => {
              setStoreDetail(null)
              setDetail({ kind: 'script', id: matchedPack.id })
            }
          : undefined,
      }
    }
    const rawItem = storeDetail.item
    const raw = rawItem as unknown as Record<string, unknown>
    const kind = storeDetail.kind
    const category = kind === 'task'
      ? 'scheduled_task'
      : kind === 'collector'
        ? 'local_collector'
        : (rawItem as PluginStoreItem).category
    const detail: StoreItemDetail = {
      id: rawItem.id,
      name: rawItem.name,
      version: rawItem.version,
      description: rawItem.description,
      icon: rawItem.icon,
      category,
      sourceKind: rawItem.sourceKind,
      sourceName: rawItem.sourceName,
      homepage: (raw.homepage as string | null) || null,
      repository: (raw.repository as string | null) || null,
      page: (raw.page as string | null) || null,
      notes: (raw.notes as string | null) || null,
      origins: raw.origins as string[] | undefined,
      requires: raw.requires as string[] | undefined,
      domains: raw.domains as string[] | undefined,
      downloads: (raw.downloads as number | null | undefined) ?? null,
      stars: (raw.stars as number | null | undefined) ?? null,
      requireSigned: Boolean(raw.requireSigned),
      prerelease: Boolean(raw.prerelease),
      reason: (raw.reason as string | null) || null,
      error: raw.error === true,
      providers: raw.providers as StoreItemDetail['providers'],
      publishedAt: (raw.publishedAt as string | null) || null,
    }
    const installedAlready = kind === 'task'
      ? installedTaskIds.has(rawItem.id)
      : kind === 'collector'
        ? installedCollectorIds.has(rawItem.id)
        : isInstalledStoreItem(rawItem as PluginStoreItem)
    const onOpenInstalled = installedAlready
      ? () => {
          setStoreDetail(null)
          if (category === 'scheduled_task') setDetail({ kind: 'task', id: rawItem.id })
          else if (category === 'local_collector') setDetail({ kind: 'collector', id: rawItem.id })
          else setDetail({ kind: 'pack', id: rawItem.id })
        }
      : undefined
    const onInstall = () => {
      if (kind === 'task') {
        void withBusy(t('正在安装…'), async () => {
          await installTaskPluginFromStore(rawItem.id)
          store.toast(t('定时任务插件已安装'), 'success')
          refreshAll()
        })
        return
      }
      if (kind === 'collector') {
        void withBusy(t('正在安装…'), async () => {
          await installCollectorFromStore(rawItem.id)
          store.toast(t('用量采集插件已安装'), 'success')
          refreshAll()
        })
        return
      }
      installStoreItem(rawItem as PluginStoreItem)
    }
    return { detail, installed: installedAlready, onInstall, onOpenInstalled }
  })()

  /* ─── 渲染 ─────────────────────────────────────────────── */

  const renderPackCard = (pack: PluginPack) => {
    const update = updateForPack(pack.id)
    const phase = phaseText(pack)
    const disabled = Boolean(busy)
    return (
      <div
        key={pack.id}
        className={`fc-plugin-card ${pack.enabled === false ? 'is-disabled' : ''}`}
        role='button'
        tabIndex={0}
        onClick={() => setDetail({ kind: 'pack', id: pack.id })}
      >
        <div className='fc-plugin-card-main'>
          {pluginIcon(pack)}
          <div className='fc-plugin-card-body'>
            <div className='fc-plugin-card-title'>
              <span title={pack.name || pack.id}>{pack.name || pack.id}</span>
              {pack.signed ? <TonalChip tone='primary'>{t('已签名')}</TonalChip> : null}
              {update ? <TonalChip tone='warning'>{t('可更新')}</TonalChip> : null}
              {phase ? <TonalChip tone={phase.tone}>{phase.label}</TonalChip> : null}
            </div>
            <div className='fc-plugin-card-sub'>
              {t('版本 {version}', { version: pack.version || '—' })}
              {' · '}
              {sourceLabel(pack)}
            </div>
            {pack.description ? <p className='fc-plugin-card-desc'>{pack.description}</p> : null}
          </div>
          <CommonSwitch
            checked={pack.enabled !== false}
            disabled={disabled}
            onChange={next => togglePack(pack, next)}
          />
        </div>
        {update ? (
          <button
            type='button'
            className='fc-btn is-primary is-sm is-pill fc-plugin-inline-action'
            disabled={disabled}
            onClick={event => {
              event.stopPropagation()
              updatePack(pack)
            }}
          >
            {t('更新到 {version}', { version: update.latest || '' })}
          </button>
        ) : null}
      </div>
    )
  }

  const renderScriptCard = (pack: ScriptPackage) => {
    const matched = scriptRecommendations.filter(item => isRecommendationInstalled(item, [pack]))
    const name = scriptPluginName(pack, matched, t)
    const description = scriptPluginDescription(pack, matched, t)
    const update = findScriptUpdate(installed?.scripts, pack.id)
    const source = scriptSourceLabel(pack, t)
    const disabled = Boolean(busy)
    return (
      <div
        key={`script-installed:${pack.id}`}
        className={`fc-plugin-card ${pack.enabled === false ? 'is-disabled' : ''}`}
        role='button'
        tabIndex={0}
        onClick={() => setDetail({ kind: 'script', id: pack.id })}
      >
        <div className='fc-plugin-card-main'>
          {pluginIcon({ icon: pack.icon || null, name, id: pack.id })}
          <div className='fc-plugin-card-body'>
            <div className='fc-plugin-card-title'>
              <span title={name}>{name}</span>
              <TonalChip tone={pack.publisher === 'official' || pack.magpieOfficial ? 'primary' : 'neutral'}>{source}</TonalChip>
              {update ? <TonalChip tone='warning'>{t('可更新')}</TonalChip> : null}
              {pack.error ? <TonalChip tone='danger'>{t('异常')}</TonalChip> : null}
            </div>
            <div className='fc-plugin-card-sub'>
              {t('版本 {version}', { version: pack.version || '—' })}
              {pack.running ? ` · ${t('运行中')}` : ''}
            </div>
            {description ? <p className='fc-plugin-card-desc'>{description}</p> : null}
          </div>
          <CommonSwitch
            checked={pack.enabled}
            disabled={disabled}
            onChange={next => toggleScript(pack, next)}
          />
        </div>
        {update ? (
          <button
            type='button'
            className='fc-btn is-primary is-sm is-pill fc-plugin-inline-action'
            disabled={disabled}
            onClick={event => {
              event.stopPropagation()
              beginScriptUpdate(pack)
            }}
          >
            {updateLabel(update, t)}
          </button>
        ) : null}
      </div>
    )
  }

  const renderTaskCard = (plugin: NonNullable<typeof tasks>['plugins'][number]) => {
    const disabled = Boolean(busy)
    return (
      <div
        key={plugin.id}
        className={`fc-plugin-card ${plugin.enabled ? '' : 'is-disabled'}`}
        role='button'
        tabIndex={0}
        onClick={() => setDetail({ kind: 'task', id: plugin.id })}
      >
        <div className='fc-plugin-card-main'>
          {pluginIcon({ icon: plugin.icon || null, name: plugin.name, id: plugin.id })}
          <div className='fc-plugin-card-body'>
            <div className='fc-plugin-card-title'>
              <span title={plugin.name || plugin.id}>{plugin.name || plugin.id}</span>
              {plugin.signed ? <TonalChip tone='primary'>{t('已签名')}</TonalChip> : null}
              {plugin.source === 'official' ? <TonalChip tone='neutral'>{t('官方')}</TonalChip> : null}
            </div>
            <div className='fc-plugin-card-sub'>
              {t('版本 {version}', { version: plugin.version || '—' })}
              {plugin.defaultCron ? ` · ${plugin.defaultCron}` : ''}
            </div>
            {plugin.description ? <p className='fc-plugin-card-desc'>{plugin.description}</p> : null}
          </div>
          <CommonSwitch
            checked={plugin.enabled}
            disabled={disabled}
            onChange={next => toggleTask(plugin, next)}
          />
        </div>
      </div>
    )
  }

  const renderCollectorCard = (pack: NonNullable<NonNullable<typeof collectors>['packs']>[number]) => {
    const disabled = Boolean(busy)
    return (
      <div
        key={pack.id}
        className={`fc-plugin-card ${pack.enabled ? '' : 'is-disabled'}`}
        role='button'
        tabIndex={0}
        onClick={() => setDetail({ kind: 'collector', id: pack.id })}
      >
        <div className='fc-plugin-card-main'>
          {pluginIcon({ icon: pack.iconUrl || null, name: pack.name, id: pack.id })}
          <div className='fc-plugin-card-body'>
            <div className='fc-plugin-card-title'>
              <span title={pack.name || pack.id}>{pack.name || pack.id}</span>
              {pack.signed ? <TonalChip tone='primary'>{t('已签名')}</TonalChip> : null}
              {pack.detected ? <TonalChip tone='success'>{t('已检测到数据')}</TonalChip> : null}
            </div>
            <div className='fc-plugin-card-sub'>{t('版本 {version}', { version: pack.version || '—' })}</div>
            {pack.description ? <p className='fc-plugin-card-desc'>{pack.description}</p> : null}
          </div>
          <CommonSwitch
            checked={pack.enabled !== false}
            disabled={disabled}
            onChange={next => toggleCollector(pack.packId || pack.id, next)}
          />
        </div>
      </div>
    )
  }

  const renderStoreItem = (item: PluginStoreItem) => {
    const installedAlready = isInstalledStoreItem(item)
    const source = item.sourceKind || 'official'
    const sourceText = source === 'official'
      ? t('官方')
      : source === 'community_wasm'
        ? t('Agent2API 社区')
        : item.sourceName
          ? t('自定义源 · {name}', { name: item.sourceName })
          : t('自定义源')
    const categoryText = item.category === 'scheduled_task'
      ? t('定时任务插件')
      : item.category === 'local_collector'
        ? t('用量采集插件')
        : t('提供商插件')
    return (
      <div
        key={`${source}:${item.sourceId || ''}:${item.id}`}
        className='fc-plugin-card'
        role='button'
        tabIndex={0}
        onClick={() => setStoreDetail({ kind: 'store', item })}
      >
        <div className='fc-plugin-card-main'>
          {pluginIcon({ icon: item.icon || null, name: item.name, id: item.id }, 40)}
          <div className='fc-plugin-card-body'>
            <div className='fc-plugin-card-title'>
              <span title={item.name || item.id}>{item.name || item.id}</span>
              <TonalChip tone={source === 'official' ? 'primary' : 'neutral'}>{sourceText}</TonalChip>
            </div>
            <div className='fc-plugin-card-sub'>
              {t('版本 {version}', { version: item.version || '—' })}
              {' · '}
              {categoryText}
            </div>
            {item.description ? <p className='fc-plugin-card-desc'>{item.description}</p> : null}
          </div>
        </div>
        {item.reason ? <div className='fc-plugin-note'>{item.reason}</div> : null}
        <button
          type='button'
          className={`fc-btn is-sm is-pill fc-plugin-inline-action ${installedAlready ? '' : 'is-primary'}`}
          disabled={Boolean(busy) || installedAlready || item.error === true}
          onClick={event => {
            event.stopPropagation()
            installStoreItem(item)
          }}
        >
          {installedAlready ? t('已安装') : t('安装')}
        </button>
      </div>
    )
  }

  const renderScriptStoreItem = (item: ScriptRecommendation) => {
    const installedAlready = isRecommendationInstalled(item, scriptPackages)
    const name = scriptLabel(item)
    const description = recommendedDescription(item, t)
    const source = scriptSourceLabel(item, t)
    const blocked = item.installable === false
    return (
      <div
        key={`script:${item.name}:${item.source || ''}`}
        className='fc-plugin-card'
        role='button'
        tabIndex={0}
        onClick={() => setStoreDetail({ kind: 'script', item })}
      >
        <div className='fc-plugin-card-main'>
          {pluginIcon({ icon: item.icon || null, name, id: item.name }, 40)}
          <div className='fc-plugin-card-body'>
            <div className='fc-plugin-card-title'>
              <span title={name}>{name}</span>
              <TonalChip tone={item.publisher === 'official' || item.magpieOfficial ? 'primary' : 'neutral'}>{source}</TonalChip>
            </div>
            <div className='fc-plugin-card-sub'>
              {t('版本 {version}', { version: item.version || '—' })}
              {' · '}
              {t('提供商插件')}
              {typeof item.downloads === 'number' ? ` · ↓ ${formatNumber(item.downloads)}` : ''}
            </div>
            {description ? <p className='fc-plugin-card-desc'>{description}</p> : null}
          </div>
        </div>
        {item.unavailableReason ? <div className='fc-plugin-note'>{item.unavailableReason}</div> : null}
        <button
          type='button'
          className={`fc-btn is-sm is-pill fc-plugin-inline-action ${installedAlready ? '' : 'is-primary'}`}
          disabled={Boolean(busy) || installedAlready || blocked}
          onClick={event => {
            event.stopPropagation()
            beginScriptInstall(item)
          }}
        >
          {installedAlready ? t('已安装') : t('安装')}
        </button>
      </div>
    )
  }

  const renderTaskStoreRow = (item: TaskPluginStoreItem) => {
    const installedAlready = installedTaskIds.has(item.id) || item.installed
    const sourceText = item.sourceKind === 'community_wasm'
      ? t('Agent2API 社区')
      : item.sourceKind === 'custom_source'
        ? (item.sourceName || t('自定义源'))
        : t('官方')
    const blocked = item.hostCompatible === false || item.upgradeAppRequired === true
    return (
      <div
        key={`task-store:${item.sourceId || ''}:${item.id}`}
        className='fc-plugin-card'
        role='button'
        tabIndex={0}
        onClick={() => setStoreDetail({ kind: 'task', item })}
      >
        <div className='fc-plugin-card-main'>
          {pluginIcon({ icon: item.icon || null, name: item.name, id: item.id }, 40)}
          <div className='fc-plugin-card-body'>
            <div className='fc-plugin-card-title'>
              <span>{item.name || item.id}</span>
              <TonalChip tone={item.sourceKind === 'official' || !item.sourceKind ? 'primary' : 'neutral'}>{sourceText}</TonalChip>
            </div>
            <div className='fc-plugin-card-sub'>{t('版本 {version}', { version: item.version || '—' })}</div>
            {item.description ? <p className='fc-plugin-card-desc'>{item.description}</p> : null}
          </div>
        </div>
        {item.compatibilityReason ? <div className='fc-plugin-note'>{item.compatibilityReason}</div> : null}
        <button
          type='button'
          className={`fc-btn is-sm is-pill fc-plugin-inline-action ${installedAlready ? '' : 'is-primary'}`}
          disabled={Boolean(busy) || installedAlready || blocked}
          onClick={event => {
            event.stopPropagation()
            void withBusy(t('正在安装…'), async () => {
              await installTaskPluginFromStore(item.id)
              store.toast(t('定时任务插件已安装'), 'success')
              refreshAll()
            })
          }}
        >
          {installedAlready ? t('已安装') : t('安装')}
        </button>
      </div>
    )
  }

  const renderCollectorStoreRow = (item: PluginStoreItem) => {
    const installedAlready = installedCollectorIds.has(item.id)
    const sourceText = item.sourceKind === 'community_wasm'
      ? t('Agent2API 社区')
      : item.sourceKind === 'custom_source'
        ? (item.sourceName || t('自定义源'))
        : t('官方')
    return (
      <div
        key={`collector-store:${item.sourceId || ''}:${item.id}`}
        className='fc-plugin-card'
        role='button'
        tabIndex={0}
        onClick={() => setStoreDetail({ kind: 'collector', item })}
      >
        <div className='fc-plugin-card-main'>
          {pluginIcon({ icon: item.icon || null, name: item.name, id: item.id }, 40)}
          <div className='fc-plugin-card-body'>
            <div className='fc-plugin-card-title'>
              <span>{item.name || item.id}</span>
              <TonalChip tone={item.sourceKind === 'official' || !item.sourceKind ? 'primary' : 'neutral'}>{sourceText}</TonalChip>
            </div>
            <div className='fc-plugin-card-sub'>{t('版本 {version}', { version: item.version || '—' })}</div>
            {item.description ? <p className='fc-plugin-card-desc'>{item.description}</p> : null}
          </div>
        </div>
        {item.reason ? <div className='fc-plugin-note'>{item.reason}</div> : null}
        <button
          type='button'
          className={`fc-btn is-sm is-pill fc-plugin-inline-action ${installedAlready ? '' : 'is-primary'}`}
          disabled={Boolean(busy) || installedAlready || item.error === true}
          onClick={event => {
            event.stopPropagation()
            void withBusy(t('正在安装…'), async () => {
              await installCollectorFromStore(item.id)
              store.toast(t('用量采集插件已安装'), 'success')
              refreshAll()
            })
          }}
        >
          {installedAlready ? t('已安装') : t('安装')}
        </button>
      </div>
    )
  }

  const renderCatalogRow = (row: CatalogRow) => {
    switch (row.source) {
      case 'wasm':
        if (row.installed && row.wasmPack) return renderPackCard(row.wasmPack)
        if (row.wasmStore) return renderStoreItem(row.wasmStore)
        break
      case 'script':
        if (row.installed && row.scriptPack) return renderScriptCard(row.scriptPack)
        if (row.scriptRec) return renderScriptStoreItem(row.scriptRec)
        break
      case 'task':
        if (row.installed && row.taskPlugin) return renderTaskCard(row.taskPlugin)
        if (row.taskStore) return renderTaskStoreRow(row.taskStore)
        break
      case 'collector':
        if (row.installed && row.collectorPack) return renderCollectorCard(row.collectorPack)
        if (row.collectorStore) return renderCollectorStoreRow(row.collectorStore)
        break
    }
    return null
  }

  const renderEmpty = () => {
    if (rail === 'installed') {
      return (
        <EmptyBlock
          icon='cube'
          title={hasActiveFilters ? t('没有匹配的插件') : t('还没有安装插件')}
          description={hasActiveFilters
            ? t('试试更换搜索词或筛选条件。')
            : t('插件提供 AI 服务接入、定时任务与用量采集能力。')}
          action={hasActiveFilters
            ? <button type='button' className='fc-btn is-pill' onClick={clearFilters}>{t('清除筛选')}</button>
            : <button type='button' className='fc-btn is-primary is-pill' onClick={() => setInstallOpen(true)}>{t('安装插件')}</button>}
        />
      )
    }
    if (rail === 'updatable') {
      return (
        <EmptyBlock
          icon='check'
          title={hasActiveFilters ? t('没有匹配的插件') : t('全部插件已是最新版本')}
          description={hasActiveFilters
            ? t('试试更换搜索词或筛选条件。')
            : t('检查间隔可在「插件更新设置」里调整。')}
          action={hasActiveFilters
            ? <button type='button' className='fc-btn is-pill' onClick={clearFilters}>{t('清除筛选')}</button>
            : <button type='button' className='fc-btn is-pill' disabled={Boolean(busy)} onClick={checkUpdates}>{t('检查更新')}</button>}
        />
      )
    }
    if (rail === 'scheduled') {
      return <EmptyBlock icon='clock' title={t('暂无定时任务插件')} description={t('可在「定时任务」页编写自定义脚本任务。')} />
    }
    if (rail === 'collectors') {
      return <EmptyBlock icon='database' title={t('暂无用量采集插件')} description={t('用量采集插件用于扫描本机 AI 客户端日志。')} />
    }
    return (
      <EmptyBlock
        icon='cube'
        title={hasActiveFilters ? t('没有匹配的插件') : t('商店里还没有可安装的插件')}
        description={hasActiveFilters ? t('试试更换搜索词或筛选条件。') : t('可以添加自定义插件源，或从本地文件 / GitHub 仓库安装。')}
        action={hasActiveFilters
          ? <button type='button' className='fc-btn is-pill' onClick={clearFilters}>{t('清除筛选')}</button>
          : undefined}
      />
    )
  }

  const renderRows = () => {
    if (loading && !installed) {
      return (
        <div className='fc-inner-block fc-inline-loading'>
          <span className='fc-inline-spinner' aria-hidden='true' />
          <span>{t('正在加载插件…')}</span>
        </div>
      )
    }
    if (storeError && (rail === 'providers' || rail === 'store')) {
      return (
        <div className='fc-inner-block fc-stat-error'>
          <span>{t('商店加载失败：{error}', { error: storeError })}</span>
          <button type='button' className='fc-btn is-sm is-pill' onClick={() => refreshAll()}>{t('重试')}</button>
        </div>
      )
    }
    if ((rail === 'providers' || rail === 'store') && storeLoading && !storeData && !filteredRows.length) {
      return (
        <div className='fc-inner-block fc-inline-loading'>
          <span className='fc-inline-spinner' aria-hidden='true' />
          <span>{t('正在加载商店…')}</span>
        </div>
      )
    }
    if (!filteredRows.length) return renderEmpty()

    if (rail === 'installed' || rail === 'updatable') {
      const kinds: CatalogKind[] = ['provider', 'scheduled_task', 'local_collector']
      return (
        <>
          {kinds.map(kind => {
            const rows = visibleRows.filter(row => row.kind === kind)
            if (!rows.length) return null
            return (
              <div key={kind}>
                <SectionHeader
                  title={kindTitle(kind)}
                  trailing={<span className='fc-stat-meta'>{t('{n} 个', { n: formatNumber(rows.length) })}</span>}
                />
                <div className='fc-plugin-list'>{rows.map(renderCatalogRow)}</div>
              </div>
            )
          })}
          {hasMore ? (
            <button type='button' className='fc-btn is-pill fc-plugin-load-more' onClick={() => setVisibleLimit(n => n + 60)}>
              {t('加载更多（剩余 {n} 个）', { n: formatNumber(filteredRows.length - visibleRows.length) })}
            </button>
          ) : null}
        </>
      )
    }

    return (
      <>
        <SectionHeader
          title={railTitle(rail)}
          trailing={<span className='fc-stat-meta'>{t('{n} 个', { n: formatNumber(filteredRows.length) })}</span>}
        />
        {rail === 'collectors' ? (
          <div className='fc-plugin-note'>
            {t('用量采集插件在 Android 上可安装，但手机沙箱读不到其它 App 的数据，通常采集不到内容。')}
          </div>
        ) : null}
        {rail === 'providers' && storeLoading && !storeData ? (
          <div className='fc-plugin-note'>{t('正在加载商店目录…')}</div>
        ) : null}
        <div className='fc-plugin-list'>{visibleRows.map(renderCatalogRow)}</div>
        {hasMore ? (
          <button type='button' className='fc-btn is-pill fc-plugin-load-more' onClick={() => setVisibleLimit(n => n + 60)}>
            {t('加载更多（剩余 {n} 个）', { n: formatNumber(filteredRows.length - visibleRows.length) })}
          </button>
        ) : null}
      </>
    )
  }

  const renderSourceChips = () => {
    if (!sourceRail) return null
    const chips: Array<{ id: CatalogEcosystem; label: string; count: number }> = [
      { id: 'all', label: t('全部来源'), count: sourceCounts.total },
      { id: 'agent2api', label: 'Agent2API', count: sourceCounts.agent2api },
      { id: 'magpie', label: 'Magpie', count: sourceCounts.magpie },
      { id: 'custom', label: t('自定义源'), count: sourceCounts.custom },
    ]
    return (
      <div className='fc-stat-ranges' role='tablist' aria-label={t('按生态来源筛选')}>
        {chips.map(chip => (
          <button
            key={chip.id}
            type='button'
            className={`fc-stat-range-chip ${filters.eco === chip.id ? 'is-active' : ''}`}
            aria-pressed={filters.eco === chip.id}
            onClick={() => updateFilter({
              eco: chip.id,
              agentTier: 'all',
              magpieTier: 'all',
            })}
          >
            {chip.label} {formatNumber(chip.count)}
          </button>
        ))}
      </div>
    )
  }

  const renderTypeChips = () => {
    if (rail !== 'store') return null
    const chips: Array<{ id: CatalogKind | 'all'; label: string; count: number }> = [
      { id: 'all', label: t('全部'), count: storeCounts.total },
      { id: 'provider', label: t('提供商'), count: storeCounts.providers },
      { id: 'scheduled_task', label: t('定时任务'), count: storeCounts.scheduled },
      { id: 'local_collector', label: t('用量采集'), count: storeCounts.collectors },
    ]
    return (
      <div className='fc-stat-ranges' role='tablist' aria-label={t('按插件类型筛选')}>
        {chips.map(chip => (
          <button
            key={chip.id}
            type='button'
            className={`fc-stat-range-chip ${filters.storeType === chip.id ? 'is-active' : ''}`}
            aria-pressed={filters.storeType === chip.id}
            onClick={() => updateFilter({ storeType: chip.id })}
          >
            {chip.label} {formatNumber(chip.count)}
          </button>
        ))}
      </div>
    )
  }

  const renderTierChips = () => {
    if (!sourceRail) return null
    if (filters.eco === 'agent2api') {
      const chips: Array<{ id: AgentTier; label: string; count: number }> = [
        { id: 'all', label: t('全部'), count: sourceCounts.agent2api },
        { id: 'official', label: t('官方'), count: sourceCounts.agent2apiOfficial },
        { id: 'community', label: t('Agent2API 社区'), count: sourceCounts.agent2apiCommunity },
      ]
      return (
        <div className='fc-stat-ranges'>
          {chips.map(chip => (
            <button
              key={chip.id}
              type='button'
              className={`fc-stat-range-chip ${filters.agentTier === chip.id ? 'is-active' : ''}`}
              aria-pressed={filters.agentTier === chip.id}
              onClick={() => updateFilter({ agentTier: chip.id })}
            >
              {chip.label} {formatNumber(chip.count)}
            </button>
          ))}
        </div>
      )
    }
    if (filters.eco === 'magpie') {
      const chips: Array<{ id: MagpieTier; label: string; count: number }> = [
        { id: 'all', label: t('全部'), count: sourceCounts.magpie },
        { id: 'official', label: t('Magpie 官方'), count: sourceCounts.magpieOfficial },
        { id: 'community', label: t('Magpie 社区'), count: sourceCounts.magpieCommunity },
      ]
      return (
        <div className='fc-stat-ranges'>
          {chips.map(chip => (
            <button
              key={chip.id}
              type='button'
              className={`fc-stat-range-chip ${filters.magpieTier === chip.id ? 'is-active' : ''}`}
              aria-pressed={filters.magpieTier === chip.id}
              onClick={() => updateFilter({ magpieTier: chip.id })}
            >
              {chip.label} {formatNumber(chip.count)}
            </button>
          ))}
        </div>
      )
    }
    if (filters.eco === 'all') {
      return (
        <div className='fc-stat-ranges'>
          <button
            type='button'
            className={`fc-stat-range-chip ${filters.onlyTrusted ? 'is-active' : ''}`}
            aria-pressed={filters.onlyTrusted}
            onClick={() => updateFilter({ onlyTrusted: !filters.onlyTrusted })}
          >
            {t('仅官方与推荐')}
          </button>
        </div>
      )
    }
    return null
  }

  return (
    <CommonScaffold
      title='插件'
      actions={
        <>
          <TonalIconButton icon='plus' label='安装' onClick={() => setInstallOpen(true)} />
          <TonalIconButton icon='refresh' label='刷新' disabled={loading} onClick={() => refreshAll()} />
        </>
      }
    >
      {/* 宿主状态条 */}
      <div className='fc-plugin-status'>
        <div className='fc-plugin-status-main'>
          <span className={`fc-plugin-status-dot ${host?.running ? 'is-ok' : ''}`} aria-hidden='true' />
          <span>
            {host?.running
              ? host?.ready
                ? t('插件宿主运行中')
                : t('插件宿主启动中…')
              : t('插件宿主未运行')}
          </span>
        </div>
        <div className='fc-plugin-status-meta'>
          <span>{t('已安装 {n}', { n: formatNumber(counts.installed) })}</span>
          {counts.updatable > 0 ? <span className='is-warn'>{t('可更新 {n}', { n: formatNumber(counts.updatable) })}</span> : null}
        </div>
      </div>

      {installed?.target ? (
        <div className='fc-plugin-target'>{t('目标平台：{target}', { target: installed.target })}</div>
      ) : null}

      <div className='fc-plugin-controls'>
        {/* 搜索 */}
        <div className='fc-search-field'>
        <GlyphIcon name='search' size={17} />
        <input
          className='fc-search-input'
          value={keyword}
          onChange={event => setKeyword(event.target.value)}
          placeholder={t('搜索插件名称、描述或提供商')}
          aria-label={t('搜索插件')}
        />
        {keyword ? (
          <button
            type='button'
            className='fc-search-clear'
            aria-label={t('清除搜索')}
            onClick={() => setKeyword('')}
          >
            <GlyphIcon name='close' size={13} />
          </button>
        ) : null}
        </div>

        {/* 分类 */}
        <div className='fc-stat-ranges' role='tablist' aria-label={t('插件分类')}>
        {RAILS.map(item => (
          <button
            key={item.id}
            type='button'
            role='tab'
            aria-selected={rail === item.id}
            className={`fc-stat-range-chip ${rail === item.id ? 'is-active' : ''}`}
            onClick={() => setRail(item.id)}
          >
            {t(item.label)} {formatNumber(railCounts[item.id])}
          </button>
        ))}
        </div>

        {renderSourceChips()}
        {renderTierChips()}
        {renderTypeChips()}

        <div className='fc-plugin-toolbar-row'>
          <button
            type='button'
            className='fc-btn is-sm is-pill'
            onClick={() => setFilterOpen(true)}
          >
            {t('筛选与排序')}
            {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
          <button
            type='button'
            className='fc-btn is-sm is-pill'
            disabled={storeLoading}
            onClick={refreshStore}
          >
            {storeLoading ? t('正在刷新…') : t('刷新商店')}
          </button>
        </div>
      </div>

      {busy ? (
        <div className='fc-plugin-progress'>
          <span>{busy.label}</span>
          {typeof busy.percent === 'number' ? <span>{Math.round(busy.percent)}%</span> : null}
          {typeof busy.percent === 'number' ? (
            <div className='fc-plugin-progress-bar'>
              <i style={{ width: `${Math.max(0, Math.min(100, busy.percent))}%` }} />
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className='fc-inner-block fc-stat-error'>
          <span>{t('插件加载失败：{error}', { error })}</span>
          <button type='button' className='fc-btn is-sm is-pill' onClick={() => refreshAll()}>
            {t('重试')}
          </button>
        </div>
      ) : null}

      {renderRows()}

      <div className='fc-plugin-footer'>
        <button type='button' className='fc-btn is-pill' style={{ width: '100%' }} onClick={() => setSettingsOpen(true)}>
          {t('插件更新设置')}
        </button>
      </div>

      {detailPack ? (
        <PluginPackDetailSheet
          pack={detailPack}
          update={updateForPack(detailPack.id)}
          busy={busy}
          onClose={() => setDetail(null)}
          onToggle={enabled => togglePack(detailPack, enabled)}
          onUpdate={() => updatePack(detailPack)}
          onUninstall={() => removePack(detailPack)}
          onReload={() => reloadPack(detailPack)}
          onProviderToggle={(provider, enabled) => toggleProvider(detailPack, provider, enabled)}
        />
      ) : null}

      {detailTask ? (
        <TaskPluginDetailSheet
          plugin={detailTask}
          busy={busy}
          onClose={() => setDetail(null)}
          onToggle={enabled => toggleTask(detailTask, enabled)}
          onDelete={() => removeTask(detailTask)}
          onOpenScheduled={() => {
            setDetail(null)
            store.setTab('scheduled')
          }}
        />
      ) : null}

      {detailCollector ? (
        <CollectorDetailSheet
          pack={detailCollector}
          busy={busy}
          onClose={() => setDetail(null)}
          onToggle={enabled => toggleCollector(detailCollector.packId || detailCollector.id, enabled)}
          onUninstall={() => removeCollector(detailCollector.packId || detailCollector.id, detailCollector.name || detailCollector.id)}
        />
      ) : null}

      {detailScript ? (
        <ScriptDetailSheet
          pack={detailScript}
          recommendation={detailScriptRec}
          update={detailScriptUpdate}
          busy={busy}
          onClose={() => setDetail(null)}
          onToggle={enabled => toggleScript(detailScript, enabled)}
          onUpdate={() => beginScriptUpdate(detailScript)}
          onReload={() => reloadScript(detailScript)}
          onRemove={() => removeScript(detailScript)}
          onProviderToggle={(provider, enabled) => toggleScriptProvider(detailScript, provider, enabled)}
        />
      ) : null}

      {confirm ? (
        <ConfirmSheet
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          busy={busy}
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            const action = confirm.action
            setConfirm(null)
            void action()
          }}
        />
      ) : null}

      {installOpen ? (
        <PluginInstallSheet
          onClose={() => setInstallOpen(false)}
          onInstalled={() => refreshAll()}
          onThirdPartyOperation={async (operation, label) => {
            await runOperation(operation, label)
          }}
        />
      ) : null}

      {settingsOpen ? <PluginSettingsSheet onClose={() => setSettingsOpen(false)} onSaved={() => refreshAll()} /> : null}

      {thirdParty ? (
        <ThirdPartyConfirmSheet
          name={thirdParty.pack?.name || thirdParty.item.name || thirdParty.item.id}
          version={thirdParty.pack?.version || thirdParty.item.version || ''}
          description={thirdParty.pack?.description || thirdParty.item.description || ''}
          signed={Boolean(thirdParty.pack?.signed)}
          origins={thirdParty.pack?.origins || thirdParty.item.origins || []}
          requires={thirdParty.pack?.requires || thirdParty.item.requires || []}
          busy={busy}
          onClose={() => setThirdParty(null)}
          onConfirm={confirmStoreThirdParty}
        />
      ) : null}

      {scriptInstall ? (
        <ScriptInstallConfirmSheet
          label={scriptInstall.label}
          source={scriptInstall.source}
          version={scriptInstall.version}
          updating={scriptInstall.updating}
          busy={busy}
          onClose={() => setScriptInstall(null)}
          onConfirm={confirmScriptInstall}
        />
      ) : null}

      {storeDetailView ? (
        <StoreItemDetailSheet
          item={storeDetailView.detail}
          installed={storeDetailView.installed}
          busy={busy}
          onClose={() => setStoreDetail(null)}
          onInstall={storeDetailView.onInstall}
          onOpenInstalled={storeDetailView.onOpenInstalled}
        />
      ) : null}

      {filterOpen ? (
        <PluginFilterSheet
          rail={rail as PluginFilterRail}
          eco={filters.eco}
          agentTier={filters.agentTier}
          magpieTier={filters.magpieTier}
          onlyTrusted={filters.onlyTrusted}
          installStatus={filters.installStatus}
          sortBy={filters.sortBy}
          counts={sheetCounts}
          onEcoChange={eco => updateFilter({ eco, agentTier: 'all', magpieTier: 'all' })}
          onAgentTierChange={agentTier => updateFilter({ agentTier })}
          onMagpieTierChange={magpieTier => updateFilter({ magpieTier })}
          onOnlyTrustedChange={onlyTrusted => updateFilter({ onlyTrusted })}
          onStatusChange={installStatus => updateFilter({ installStatus })}
          onSortChange={sortBy => updateFilter({ sortBy })}
          onReset={() => setFilters(DEFAULT_FILTER)}
          onClose={() => setFilterOpen(false)}
        />
      ) : null}
    </CommonScaffold>
  )
}

/** 第三方（社区 / 自定义源）安装前的确认：展示名称、版本与权限。 */
function ThirdPartyConfirmSheet({
  name,
  version,
  description,
  signed,
  origins,
  requires,
  busy,
  onClose,
  onConfirm,
}: {
  name: string
  version: string
  description: string
  signed: boolean
  origins: string[]
  requires: string[]
  busy: BusyState
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <BottomSheet
      open
      title={t('确认安装')}
      onClose={onClose}
      footer={
        <>
          <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={Boolean(busy)} onClick={onClose}>
            {t('取消')}
          </button>
          <button type='button' className='fc-btn is-primary' style={{ flex: 1 }} disabled={Boolean(busy)} onClick={onConfirm}>
            {busy ? t('正在处理…') : t('确认安装')}
          </button>
        </>
      }
    >
      <div className='fc-plugin-detail-head'>
        {pluginIcon({ name, id: name }, 48)}
        <div className='fc-plugin-detail-title'>
          <strong>{name}</strong>
          <span>{t('版本 {version}', { version: version || '—' })}</span>
        </div>
      </div>
      {description ? <p className='fc-plugin-desc'>{description}</p> : null}
      <div className='fc-plugin-chips'>
        <TonalChip tone={signed ? 'primary' : 'warning'}>{signed ? t('已签名') : t('未签名')}</TonalChip>
      </div>
      {origins.length ? (
        <div className='fc-plugin-perm'>
          <span>{t('联网域名')}</span>
          <div className='fc-plugin-perm-list'>
            {origins.map(origin => <code key={origin}>{origin}</code>)}
          </div>
        </div>
      ) : null}
      {requires.length ? (
        <div className='fc-plugin-perm'>
          <span>{t('沙箱能力')}</span>
          <div className='fc-plugin-perm-list'>
            {requires.map(cap => <code key={cap}>{cap}</code>)}
          </div>
        </div>
      ) : null}
      {!signed ? <div className='fc-plugin-note'>{t('未签名插件来源不受官方校验，请确认信任后再安装。')}</div> : null}
    </BottomSheet>
  )
}
