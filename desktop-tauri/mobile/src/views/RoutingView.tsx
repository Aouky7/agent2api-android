import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { effectiveParallelFor, fetchRoutingParallel, type ParallelSettings } from '../core/api-routing'
import {
  STRATEGY_OPTIONS,
  fetchCompactRoutes,
  fetchRoutingGroups,
  fetchRoutingWorkspace,
  fetchTitleRoutes,
  fetchVisionCompat,
  newRouteId,
  normalizeRouteModel,
  routeGroupFieldsError,
  saveRoutingProfile,
  editableProfile,
  strategyText,
  stickyText,
  type CompactView,
  type RouteGroup,
  type RouteGroups,
  type RouteModelChoice,
  type RoutingWorkspace,
  type TitleView,
  type VisionView,
} from '../core/api-routing-config'
import { formatRelativeTime, providerDisplayName } from '../core/format'
import { t } from '../core/i18n'
import { serverIdentity } from '../core/servers'
import { store, useStore } from '../core/store'
import { useBackLayer } from '../core/back-layers'
import {
  CommonCard,
  CommonScaffold,
  EmptyBlock,
  ListGroup,
  ListItem,
  SearchField,
  SectionHeader,
  SegmentedControl,
  TonalChip,
  TonalIconButton,
} from '../ui/components'
import { ProviderAvatar } from '../ui/icons'
import { ConfirmSheet } from './models/shared'
import { AppModal } from './models/shared'
import { RoutingErrorsPanel } from './RoutingErrorsPanel'
import { RoutingParallelPanel } from './RoutingParallelPanel'
import { RoutingStickySheet } from './RoutingStickySheet'
import { ProfileEditor } from './routing/ProfileEditor'
import { RouteGroupEditor, createRouteMembers } from './routing/RouteGroupEditor'
import { ReplayPanel } from './routing/ReplayPanel'
import { CompactRoutesPanel, TitleRoutesPanel, VisionRoutesPanel } from './routing/SpecialRoutes'
import { MultiSelectModal, QueuePreviewCard } from './routing/shared'

type RoutingTab = 'config' | 'replay' | 'parallel' | 'errors'
type SpecialKey = 'compact' | 'vision' | 'title'

type RouteSub =
  | { kind: 'global' }
  | { kind: 'profile'; model: string }
  | {
      kind: 'group'
      groupId: string
      isNew?: boolean
      initialGroup?: RouteGroup
      initialRevision?: string
    }
  | { kind: 'special'; special: SpecialKey }
  | { kind: 'queue' }

const SPECIAL_META: Array<{ key: SpecialKey; label: string; icon: 'database' | 'eye' | 'spark'; desc: string }> = [
  { key: 'compact', label: '压缩上下文', icon: 'database', desc: '把上下文压缩请求改写为指定模型重发' },
  { key: 'vision', label: '图片兼容', icon: 'eye', desc: '让纯文本模型支持图片：辅助识图或整体接管' },
  { key: 'title', label: '标题生成', icon: 'spark', desc: '把会话标题请求改写到更便宜的模型' },
]

