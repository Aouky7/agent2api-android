import { useEffect, useMemo, useState } from 'react'
import {
  checkPluginUpdates,
  confirmThirdParty,
  deleteTaskPlugin,
  fetchCollectors,
  fetchPluginProgress,
  fetchPluginsInstalled,
  fetchPluginsStore,
  installCollectorFromStore,
  installPluginFromRelease,
  installTaskPluginFromStore,
  patchTaskPlugin,
  prepareThirdParty,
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
  type TaskPlugin,
  type TaskPluginStoreItem,
  type TaskPluginsPayload,
  type ThirdPartyPrepareResult,
} from '../core/api-plugins'
import { fetchTaskPlugins } from '../core/api-task-plugins'
import { formatNumber } from '../core/format'
import { t } from '../core/i18n'
import { serverIdentity } from '../core/servers'
import { store, useStore } from '../core/store'
import { BottomSheet, CommonScaffold, CommonSwitch, EmptyBlock, SectionHeader, TonalChip, TonalIconButton } from '../ui/components'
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

type Rail = 'installed' | 'updatable' | 'providers' | 'scheduled' | 'collectors' | 'store'
type StoreDetailState =
  | { kind: 'store'; item: PluginStoreItem }
  | { kind: 'task'; item: TaskPluginStoreItem }
  | { kind: 'collector'; item: PluginStoreItem }
type StoreFilter = 'all' | 'official' | 'community' | 'custom'

const RAILS: ReadonlyArray<{ id: Rail; label: string }> = [
  { id: 'installed', label: '已安装' },
  { id: 'updatable', label: '可更新' },
  { id: 'providers', label: '提供商' },
  { id: 'scheduled', label: '定时任务' },
  { id: 'collectors', label: '用量采集' },
  { id: 'store', label: '商店' },
]

const STORE_FILTERS: ReadonlyArray<{ id: StoreFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'official', label: '官方' },
  { id: 'community', label: '社区' },
  { id: 'custom', label: '自定义源' },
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

/** 插件管理：已安装 / 可更新 / 提供商 / 定时任务 / 用量采集 / 商店。 */
export function PluginsView() {
  const { server, revision } = useStore()
  const [rail, setRail] = useState<Rail>('installed')
  const [installed, setInstalled] = useState<PluginsInstalledPayload | null>(null)
  const [tasks, setTasks] = useState<TaskPluginsPayload | null>(null)
  const [collectors, setCollectors] = useState<CollectorsPayload | null>(null)
  const [storeData, setStoreData] = useState<PluginsStorePayload | null>(null)
  const [storeLoading, setStoreLoading] = useState(false)
  const [storeError, setStoreError] = useState('')
  const [storeFilter, setStoreFilter] = useState<StoreFilter>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)
  const [busy, setBusy] = useState<BusyState>(null)
  const [detail, setDetail] = useState<{ kind: 'pack' | 'task' | 'collector'; id: string } | null>(null)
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
    if (rail !== 'store') return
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
  }, [rail, revision, server?.base, reloadTick])

  /* ─── 操作与轮询 ───────────────────────────────────────── */

  const runOperation = async (initial: PluginOperation, label: string) => {
    setBusy({ label, percent: null })
    try {
      let operation = initial
      const deadline = Date.now() + 15 * 60_000
      while (operation.active) {
        if (Date.now() > deadline) throw new Error(t('操作超时，请刷新后查看结果'))
        await sleep(1000)
        const payload = await fetchPluginProgress()
        const next = payload.operations?.find(item => sameOperation(initial, item))
        if (!next) throw new Error(t('操作状态丢失，请刷新后查看结果'))
        operation = next
        setBusy({
          label,
          percent: operation.stage === 'downloading' ? (operation.percent ?? null) : null,
        })
      }
      if (operation.error) throw new Error(operation.error)
      if (operation.hostError) store.toast(operation.hostError, 'danger')
      else store.toast(t('{label} 完成', { label }), 'success')
    } catch (cause) {
      store.toast(errorText(cause), 'danger')
    } finally {
      setBusy(null)
      refreshAll()
    }
  }

  const withBusy = async (label: string, action: () => Promise<void>) => {
    if (busy) return
    setBusy({ label })
    try {
      await action()
    } catch (cause) {
      store.toast(errorText(cause), 'danger')
    } finally {
      setBusy(null)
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

  const toggleTask = (plugin: TaskPlugin, enabled: boolean) => {
    void withBusy(enabled ? t('正在启用…') : t('正在停用…'), async () => {
      await patchTaskPlugin(plugin.id, { enabled })
      refreshAll()
    })
  }

  const removeTask = (plugin: TaskPlugin) => {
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
      const res = await checkPluginUpdates()
      if (res.error) store.toast(t('检查更新失败：{error}', { error: res.reason || '' }), 'danger')
      else store.toast(t('已检查插件更新'), 'success')
      refreshAll()
    })
  }

  /* ─── 商店安装 ─────────────────────────────────────────── */

  const installedPackIds = useMemo(() => new Set((installed?.packs || []).map(pack => pack.id)), [installed])
  const installedTaskIds = useMemo(() => new Set((tasks?.plugins || []).map(plugin => plugin.id)), [tasks])
  const installedCollectorIds = useMemo(
    () => new Set((collectors?.packs || []).map(pack => pack.packId || pack.id)),
    [collectors],
  )

  const storeItems = useMemo<PluginStoreItem[]>(() => {
    const official = (storeData?.catalog?.plugins || []).map(item => ({ ...item, sourceKind: item.sourceKind || 'official' as const }))
    const community = (storeData?.communityWasmCatalog?.plugins || []).map(item => ({ ...item, sourceKind: 'community_wasm' as const }))
    const custom = (storeData?.customSources || []).flatMap(source =>
      (source.plugins || []).map(item => ({
        ...item,
        sourceKind: 'custom_source' as const,
        sourceId: item.sourceId || source.id,
        sourceName: item.sourceName || source.name,
      })),
    )
    return [...official, ...community, ...custom]
  }, [storeData])

  const filteredStoreItems = useMemo(() => {
    if (storeFilter === 'all') return storeItems
    const wanted = storeFilter === 'official' ? 'official' : storeFilter === 'community' ? 'community_wasm' : 'custom_source'
    return storeItems.filter(item => (item.sourceKind || 'official') === wanted)
  }, [storeItems, storeFilter])

  const isInstalledStoreItem = (item: PluginStoreItem): boolean => {
    if (item.category === 'scheduled_task') return installedTaskIds.has(item.id)
    if (item.category === 'local_collector') return installedCollectorIds.has(item.id)
    return installedPackIds.has(item.id)
  }

  /** 社区 / 自定义源插件（含定时任务与采集插件）统一走 prepare → confirm。 */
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

  /* ─── 派生数据 ─────────────────────────────────────────── */

  const packs = installed?.packs || []
  const packUpdates = (installed?.updates || []).filter(item => item.available)
  const taskPlugins = tasks?.plugins || []
  const taskStore = tasks?.store || []
  const taskUpdates = tasks?.updates || []
  const collectorPacks = collectors?.packs || []
  const collectorStore = collectors?.store || []
  const collectorUpdates = collectors?.updates || []
  const host = installed?.host || null
  const updatableCount = packUpdates.length + taskUpdates.length + collectorUpdates.length
  const totalInstalled = packs.length + taskPlugins.length + collectorPacks.length

  const updateForPack = (id: string) => packUpdates.find(item => item.id === id) || null

  const detailPack = detail?.kind === 'pack' ? packs.find(pack => pack.id === detail.id) || null : null
  const detailTask = detail?.kind === 'task' ? taskPlugins.find(plugin => plugin.id === detail.id) || null : null
  const detailCollector = detail?.kind === 'collector'
    ? collectorPacks.find(pack => pack.id === detail.id || pack.packId === detail.id) || null
    : null

  /** 商店卡片详情：统一成一套字段，安装与「查看已安装详情」按来源分派。 */
  const storeDetailView = (() => {
    if (!storeDetail) return null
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
    const installed = kind === 'task'
      ? installedTaskIds.has(rawItem.id)
      : kind === 'collector'
        ? installedCollectorIds.has(rawItem.id)
        : isInstalledStoreItem(rawItem as PluginStoreItem)
    const onOpenInstalled = installed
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
    return { detail, installed, onInstall, onOpenInstalled }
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

  const renderTaskCard = (plugin: TaskPlugin) => {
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

  const renderCollectorCard = (pack: CollectorPackLike) => {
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

  const renderRail = () => {
    if (loading && !installed) {
      return (
        <div className='fc-inner-block fc-inline-loading'>
          <span className='fc-inline-spinner' aria-hidden='true' />
          <span>{t('正在加载插件…')}</span>
        </div>
      )
    }

    if (rail === 'installed') {
      if (!totalInstalled) {
        return (
          <EmptyBlock
            icon='cube'
            title={t('还没有安装插件')}
            description={t('插件提供 AI 服务接入、定时任务与用量采集能力。')}
            action={
              <button type='button' className='fc-btn is-primary is-pill' onClick={() => setInstallOpen(true)}>
                {t('安装插件')}
              </button>
            }
          />
        )
      }
      return (
        <>
          {packs.length ? (
            <>
              <SectionHeader
                title={t('提供商插件')}
                trailing={<span className='fc-stat-meta'>{t('{n} 个', { n: formatNumber(packs.length) })}</span>}
              />
              <div className='fc-plugin-list'>{packs.map(renderPackCard)}</div>
            </>
          ) : null}
          {taskPlugins.length ? (
            <>
              <SectionHeader
                title={t('定时任务插件')}
                trailing={<span className='fc-stat-meta'>{t('{n} 个', { n: formatNumber(taskPlugins.length) })}</span>}
              />
              <div className='fc-plugin-list'>{taskPlugins.map(renderTaskCard)}</div>
            </>
          ) : null}
          {collectorPacks.length ? (
            <>
              <SectionHeader
                title={t('用量采集插件')}
                trailing={<span className='fc-stat-meta'>{t('{n} 个', { n: formatNumber(collectorPacks.length) })}</span>}
              />
              <div className='fc-plugin-list'>{collectorPacks.map(renderCollectorCard)}</div>
            </>
          ) : null}
        </>
      )
    }

    if (rail === 'updatable') {
      if (!updatableCount) {
        return (
          <EmptyBlock
            icon='check'
            title={t('全部插件已是最新版本')}
            description={t('检查间隔可在「插件更新设置」里调整。')}
            action={
              <button type='button' className='fc-btn is-pill' disabled={Boolean(busy)} onClick={checkUpdates}>
                {t('检查更新')}
              </button>
            }
          />
        )
      }
      return (
        <>
          <div className='fc-plugin-update-actions'>
            <button
              type='button'
              className='fc-btn is-primary is-pill'
              disabled={Boolean(busy)}
              onClick={() => {
                void (async () => {
                  setBusy({ label: t('正在更新…') })
                  try {
                    for (const update of packUpdates) {
                      const res = await updatePlugin(update.id)
                      if (res.operation) await runOperation(res.operation, t('更新 {id}', { id: update.id }))
                    }
                    const pendingThirdParty = [
                      ...taskUpdates.filter(update => thirdPartyInput(update)),
                      ...collectorUpdates.filter(update => thirdPartyInput(update)),
                    ].length
                    for (const update of taskUpdates) {
                      if (thirdPartyInput(update)) continue
                      await installTaskPluginFromStore(update.id)
                    }
                    for (const update of collectorUpdates) {
                      if (thirdPartyInput(update)) continue
                      await installCollectorFromStore(update.id)
                    }
                    store.toast(t('插件更新完成'), 'success')
                    if (pendingThirdParty > 0) {
                      store.toast(t('有 {n} 个第三方源插件需要逐个确认后更新', { n: pendingThirdParty }), 'info')
                    }
                  } catch (cause) {
                    store.toast(errorText(cause), 'danger')
                  } finally {
                    setBusy(null)
                    refreshAll()
                  }
                })()
              }}
            >
              {t('全部更新')}
            </button>
            <button type='button' className='fc-btn is-pill' disabled={Boolean(busy)} onClick={checkUpdates}>
              {t('检查更新')}
            </button>
          </div>
          {packUpdates.length ? (
            <>
              <SectionHeader title={t('提供商插件')} />
              <div className='fc-plugin-list'>
                {packUpdates.map(update => {
                  const pack = packs.find(item => item.id === update.id)
                  if (!pack) return null
                  return renderPackCard(pack)
                })}
              </div>
            </>
          ) : null}
          {taskUpdates.length ? (
            <>
              <SectionHeader title={t('定时任务插件')} />
              <div className='fc-plugin-list'>
                {taskUpdates.map(update => {
                  const plugin = taskPlugins.find(item => item.id === update.id)
                  return (
                    <div key={update.id} className='fc-plugin-card'>
                      <div className='fc-plugin-card-main'>
                        <div className='fc-plugin-card-body'>
                          <div className='fc-plugin-card-title'>
                            <span>{plugin?.name || update.id}</span>
                            <TonalChip tone='warning'>{t('可更新')}</TonalChip>
                          </div>
                          <div className='fc-plugin-card-sub'>
                            {t('版本 {version}', { version: update.current || '—' })} → {update.latest || ''}
                          </div>
                        </div>
                        <button
                          type='button'
                          className='fc-btn is-primary is-sm is-pill'
                          disabled={Boolean(busy)}
                          onClick={() => {
                            const target = thirdPartyInput({
                              id: update.id,
                              sourceKind: update.sourceKind,
                              sourceId: update.sourceId,
                              category: 'scheduled_task',
                            })
                            if (target) {
                              beginThirdParty(target, {
                                id: update.id,
                                name: plugin?.name || update.id,
                                version: update.latest || '',
                                category: 'scheduled_task',
                                sourceKind: update.sourceKind,
                                sourceId: update.sourceId,
                              })
                              return
                            }
                            void withBusy(t('正在更新…'), async () => {
                              await installTaskPluginFromStore(update.id)
                              store.toast(t('已更新 {name}', { name: plugin?.name || update.id }), 'success')
                              refreshAll()
                            })
                          }}
                        >
                          {t('更新')}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          ) : null}
          {collectorUpdates.length ? (
            <>
              <SectionHeader title={t('用量采集插件')} />
              <div className='fc-plugin-list'>
                {collectorUpdates.map(update => (
                  <div key={update.id} className='fc-plugin-card'>
                    <div className='fc-plugin-card-main'>
                      <div className='fc-plugin-card-body'>
                        <div className='fc-plugin-card-title'>
                          <span>{collectorPacks.find(item => item.id === update.id)?.name || update.id}</span>
                          <TonalChip tone='warning'>{t('可更新')}</TonalChip>
                        </div>
                        <div className='fc-plugin-card-sub'>
                          {t('版本 {version}', { version: update.current || '—' })} → {update.latest || ''}
                        </div>
                      </div>
                      <button
                        type='button'
                        className='fc-btn is-primary is-sm is-pill'
                        disabled={Boolean(busy)}
                        onClick={() => {
                          const target = thirdPartyInput({
                            id: update.id,
                            sourceKind: update.sourceKind,
                            sourceId: update.sourceId,
                            category: 'local_collector',
                          })
                          if (target) {
                            beginThirdParty(target, {
                              id: update.id,
                              name: collectorPacks.find(item => item.id === update.id)?.name || update.id,
                              version: update.latest || '',
                              category: 'local_collector',
                              sourceKind: update.sourceKind,
                              sourceId: update.sourceId,
                            })
                            return
                          }
                          void withBusy(t('正在更新…'), async () => {
                            await installCollectorFromStore(update.id)
                            refreshAll()
                          })
                        }}
                      >
                        {t('更新')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </>
      )
    }

    if (rail === 'providers') {
      if (!packs.length) {
        return (
          <EmptyBlock
            icon='cube'
            title={t('还没有提供商插件')}
            description={t('去商店安装官方或社区的提供商插件。')}
            action={
              <button type='button' className='fc-btn is-primary is-pill' onClick={() => setRail('store')}>
                {t('去商店')}
              </button>
            }
          />
        )
      }
      return <div className='fc-plugin-list'>{packs.map(renderPackCard)}</div>
    }

    if (rail === 'scheduled') {
      return (
        <>
          {taskPlugins.length ? (
            <>
              <SectionHeader
                title={t('已安装')}
                trailing={<span className='fc-stat-meta'>{t('{n} 个', { n: formatNumber(taskPlugins.length) })}</span>}
              />
              <div className='fc-plugin-list'>{taskPlugins.map(renderTaskCard)}</div>
            </>
          ) : null}
          {taskStore.length ? (
            <>
              <SectionHeader title={t('商店')} />
              <div className='fc-plugin-list'>
                {taskStore.map(item => {
                  const installedAlready = installedTaskIds.has(item.id)
                  return (
                    <div
                      key={item.id}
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
                            <TonalChip tone={item.sourceKind === 'official' ? 'primary' : 'neutral'}>
                              {item.sourceKind === 'official' ? t('官方') : item.sourceKind === 'community_wasm' ? t('社区') : t('自定义源')}
                            </TonalChip>
                          </div>
                          <div className='fc-plugin-card-sub'>{t('版本 {version}', { version: item.version || '—' })}</div>
                          {item.description ? <p className='fc-plugin-card-desc'>{item.description}</p> : null}
                        </div>
                      </div>
                      <button
                        type='button'
                        className={`fc-btn is-sm is-pill fc-plugin-inline-action ${installedAlready ? '' : 'is-primary'}`}
                        disabled={Boolean(busy) || installedAlready}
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
                })}
              </div>
            </>
          ) : null}
          {!taskPlugins.length && !taskStore.length ? (
            <EmptyBlock icon='clock' title={t('暂无定时任务插件')} description={t('可在「定时任务」页编写自定义脚本任务。')} />
          ) : null}
        </>
      )
    }

    if (rail === 'collectors') {
      return (
        <>
          <div className='fc-plugin-note'>
            {t('用量采集插件在 Android 上可安装，但手机沙箱读不到其它 App 的数据，通常采集不到内容。')}
          </div>
          {collectorPacks.length ? (
            <div className='fc-plugin-list'>{collectorPacks.map(renderCollectorCard)}</div>
          ) : null}
          {collectorStore.length ? (
            <>
              <SectionHeader title={t('商店')} />
              <div className='fc-plugin-list'>
                {collectorStore.map(item => {
                  const installedAlready = installedCollectorIds.has(item.id)
                  return (
                    <div
                      key={item.id}
                      className='fc-plugin-card'
                      role='button'
                      tabIndex={0}
                      onClick={() => setStoreDetail({ kind: 'collector', item })}
                    >
                      <div className='fc-plugin-card-main'>
                        <div className='fc-plugin-card-body'>
                          <div className='fc-plugin-card-title'>
                            <span>{item.name || item.id}</span>
                            <TonalChip tone={item.sourceKind === 'official' ? 'primary' : 'neutral'}>
                              {item.sourceKind === 'official' ? t('官方') : t('社区')}
                            </TonalChip>
                          </div>
                          <div className='fc-plugin-card-sub'>{t('版本 {version}', { version: item.version || '—' })}</div>
                          {item.description ? <p className='fc-plugin-card-desc'>{item.description}</p> : null}
                        </div>
                      </div>
                      <button
                        type='button'
                        className={`fc-btn is-sm is-pill fc-plugin-inline-action ${installedAlready ? '' : 'is-primary'}`}
                        disabled={Boolean(busy) || installedAlready}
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
                })}
              </div>
            </>
          ) : null}
          {!collectorPacks.length && !collectorStore.length ? (
            <EmptyBlock icon='database' title={t('暂无用量采集插件')} description={t('用量采集插件用于扫描本机 AI 客户端日志。')} />
          ) : null}
        </>
      )
    }

    // store
    return (
      <>
        <div className='fc-stat-ranges'>
          {STORE_FILTERS.map(filter => (
            <button
              key={filter.id}
              type='button'
              className={`fc-stat-range-chip ${storeFilter === filter.id ? 'is-active' : ''}`}
              onClick={() => setStoreFilter(filter.id)}
            >
              {t(filter.label)}
            </button>
          ))}
        </div>
        <div className='fc-plugin-update-actions'>
          <button type='button' className='fc-btn is-pill' disabled={Boolean(busy)} onClick={() => setInstallOpen(true)}>
            {t('安装插件')}
          </button>
          <button
            type='button'
            className='fc-btn is-pill'
            disabled={storeLoading}
            onClick={() => {
              setStoreData(null)
              setReloadTick(n => n + 1)
            }}
          >
            {storeLoading ? t('正在刷新…') : t('刷新商店')}
          </button>
        </div>
        {storeError ? <div className='fc-plugin-error'>{storeError}</div> : null}
        {storeData?.catalog?.reason && storeData.catalog.error ? (
          <div className='fc-plugin-note'>{storeData.catalog.reason}</div>
        ) : null}
        {storeLoading && !storeData ? (
          <div className='fc-inner-block fc-inline-loading'>
            <span className='fc-inline-spinner' aria-hidden='true' />
            <span>{t('正在加载商店…')}</span>
          </div>
        ) : filteredStoreItems.length ? (
          <div className='fc-plugin-list'>{filteredStoreItems.map(renderStoreItem)}</div>
        ) : (
          <EmptyBlock
            icon='cube'
            title={t('商店里还没有可安装的插件')}
            description={t('可以添加自定义插件源，或从本地文件 / GitHub 仓库安装。')}
          />
        )}
      </>
    )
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
          <span>{t('已安装 {n}', { n: formatNumber(totalInstalled) })}</span>
          {updatableCount > 0 ? <span className='is-warn'>{t('可更新 {n}', { n: formatNumber(updatableCount) })}</span> : null}
        </div>
      </div>

      {installed?.target ? (
        <div className='fc-plugin-target'>{t('目标平台：{target}', { target: installed.target })}</div>
      ) : null}

      {/* 分段 */}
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
            {t(item.label)}
            {item.id === 'updatable' && updatableCount > 0 ? ` ${updatableCount}` : ''}
          </button>
        ))}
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

      {renderRail()}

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
    </CommonScaffold>
  )
}

type CollectorPackLike = {
  id: string
  packId?: string
  name?: string
  version?: string
  description?: string | null
  enabled?: boolean
  signed?: boolean
  detected?: boolean
  iconUrl?: string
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