export function RoutingView({ active = true }: { active?: boolean }) {
  const { server, revision, navTabs } = useStore()
  const [tab, setTab] = useState<RoutingTab>('config')
  const [sub, setSub] = useState<RouteSub | null>(null)
  const [subDirty, setSubDirty] = useState(false)
  const subDirtyRef = useRef(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)

  const [workspace, setWorkspace] = useState<RoutingWorkspace | null>(null)
  const [groupsData, setGroupsData] = useState<RouteGroups | null>(null)
  const [parallelSettings, setParallelSettings] = useState<ParallelSettings | null>(null)
  const [compactView, setCompactView] = useState<CompactView | null>(null)
  const [visionView, setVisionView] = useState<VisionView | null>(null)
  const [titleView, setTitleView] = useState<TitleView | null>(null)

  const [homeLoading, setHomeLoading] = useState(true)
  const [subRefreshNonce, setSubRefreshNonce] = useState(0)
  const [parallelNonce, setParallelNonce] = useState(0)
  const [errorsNonce, setErrorsNonce] = useState(0)
  const [stickySheetOpen, setStickySheetOpen] = useState(false)
  const [stickyModelFilter, setStickyModelFilter] = useState<string | undefined>(undefined)
  const [replayInitialModel, setReplayInitialModel] = useState<string | undefined>(undefined)
  const [openError, setOpenError] = useState('')

  const handleSubDirtyChange = useCallback((dirty: boolean) => {
    subDirtyRef.current = dirty
    setSubDirty(dirty)
  }, [])

  const loadHome = useCallback(async (silent = false) => {
    const id = serverIdentity()
    if (!server?.base) return
    if (!silent) setHomeLoading(true)
    setOpenError('')
    try {
      const wsRaw = await fetchRoutingWorkspace()
      if (serverIdentity() !== id) return
      const ws = 'unchanged' in wsRaw && wsRaw.unchanged ? null : (wsRaw as RoutingWorkspace)
      const [groups, parallel, compact, vision, title] = await Promise.all([
        fetchRoutingGroups().catch(() => null),
        fetchRoutingParallel().catch(() => null),
        fetchCompactRoutes().catch(() => null),
        fetchVisionCompat().catch(() => null),
        fetchTitleRoutes().catch(() => null),
      ])
      if (serverIdentity() !== id) return
      if (ws) setWorkspace(ws)
      if (groups) setGroupsData(groups)
      if (parallel) setParallelSettings(parallel.settings)
      if (compact) setCompactView(compact)
      if (vision) setVisionView(vision)
      if (title) setTitleView(title)
    } catch (err) {
      if (!silent) setOpenError(err instanceof Error ? err.message : t('加载路由配置失败'))
    } finally {
      if (!silent && serverIdentity() === id) setHomeLoading(false)
    }
  }, [server?.base])

  useEffect(() => {
    if (!active) return
    void loadHome()
  }, [loadHome, revision, active])

  const closeSubImmediate = useCallback(() => {
    subDirtyRef.current = false
    setSubDirty(false)
    setSub(null)
    setSubRefreshNonce(n => n + 1)
  }, [])

  const requestCloseSub = useCallback(() => {
    if (subDirtyRef.current) setConfirmLeave(true)
    else closeSubImmediate()
  }, [closeSubImmediate])

  useBackLayer(active && Boolean(sub) && tab === 'config', requestCloseSub)

  const openSub = (next: RouteSub) => {
    subDirtyRef.current = false
    setSubDirty(false)
    setSub(next)
  }

  const groupModelsLower = useMemo(
    () => new Set((groupsData?.groups || []).map(g => g.group.model.toLowerCase())),
    [groupsData],
  )

  const independentModels = useMemo(() => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const m of workspace?.configuredModels || []) {
      const lower = m.toLowerCase()
      if (groupModelsLower.has(lower) || seen.has(lower)) continue
      seen.add(lower)
      result.push(m)
    }
    return result
  }, [workspace, groupModelsLower])

  const reserved = useMemo(() => {
    const vals = [
      ...(workspace?.models || []),
      ...(workspace?.configuredModels || []),
      ...independentModels,
      ...(groupsData?.catalog || []).map(c => c.model),
      ...(groupsData?.groups || []).map(g => g.group.model),
    ]
    return [...new Set(vals)]
  }, [workspace, independentModels, groupsData])

  const accounts = useMemo(() => {
    if (!workspace) return []
    return workspace.accounts
  }, [workspace])

  const parallelBadge = (targetId: string) => {
    if (!parallelSettings?.enabled) return null
    const eff = effectiveParallelFor(parallelSettings, targetId)
    return eff.enabled ? <TonalChip tone='primary'>{t('{n}路并发', { n: eff.concurrency })}</TonalChip> : null
  }

  const openSpecialSummary = (key: SpecialKey): string => {
    if (key === 'compact' && compactView) return compactView.config.enabled ? `${t('已启用')} · ${t('{n} 条规则', { n: compactView.config.rules.length })}` : t('已关闭')
    if (key === 'vision' && visionView) return visionView.config.enabled ? `${t('已启用')} · ${t('{n} 条规则', { n: visionView.config.rules.length })}` : t('已关闭')
    if (key === 'title' && titleView) return titleView.config.enabled ? `${t('已启用')} · ${t('{n} 条规则', { n: titleView.config.rules.length })}` : t('已关闭')
    return SPECIAL_META.find(s => s.key === key)?.desc || ''
  }

  const handleHeaderRefresh = () => {
    if (tab === 'parallel') setParallelNonce(n => n + 1)
    else if (tab === 'errors') setErrorsNonce(n => n + 1)
    else if (tab === 'config') {
      void loadHome(true)
      setSubRefreshNonce(n => n + 1)
      store.toast(t('已刷新路由数据'), 'success')
    } else {
      store.toast(t('列表会自动刷新，也可在下方手动刷新'), 'info')
    }
  }

  const openModelConfigFromReplay = useCallback(
    (target: { model?: string; groupId?: string }) => {
      setTab('config')
      if (target.groupId && groupsData?.groups.some(row => row.group.id === target.groupId)) {
        openSub({ kind: 'group', groupId: target.groupId })
        return
      }
      const model = (target.model || '').trim().toLowerCase()
      if (model) {
        const matchedGroup = groupsData?.groups.find(row => row.group.model.toLowerCase() === model)
        if (matchedGroup) openSub({ kind: 'group', groupId: matchedGroup.group.id })
        else openSub({ kind: 'profile', model })
      } else {
        openSub({ kind: 'global' })
      }
    },
    [groupsData],
  )

  const subTitle = () => {
    if (!sub) return t('路由')
    switch (sub.kind) {
      case 'global':
        return t('全局默认规则')
      case 'profile':
        return sub.model
      case 'group':
        return sub.isNew
          ? t('新建自定义路由组')
          : groupsData?.groups.find(g => g.group.id === sub.groupId)?.group.name || t('自定义路由组')
      case 'special':
        return t(SPECIAL_META.find(s => s.key === sub.special)?.label || '')
      case 'queue':
        return t('候选队列预演')
    }
  }

  const stickyHeader = (
    <SegmentedControl<RoutingTab>
      value={tab}
      onChange={next => {
        setTab(next)
        if (next !== 'replay') setReplayInitialModel(undefined)
      }}
      options={[
        { id: 'config', label: t('路由配置') },
        { id: 'replay', label: t('请求回放') },
        { id: 'parallel', label: t('并发请求') },
        { id: 'errors', label: t('错误处理') },
      ]}
    />
  )

  return (
    <>
      <CommonScaffold
        title={tab === 'config' && sub ? subTitle() : t('路由')}
        onBack={navTabs.includes('routing') ? undefined : () => store.returnFromSubPage()}
        stickyHeader={stickyHeader}
        actions={
          <>
            <TonalIconButton
              icon='key'
              label={t('粘性')}
              onClick={() => {
                setStickyModelFilter(undefined)
                setStickySheetOpen(true)
              }}
              title={t('活跃粘性会话与改绑')}
            />
            <TonalIconButton
              icon='sliders'
              onClick={() => store.openSheet({ kind: 'forwarding-config' })}
              title={t('转发与超时参数')}
            />
            <TonalIconButton icon='refresh' onClick={handleHeaderRefresh} title={t('刷新')} />
          </>
        }
      >
        {tab === 'replay' ? (
          <ReplayPanel
            active={active && tab === 'replay'}
            initialModel={replayInitialModel}
            onOpenModelConfig={openModelConfigFromReplay}
          />
        ) : tab === 'parallel' ? (
          <RoutingParallelPanel refreshNonce={parallelNonce} />
        ) : tab === 'errors' ? (
          <RoutingErrorsPanel refreshNonce={errorsNonce} />
        ) : sub ? (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <button type='button' className='rt-link-btn' style={{ fontSize: 14 }} onClick={requestCloseSub}>
                ‹ {t('返回路由配置')}
              </button>
              {subDirty ? <TonalChip tone='warning'>{t('未保存')}</TonalChip> : null}
            </div>

            {sub.kind === 'global' ? (
              <ProfileEditor
                scope=''
                refreshToken={subRefreshNonce}
                onDirtyChange={handleSubDirtyChange}
                onSaved={() => void loadHome(true)}
                onOpenSticky={model => {
                  setStickyModelFilter(model)
                  setStickySheetOpen(true)
                }}
                onOpenParallel={() => setTab('parallel')}
                onOpenTimeout={() => store.openSheet({ kind: 'forwarding-config' })}
              />
            ) : sub.kind === 'profile' ? (
              <ProfileEditor
                key={sub.model}
                scope={sub.model}
                refreshToken={subRefreshNonce}
                onDirtyChange={handleSubDirtyChange}
                onSaved={() => void loadHome(true)}
                onDeleted={() => {
                  closeSubImmediate()
                  void loadHome(true)
                }}
                onOpenSticky={model => {
                  setStickyModelFilter(model)
                  setStickySheetOpen(true)
                }}
                onOpenParallel={() => setTab('parallel')}
                onOpenTimeout={() => store.openSheet({ kind: 'forwarding-config' })}
              />
            ) : sub.kind === 'group' ? (
              sub.isNew && sub.initialGroup ? (
                groupsData ? (
                  <RouteGroupEditor
                    key={sub.groupId}
                    initialGroup={sub.initialGroup}
                    initialRevision={sub.initialRevision || groupsData.newRevision}
                    isNew
                    reserved={reserved}
                    catalog={groupsData.catalog}
                    accounts={accounts}
                    sortingOrder={workspace?.sorting?.accountOrder || {}}
                    onGroupsChanged={setGroupsData}
                    onSaved={() => {
                      void loadHome(true)
                    }}
                    onDeleted={closeSubImmediate}
                    onDirtyChange={handleSubDirtyChange}
                  />
                ) : (
                  <EmptyBlock icon='clock' title={t('正在准备路由组数据…')} />
                )
              ) : groupsData ? (
                (() => {
                  const row = groupsData.groups.find(item => item.group.id === sub.groupId)
                  if (!row) {
                    return (
                      <EmptyBlock
                        icon='route'
                        title={t('未找到该路由组（可能已被删除）')}
                        action={
                          <button type='button' className='fc-btn is-primary is-sm' onClick={closeSubImmediate}>
                            {t('返回列表')}
                          </button>
                        }
                      />
                    )
                  }
                  return (
                    <RouteGroupEditor
                      key={sub.groupId}
                      initialGroup={row.group}
                      initialRevision={row.revision}
                      isNew={false}
                      reserved={reserved}
                      catalog={groupsData.catalog}
                      accounts={accounts}
                      sortingOrder={workspace?.sorting?.accountOrder || {}}
                      onGroupsChanged={setGroupsData}
                      onSaved={() => {
                        void loadHome(true)
                      }}
                      onDeleted={closeSubImmediate}
                      onDirtyChange={handleSubDirtyChange}
                    />
                  )
                })()
              ) : (
                <EmptyBlock icon='clock' title={t('正在加载路由组…')} />
              )
            ) : sub.kind === 'special' ? (
              sub.special === 'compact' ? (
                <CompactRoutesPanel onDirtyChange={handleSubDirtyChange} onOpenReplay={() => { if (subDirtyRef.current) { store.toast(t('请先保存或放弃当前未保存的路由草稿，再查看回放'), 'info'); return } setReplayInitialModel(undefined); setSub(null); setTab('replay') }} />
              ) : sub.special === 'vision' ? (
                <VisionRoutesPanel onDirtyChange={handleSubDirtyChange} onOpenReplay={() => { if (subDirtyRef.current) { store.toast(t('请先保存或放弃当前未保存的路由草稿，再查看回放'), 'info'); return } setReplayInitialModel(undefined); setSub(null); setTab('replay') }} />
              ) : (
                <TitleRoutesPanel onDirtyChange={handleSubDirtyChange} onOpenReplay={() => { if (subDirtyRef.current) { store.toast(t('请先保存或放弃当前未保存的路由草稿，再查看回放'), 'info'); return } setReplayInitialModel(undefined); setSub(null); setTab('replay') }} />
              )
            ) : (
              <>
                <CommonCard>
                  <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{t('按模型模拟下一次选号')}</div>
                  <div className='rt-hint'>
                    {t('输入任意模型名，模拟命中该模型时（含路由组、模型独立配置或全局规则）的真实候选顺序；也可用下方能力过滤和首选失败模拟测试容灾。')}
                  </div>
                  {workspace?.queue?.lastRequestModel ? (
                    <div className='rt-hint' style={{ marginTop: 6 }}>
                      {t('最近一次请求的模型')}：<span className='fc-mono'>{workspace.queue.lastRequestModel}</span>（下方输入框已默认填入，可直接点预演）
                    </div>
                  ) : null}
                </CommonCard>
                <QueuePreviewCard
                  showModelInput
                  defaultModel={workspace?.queue?.lastRequestModel || ''}
                  buildInput={({ failFirst, needs }) => ({ model: '', needs, failFirst })}
                />
              </>
            )}
          </div>
        ) : homeLoading && !workspace ? (
          <EmptyBlock icon='route' title={t('正在加载路由配置…')} />
        ) : (
          <>
            {openError ? (
              <div className='rt-error-box'>
                {openError}
                <button type='button' className='rt-link-btn' style={{ marginLeft: 8 }} onClick={() => void loadHome()}>
                  {t('重试')}
                </button>
              </div>
            ) : null}

            <CommonCard>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 14.5, fontWeight: 700 }}>{t('当前全局选路概览')}</span>
                <button type='button' className='rt-link-btn' onClick={() => openSub({ kind: 'global' })}>
                  {t('全局默认设置')}
                </button>
              </div>
              <div className='rt-chip-row' style={{ marginTop: 0 }}>
                <TonalChip tone='primary'>{strategyText(workspace?.settings.routingStrategy)}</TonalChip>
                <TonalChip>{stickyText(workspace?.settings.routingSticky)}</TonalChip>
                {parallelSettings?.enabled ? <TonalChip tone='success'>{t('并发提速开启')}</TonalChip> : null}
              </div>
              <div className='rt-kv-grid'>
                <div className='rt-kv-cell' onClick={() => openSub({ kind: 'global' })} style={{ cursor: 'pointer' }}>
                  <div className='rt-kv-k'>{t('全局可用候选（粗略）')}</div>
                  <div className='rt-kv-v'>{workspace?.queue?.ordered?.length ?? '—'} 个</div>
                </div>
                <div className='rt-kv-cell' onClick={() => { setStickyModelFilter(undefined); setStickySheetOpen(true) }} style={{ cursor: 'pointer' }}>
                  <div className='rt-kv-k'>{t('活跃粘性绑定')}</div>
                  <div className='rt-kv-v'>{workspace?.stickyCount ?? '—'} 条</div>
                </div>
              </div>
            </CommonCard>

            <SectionHeader title={t('默认规则')} />
            <ListGroup>
              <ListItem
                icon='globe'
                title={t('全局默认')}
                subtitle={t('策略、粘性、熔断保护、参与账号与账号顺序')}
                chevron
                onClick={() => openSub({ kind: 'global' })}
              />
              <ListItem
                icon='search'
                title={t('候选队列预演')}
                subtitle={t('按模型或能力条件模拟候选顺序，无副作用')}
                chevron
                onClick={() => openSub({ kind: 'queue' })}
              />
              <ListItem
                icon='key'
                title={t('会话粘滞管理')}
                subtitle={t('查看活跃会话绑定、解除或强制改绑账号')}
                trailing={workspace?.stickyCount ? <TonalChip tone='primary'>{workspace.stickyCount}</TonalChip> : undefined}
                chevron
                onClick={() => {
                  setStickyModelFilter(undefined)
                  setStickySheetOpen(true)
                }}
              />
            </ListGroup>

            <SectionHeader title={t('特殊请求路由')} />
            <ListGroup>
              {SPECIAL_META.map(item => (
                <ListItem
                  key={item.key}
                  icon={item.icon}
                  title={t(item.label)}
                  subtitle={openSpecialSummary(item.key)}
                  chevron
                  onClick={() => openSub({ kind: 'special', special: item.key })}
                />
              ))}
            </ListGroup>

            <SectionHeader
              title={t('模型路由')}
              trailing={
                <button type='button' className='rt-link-btn' onClick={() => setCreateOpen(true)}>
                  + {t('新增')}
                </button>
              }
            />
            {independentModels.length === 0 ? (
              <div className='rt-hint' style={{ margin: '0 2px 12px', lineHeight: 1.6 }}>
                {t('还没有模型独立配置。点「+ 新增」为某个模型单独设置选号策略或参与名单；未配置的模型都跟随「全局默认」。')}
              </div>
            ) : (
              <ListGroup>
                {independentModels.map(model => (
                  <ListItem
                    key={model}
                    icon='route'
                    title={<span className='fc-mono'>{model}</span>}
                    subtitle={t('独立路由配置 · 点击编辑或恢复跟随全局')}
                    trailing={parallelBadge(`model:${model}`)}
                    chevron
                    onClick={() => openSub({ kind: 'profile', model })}
                  />
                ))}
              </ListGroup>
            )}

            <SectionHeader
              title={t('自定义路由组')}
              trailing={
                <button type='button' className='rt-link-btn' onClick={() => setCreateOpen(true)}>
                  + {t('新增')}
                </button>
              }
            />
            {(groupsData?.groups || []).length === 0 ? (
              <div className='rt-hint' style={{ margin: '0 2px 12px', lineHeight: 1.6 }}>
                {t('自定义路由组可以把多家、多个模型组合成一个自定义模型 ID（含别名重定向）。创建后客户端直接请求该 ID，API Key 里也可按组授权。')}
              </div>
            ) : (
              (groupsData?.groups || []).map(({ group }) => {
                const activeMembers = group.members.filter(m => m.included)
                return (
                  <div
                    key={group.id}
                    className='rt-rule-card'
                    style={{ cursor: 'pointer' }}
                    onClick={() => openSub({ kind: 'group', groupId: group.id })}
                  >
                    <div className='rt-rule-head'>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 700 }}>{group.name || group.model}</div>
                        <div className='rt-mono' style={{ fontSize: 12, color: 'var(--fc-primary)', marginTop: 2 }}>
                          {group.model}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={e => e.stopPropagation()}>
                        {parallelBadge(`group:${group.id}`)}
                      </div>
                    </div>
                    <div className='rt-chip-row'>
                      <TonalChip tone={activeMembers.length > 0 ? 'success' : 'warning'}>
                        {t('{n} 个成员参与', { n: activeMembers.length })}
                      </TonalChip>
                      <TonalChip>{t(STRATEGY_OPTIONS.find(s => s.value === group.strategy)?.label || group.strategy)}</TonalChip>
                      {(group.matchers || []).length ? <TonalChip>{t('{n} 条匹配规则', { n: group.matchers?.length || 0 })}</TonalChip> : null}
                    </div>
                    {group.description ? <div className='rt-rule-meta'>{group.description}</div> : null}
                  </div>
                )
              })
            )}

            <button
              type='button'
              className='fc-btn is-primary is-tonal'
              style={{ width: '100%', marginTop: 4, padding: '12px 0' }}
              onClick={() => setCreateOpen(true)}
            >
              + {t('新增路由配置')}
            </button>
          </>
        )}
      </CommonScaffold>

      <RoutingStickySheet
        open={stickySheetOpen}
        model={stickyModelFilter}
        onClose={() => setStickySheetOpen(false)}
        onChanged={() => void loadHome(true)}
      />

      {confirmLeave ? (
        <ConfirmSheet
          title={t('有未保存的修改')}
          message={t('当前页面还有未保存的修改，离开将丢弃这些修改。确定离开吗？')}
          confirmLabel={t('放弃并离开')}
          danger
          onConfirm={() => {
            setConfirmLeave(false)
            closeSubImmediate()
          }}
          onClose={() => setConfirmLeave(false)}
        />
      ) : null}

      {createOpen ? (
        <CreateRouteModal
          workspace={workspace}
          groupsData={groupsData}
          reserved={reserved}
          onClose={() => setCreateOpen(false)}
          onModelCreated={model => {
            setCreateOpen(false)
            void loadHome(true)
            openSub({ kind: 'profile', model })
          }}
          onGroupDraftCreated={group => {
            setCreateOpen(false)
            openSub({ kind: 'group', groupId: group.id, isNew: true, initialGroup: group })
          }}
        />
      ) : null}
    </>
  )
}

function CreateRouteModal({
  workspace,
  groupsData,
  reserved,
  onClose,
  onModelCreated,
  onGroupDraftCreated,
}: {
  workspace: RoutingWorkspace | null
  groupsData: RouteGroups | null
  reserved: string[]
  onClose: () => void
  onModelCreated: (model: string) => void
  onGroupDraftCreated: (group: RouteGroup) => void
}) {
  const [type, setType] = useState<'model' | 'group'>('model')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [groupName, setGroupName] = useState('')
  const [groupModel, setGroupModel] = useState('')
  const [ownedBy, setOwnedBy] = useState('')
  const [memberKeys, setMemberKeys] = useState<string[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)

  const groupModelsLower = useMemo(
    () => new Set((groupsData?.groups || []).map(g => g.group.model.toLowerCase())),
    [groupsData],
  )
  const independentLower = useMemo(
    () => new Set((workspace?.configuredModels || []).map(m => m.toLowerCase()).filter(m => !groupModelsLower.has(m))),
    [workspace, groupModelsLower],
  )

  const modelChoices = useMemo(() => {
    const seen = new Map<string, { model: string; providers: string[] }>()
    const catalog = groupsData?.catalog || []
    for (const c of catalog) {
      const key = c.model.toLowerCase()
      if (groupModelsLower.has(key) || independentLower.has(key)) continue
      const entry = seen.get(key) || { model: c.model, providers: [] }
      if (!entry.providers.includes(c.provider)) entry.providers.push(c.provider)
      seen.set(key, entry)
    }
    for (const m of workspace?.models || []) {
      const key = m.toLowerCase()
      if (groupModelsLower.has(key) || independentLower.has(key) || seen.has(key)) continue
      seen.set(key, { model: m, providers: [] })
    }
    const lastUsed = workspace?.modelLastUsed || {}
    return [...seen.values()].sort((a, b) => {
      const la = lastUsed[a.model.toLowerCase()] || lastUsed[a.model] || 0
      const lb = lastUsed[b.model.toLowerCase()] || lastUsed[b.model] || 0
      if (la !== lb) return lb - la
      return a.model.localeCompare(b.model)
    })
  }, [workspace, groupsData, groupModelsLower, independentLower])

  const q = search.trim().toLowerCase()
  const filteredModels = modelChoices.filter(
    item => !q || item.model.toLowerCase().includes(q) || item.providers.some(p => providerDisplayName(p).toLowerCase().includes(q)),
  )

  const createModel = async (rawModel: string) => {
    const target = normalizeRouteModel(rawModel)
    if (!target || busy) return
    if (groupModelsLower.has(target)) {
      setError(t('该名称已被自定义路由组占用'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const wsRaw = await fetchRoutingWorkspace(target)
      const ws = wsRaw as RoutingWorkspace
      if (!ws.revision) throw new Error(t('路由配置版本不可用'))
      const profile = editableProfile(ws)
      if (!profile.providerScope) profile.providerScope = 'all'
      profile.disabledProviders = profile.providerScope === 'selected' ? profile.disabledProviders.filter(id => profile.providers.includes(id)) : []
      profile.excludedAccounts = profile.excludedAccounts.filter(id => ws.accounts.some(a => a.id === id))
      profile.accountOrderMode = { ...(profile.accountOrderMode || {}) }
      for (const provider of ws.providers) {
        if (!profile.providers.includes(provider.id)) {
          profile.providers.push(provider.id)
          if (profile.providerScope === 'selected') profile.disabledProviders.push(provider.id)
        }
        profile.accountOrderMode[provider.id] = 'followGroup'
        if (!profile.accountOrder[provider.id]) {
          profile.accountOrder[provider.id] = ws.accounts
            .filter(a => a.provider === provider.id)
            .sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0))
            .map(a => a.id)
        }
      }
      await saveRoutingProfile({ model: target, profile, revision: ws.revision })
      store.toast(t('已创建模型独立配置，可继续修改后保存'), 'success')
      onModelCreated(target)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('创建模型独立路由失败'))
    } finally {
      setBusy(false)
    }
  }

  const createGroupDraft = () => {
    const fields = { name: groupName, model: normalizeRouteModel(groupModel), description: '', ownedBy, matchers: [] }
    const msg = routeGroupFieldsError(fields, reserved)
    if (msg) {
      setError(msg)
      return
    }
    const catalog = groupsData?.catalog || []
    const keys = new Set(memberKeys)
    const picked = catalog.filter(c => keys.has(`${c.provider}\0${c.model.toLowerCase()}`))
    if (!picked.length) {
      setError(t('请至少选择一个成员模型'))
      return
    }
    const owner = ownedBy.trim()
    const group: RouteGroup = {
      id: newRouteId(),
      name: groupName.trim(),
      model: normalizeRouteModel(groupModel),
      description: '',
      ...(owner ? { ownedBy: owner } : {}),
      strategy: 'order',
      sticky: 'auto',
      members: createRouteMembers(picked),
    }
    onGroupDraftCreated(group)
  }

  const providerOptionsForChoice = useMemo(() => {
    const map = new Map<string, RouteModelChoice>()
    for (const c of groupsData?.catalog || []) {
      if (!map.has(`${c.provider}\0${c.model.toLowerCase()}`)) map.set(`${c.provider}\0${c.model.toLowerCase()}`, c)
    }
    return map
  }, [groupsData])

  return (
    <AppModal
      open
      title={t('新增路由配置')}
      onClose={onClose}
      blockClose={busy}
      footer={
        type === 'group' ? (
          <div style={{ display: 'flex', gap: 10, width: '100%' }}>
            <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={busy} onClick={onClose}>
              {t('取消')}
            </button>
            <button type='button' className='fc-btn is-primary' style={{ flex: 1.5 }} onClick={createGroupDraft}>
              {t('创建草稿')}
            </button>
          </div>
        ) : undefined
      }
    >
      <SegmentedControl<'model' | 'group'>
        value={type}
        onChange={next => {
          setType(next)
          setError('')
        }}
        options={[
          { id: 'model', label: t('模型独立路由') },
          { id: 'group', label: t('自定义路由组') },
        ]}
      />

      {error ? <div className='rt-error-box' style={{ marginTop: 10 }}>{error}</div> : null}

      {type === 'model' ? (
        <div style={{ marginTop: 12 }}>
          <div className='rt-hint' style={{ marginBottom: 8 }}>
            {t('为指定模型创建独立的路由配置，创建后立即带入当前生效的参与方式与全局策略，后续修改不影响全局。')}
          </div>
          <SearchField value={search} onChange={setSearch} placeholder={t('搜索模型名称或提供商…')} />
          <div style={{ maxHeight: 360, overflowY: 'auto', marginTop: 10 }}>
            {filteredModels.slice(0, 60).map(item => (
              <div key={item.model} className='fc-list-item is-clickable' onClick={() => void createModel(item.model)} style={{ borderBottom: '1px solid var(--fc-divider)' }}>
                <div className='fc-list-body'>
                  <div className='fc-list-title fc-mono'>{item.model}</div>
                  <div className='fc-list-subtitle'>
                    {item.providers.length
                      ? `${item.providers.slice(0, 4).map(p => providerDisplayName(p)).join('、')}${item.providers.length > 4 ? ` 等 ${item.providers.length} 家` : ''}`
                      : t('模型')}
                    {(workspace?.modelLastUsed?.[item.model.toLowerCase()] || workspace?.modelLastUsed?.[item.model]) ? (
                      <> · {t('最近使用过')}</>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {q && !filteredModels.some(m => m.model.toLowerCase() === q) ? (
            <button
              type='button'
              className='fc-btn is-tonal is-sm'
              style={{ width: '100%', marginTop: 8 }}
              disabled={busy}
              onClick={() => void createModel(q)}
            >
              {busy ? t('创建中…') : t('按输入名称创建：{name}', { name: q })}
            </button>
          ) : null}
          {!filteredModels.length && !q ? <EmptyBlock icon='search' title={t('没有可添加的模型（可能都已有独立配置）')} /> : null}
        </div>
      ) : (
        <div style={{ marginTop: 12 }}>
          <div className='rt-field'>
            <div className='rt-field-label'>{t('组名')} *</div>
            <input className='fc-input' value={groupName} onChange={e => setGroupName(e.target.value)} placeholder={t('例如：日常省钱')} />
          </div>
          <div className='rt-field'>
            <div className='rt-field-label'>{t('对外模型 ID')} *</div>
            <input
              className='fc-input fc-mono'
              value={groupModel}
              onChange={e => setGroupModel(e.target.value.replace(/\s/g, '').toLowerCase())}
              placeholder='my-daily-route'
            />
          </div>
          <div className='rt-field'>
            <div className='rt-field-label'>{t('归属厂商（可选）')}</div>
            <input className='fc-input' value={ownedBy} onChange={e => setOwnedBy(e.target.value)} placeholder='openai' />
          </div>
          <div className='rt-field'>
            <div className='rt-field-label'>{t('初始成员模型（创建后还可继续调整）')} *</div>
            <button type='button' className='fc-btn is-tonal' style={{ width: '100%' }} onClick={() => setPickerOpen(true)}>
              {memberKeys.length ? t('已选 {n} 个模型，点击修改', { n: memberKeys.length }) : t('选择模型（可跨提供商多选）')}
            </button>
            {memberKeys.length > 0 ? (
              <div className='rt-chip-row'>
                {memberKeys.slice(0, 8).map(key => {
                  const choice = providerOptionsForChoice.get(key)
                  return <TonalChip key={key}>{choice ? choice.model : key.split('\0')[1]}</TonalChip>
                })}
                {memberKeys.length > 8 ? <TonalChip>+{memberKeys.length - 8}</TonalChip> : null}
              </div>
            ) : null}
          </div>
          <div className='rt-hint'>{t('点击「创建草稿」后会打开路由组编辑器，填好策略与匹配规则后点「创建路由组」才真正生效到服务端。')}</div>
        </div>
      )}

      {pickerOpen ? (
        <MultiSelectModal
          title={t('选择成员模型')}
          items={(groupsData?.catalog || []).map(c => ({
            key: `${c.provider}\0${c.model.toLowerCase()}`,
            label: c.model,
            subtitle: `${providerDisplayName(c.provider, c.providerLabel)} · ${t('{n} 个账号', { n: c.accountCount })}`,
            groupLabel: providerDisplayName(c.provider, c.providerLabel),
          }))}
          selected={memberKeys}
          max={256}
          onConfirm={next => {
            setMemberKeys(next)
            setPickerOpen(false)
          }}
          onClose={() => setPickerOpen(false)}
        />
      ) : null}
    </AppModal>
  )
}
