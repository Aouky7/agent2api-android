import { Fragment, useEffect, useRef, useState } from 'react'
import {
  changePanelPassword,
  clearLogs,
  clearRequests,
  fetchDebugMode,
  fetchForwardingBundle,
  fetchLogs,
  fetchRequestDetail,
  fetchRequestFilters,
  fetchRequests,
  saveAutoContinue,
  saveCompatSwitch,
  saveDebugMode,
  type DebugModeLevel,
  saveRetrySettings,
  saveTimeoutSettings,
  type ForwardingBundle,
  type LogEntry,
  type RequestFilterOptions,
  type RequestRow,
} from '../core/api'
import { probe } from '../core/client'
import {
  formatCompact,
  formatDateTime,
  formatDuration,
  providerDisplayName,
  syncProviderLabels,
} from '../core/format'
import { formatCost, pricingSourceLabel, syncPricingDisplay, usePricingDisplay } from '../core/pricing'
import { t } from '../core/i18n'
import { logContext, logSource, logSummary } from '../../../ui-shared/logs'
import { describeRequestProtocol } from '../../../ui-shared/request-protocol'
import { baseLabel, normalizeEntryPath, parseServerInput } from '../core/servers'
import { store, useStore } from '../core/store'
import {
  BottomSheet,
  CommonCard,
  CommonSwitch,
  ConnectedButtonGroup,
  EmptyBlock,
  ListGroup,
  ListItem,
  RecordCard,
  SectionHeader,
  TonalChip,
} from '../ui/components'
import { GlyphIcon } from '../ui/icons'
import { PickerSheet, type PickerOption } from '../ui/pickers'
import { RequestTrafficCard } from './RequestTrafficCard'

/* ─── 1. 服务器管理抽屉 ──────────────────────────────────── */

export function ServersSheet({ onClose }: { onClose: () => void }) {
  const { server, servers } = useStore()
  const [editId, setEditId] = useState<string | undefined>(undefined)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [entryPath, setEntryPath] = useState('')
  const [busy, setBusy] = useState(false)

  const handleSave = async () => {
    const parsed = parseServerInput(address, entryPath)
    if (!parsed) {
      store.toast('请输入合法的 IP 或域名地址', 'danger')
      return
    }
    setBusy(true)
    try {
      const check = await probe(parsed.base)
      store.upsertServer(
        { id: editId, name: name.trim(), base: parsed.base, entryPath: parsed.entryPath || undefined },
        true,
      )
      if (check.ok) {
        store.toast(
          `已连接网关${check.version ? ` v${check.version}` : ''} (${check.latencyMs ?? 1} ms)`,
          'success',
        )
        onClose()
      } else {
        store.toast('已保存服务器，但暂未探测到响应', 'info')
      }
      setEditId(undefined)
      setName('')
      setAddress('')
      setEntryPath('')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '保存失败', 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open title='网关服务器' onClose={onClose}>
      {servers.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <SectionHeader title='已保存的服务器' />
          {servers.map(item => {
            const active = server?.id === item.id
            return (
              <RecordCard
                key={item.id}
                onClick={() => {
                  store.selectServer(item.id)
                  store.toast(`已切换到 ${item.name || baseLabel(item.base)}`, 'success')
                  onClose()
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: 15,
                        fontWeight: 700,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.name || baseLabel(item.base)}
                    </div>
                    <div
                      className='fc-mono'
                      style={{ fontSize: 12, color: 'var(--fc-text-secondary)', marginTop: 2 }}
                    >
                      {item.entryPath ? `${item.base}/${normalizeEntryPath(item.entryPath)}` : item.base}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {active ? <TonalChip tone='primary'>当前使用</TonalChip> : null}
                    <button
                      type='button'
                      className='fc-btn is-sm is-pill'
                      onClick={e => {
                        e.stopPropagation()
                        setEditId(item.id)
                        setName(item.name)
                        setAddress(item.base)
                        setEntryPath(item.entryPath || '')
                      }}
                    >
                      编辑
                    </button>
                    {servers.length > 1 ? (
                      <button
                        type='button'
                        className='fc-btn is-danger is-sm is-pill'
                        onClick={e => {
                          e.stopPropagation()
                          store.deleteServer(item.id)
                          store.toast('已移除服务器', 'info')
                        }}
                      >
                        <GlyphIcon name='trash' size={13} />
                      </button>
                    ) : null}
                  </div>
                </div>
              </RecordCard>
            )
          })}
        </div>
      ) : null}

      <CommonCard>
        <div style={{ fontSize: 14, fontWeight: 700 }}>
          {editId ? '修改服务器地址' : '添加网关服务器'}
        </div>
        <input
          type='text'
          className='fc-input'
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder='备注名称（如 家里电脑、云服务器，选填）'
        />
        <input
          type='text'
          className='fc-input fc-mono'
          value={address}
          onChange={e => setAddress(e.target.value)}
          placeholder='例如 192.168.1.10:3065 或 https://gw.example.com'
        />
        <input
          type='text'
          className='fc-input fc-mono'
          value={entryPath}
          onChange={e => setEntryPath(e.target.value)}
          placeholder='安全入口（选填，若服务器已启用则填写）'
          autoCapitalize='off'
          autoCorrect='off'
        />

        <div style={{ display: 'flex', gap: 8 }}>
          {editId ? (
            <button
              type='button'
              className='fc-btn'
              onClick={() => {
                setEditId(undefined)
                setName('')
                setAddress('')
                setEntryPath('')
              }}
            >
              取消编辑
            </button>
          ) : null}
          <button
            type='button'
            className='fc-btn is-primary'
            style={{ flex: 1 }}
            disabled={!address.trim() || busy}
            onClick={handleSave}
          >
            {busy ? '正在连接探测…' : editId ? '保存并重连' : '连接并保存'}
          </button>
        </div>
      </CommonCard>
    </BottomSheet>
  )
}

/* ─── 2. 请求日志抽屉 ────────────────────────────────────── */

function streamModeLabel(row: RequestRow): string {
  if (row.isStream === true) return '流式'
  if (row.isStream === false) return '非流式'
  if (
    row.firstResponseMs !== null
    && row.firstResponseMs !== undefined
    && row.firstResponseMs > 0
    && (row.durationMs ?? 0) > row.firstResponseMs
  ) {
    return '流式'
  }
  return ''
}

type ReqFilter = 'all' | 'ok' | 'error' | 'running'
type ReqTimeRange = 'all' | '1h' | 'today' | '24h' | '7d' | '30d'

const REQ_PAGE_SIZE = 50

const REQ_FILTERS: ReadonlyArray<{ id: ReqFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'ok', label: '成功' },
  { id: 'error', label: '失败' },
  { id: 'running', label: '进行中' },
]

const REQ_TIME_OPTIONS: ReadonlyArray<{ id: ReqTimeRange; label: string }> = [
  { id: 'all', label: '全部时间' },
  { id: '1h', label: '近 1 小时' },
  { id: 'today', label: '今天' },
  { id: '24h', label: '近 24 小时' },
  { id: '7d', label: '近 7 天' },
  { id: '30d', label: '近 30 天' },
]

function resolveTimeBounds(range: ReqTimeRange): { start?: number; end?: number } {
  if (range === 'all') return {}
  const now = Date.now()
  if (range === '1h') return { start: now - 3600_000 }
  if (range === '24h') return { start: now - 24 * 3600_000 }
  if (range === '7d') return { start: now - 7 * 24 * 3600_000 }
  if (range === '30d') return { start: now - 30 * 24 * 3600_000 }
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return { start: today.getTime() }
}

export function RequestsSheet({ onClose }: { onClose: () => void }) {
  const pricing = usePricingDisplay()
  const [filter, setFilter] = useState<ReqFilter>('all')
  const [providerFilter, setProviderFilter] = useState('')
  const [modelFilter, setModelFilter] = useState('')
  const [timeRange, setTimeRange] = useState<ReqTimeRange>('all')
  const [filterOptions, setFilterOptions] = useState<RequestFilterOptions>({ models: [], providers: [] })
  const [pickerOpen, setPickerOpen] = useState<'provider' | 'model' | 'time' | null>(null)
  const [entries, setEntries] = useState<RequestRow[]>([])
  const [matchedTotal, setMatchedTotal] = useState<number>(0)
  const [selected, setSelected] = useState<RequestRow | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [clearReports, setClearReports] = useState(false)

  const loadFilters = async () => {
    try {
      const opts = await fetchRequestFilters()
      const providers = Array.isArray(opts?.providers) ? opts.providers : []
      syncProviderLabels(providers)
      setFilterOptions({
        models: Array.isArray(opts?.models) ? opts.models : [],
        providers,
      })
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    void loadFilters()
  }, [])

  const listSeqRef = useRef(0)
  const listAbortRef = useRef<AbortController | null>(null)
  const filterKeyRef = useRef('')
  const detailSeqRef = useRef(0)
  const detailAbortRef = useRef<AbortController | null>(null)

  const currentFilterKey = `${filter}|${providerFilter}|${modelFilter}|${timeRange}`
  filterKeyRef.current = currentFilterKey

  const closeDetail = () => {
    detailSeqRef.current += 1
    detailAbortRef.current?.abort()
    detailAbortRef.current = null
    setSelected(null)
  }

  const load = async (options?: {
    append?: boolean
    offset?: number
    status?: ReqFilter
    provider?: string
    model?: string
    range?: ReqTimeRange
  }) => {
    const append = Boolean(options?.append)
    const offset = options?.offset ?? 0
    const nextStatus = options?.status ?? filter
    const nextProvider = options?.provider ?? providerFilter
    const nextModel = options?.model ?? modelFilter
    const nextRange = options?.range ?? timeRange
    const reqFilterKey = `${nextStatus}|${nextProvider}|${nextModel}|${nextRange}`
    let controller: AbortController
    let mySeq: number
    if (append) {
      controller = new AbortController()
      mySeq = listSeqRef.current
      setLoadingMore(true)
    } else {
      listAbortRef.current?.abort()
      listAbortRef.current = new AbortController()
      controller = listAbortRef.current
      mySeq = ++listSeqRef.current
      setBusy(true)
    }
    try {
      const bounds = resolveTimeBounds(nextRange)
      const page = await fetchRequests({
        offset,
        limit: REQ_PAGE_SIZE,
        status: nextStatus === 'all' ? undefined : nextStatus,
        provider: nextProvider || undefined,
        model: nextModel || undefined,
        start: bounds.start,
        end: bounds.end,
      }, controller.signal)
      if (controller.signal.aborted || mySeq !== listSeqRef.current || reqFilterKey !== filterKeyRef.current) return
      const extra = page as { currency?: 'usd' | 'cny'; exchangeRate?: number }
      if (extra.currency || extra.exchangeRate) {
        syncPricingDisplay({ currency: extra.currency, exchangeRate: extra.exchangeRate })
      }
      const rows = page.entries || []
      setMatchedTotal(page.matched ?? page.total ?? (append ? offset + rows.length : rows.length))
      if (append) {
        setEntries(prev => {
          const seen = new Set(prev.map(r => `${r.rowId ?? ''}:${r.id ?? ''}:${r.ts ?? ''}`))
          return [...prev, ...rows.filter(r => !seen.has(`${r.rowId ?? ''}:${r.id ?? ''}:${r.ts ?? ''}`))]
        })
      } else {
        setEntries(rows)
      }
    } catch {
      /* ignore aborted / stale */
    } finally {
      if (!controller.signal.aborted && mySeq === listSeqRef.current) {
        if (append) setLoadingMore(false)
        else setBusy(false)
      }
    }
  }

  useEffect(() => {
    void load({ append: false, offset: 0, status: filter, provider: providerFilter, model: modelFilter, range: timeRange })
    return () => {
      listSeqRef.current += 1
      listAbortRef.current?.abort()
      listAbortRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, providerFilter, modelFilter, timeRange])

  const hasMore = entries.length < matchedTotal
  const hasExtraFilter = Boolean(providerFilter || modelFilter || timeRange !== 'all')
  const hasAnyFilter = Boolean(filter !== 'all' || hasExtraFilter)

  const providerOptions: PickerOption[] = [
    { value: '', label: '全部提供商' },
    ...(filterOptions.providers || [])
      .filter(item => item.id)
      .map(item => ({
        value: item.id!,
        label: item.label || providerDisplayName(item.id),
      })),
  ]

  const modelOptions: PickerOption[] = [
    { value: '', label: '全部模型' },
    ...(filterOptions.models || []).map(m => ({ value: m, label: m })),
  ]

  const timeOptions: PickerOption[] = REQ_TIME_OPTIONS.map(item => ({
    value: item.id,
    label: item.label,
  }))

  const selectedProviderLabel = providerFilter
    ? providerOptions.find(o => o.value === providerFilter)?.label || providerDisplayName(providerFilter)
    : '提供商'
  const selectedModelLabel = modelFilter || '模型'
  const selectedTimeLabel = REQ_TIME_OPTIONS.find(o => o.id === timeRange)?.label || '时间'

  const handleOpenDetail = async (row: RequestRow) => {
    detailAbortRef.current?.abort()
    const controller = new AbortController()
    detailAbortRef.current = controller
    const mySeq = ++detailSeqRef.current
    setSelected(row)
    try {
      const full = await fetchRequestDetail({ rowId: row.rowId, id: row.id, ts: row.ts }, controller.signal)
      if (!controller.signal.aborted && mySeq === detailSeqRef.current) setSelected(full)
    } catch {
      /* keep summary */
    }
  }

  const handleClear = async (clearAll: boolean) => {
    if (clearing) return
    setClearing(true)
    try {
      const bounds = resolveTimeBounds(timeRange)
      const isAll = clearAll || !hasAnyFilter
      const res = await clearRequests(
        isAll
          ? {
              all: true,
              clearRaw: true,
              clearRequests: true,
              clearReports: !hasAnyFilter ? clearReports : false,
            }
          : {
              all: false,
              status: filter === 'all' ? undefined : filter,
              provider: providerFilter || undefined,
              model: modelFilter || undefined,
              start: bounds.start,
              end: bounds.end,
              clearRaw: true,
              clearRequests: true,
              clearReports: false,
            },
      )
      setClearOpen(false)
      setClearReports(false)
      closeDetail()
      const deleted = typeof res?.deleted === 'number' ? res.deleted : null
      store.toast(
        deleted !== null ? t('已清理 {n} 条请求记录', { n: deleted }) : t('已清空请求日志'),
        'success',
      )
      listSeqRef.current += 1
      await Promise.all([loadFilters(), load({ append: false, offset: 0 })])
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('清理失败'), 'danger')
    } finally {
      setClearing(false)
    }
  }

  return (
    <>
      <BottomSheet
        open
        title={selected ? '请求详情' : '请求日志'}
        onClose={selected ? closeDetail : onClose}
        fixedHeader={
          selected ? undefined : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <ConnectedButtonGroup options={REQ_FILTERS} value={filter} onChange={setFilter} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type='button'
                  className={`fc-btn is-sm is-pill ${providerFilter ? 'is-tonal' : ''}`}
                  style={{ maxWidth: '46%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  onClick={() => setPickerOpen('provider')}
                >
                  {selectedProviderLabel}
                </button>
                <button
                  type='button'
                  className={`fc-btn is-sm is-pill ${modelFilter ? 'is-tonal' : ''}`}
                  style={{ maxWidth: '46%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  onClick={() => setPickerOpen('model')}
                >
                  {selectedModelLabel}
                </button>
                <button
                  type='button'
                  className={`fc-btn is-sm is-pill ${timeRange !== 'all' ? 'is-tonal' : ''}`}
                  onClick={() => setPickerOpen('time')}
                >
                  {selectedTimeLabel}
                </button>
                {hasExtraFilter ? (
                  <button
                    type='button'
                    className='fc-btn is-sm is-pill'
                    onClick={() => {
                      setProviderFilter('')
                      setModelFilter('')
                      setTimeRange('all')
                    }}
                  >
                    重置
                  </button>
                ) : null}
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0 2px',
                  fontSize: 12,
                  color: 'var(--fc-text-secondary)',
                }}
              >
                <span>
                  {matchedTotal > entries.length
                    ? `已加载 ${entries.length} / 共 ${matchedTotal} 条`
                    : `共 ${matchedTotal} 条记录`}
                </span>
                {busy ? <span>加载中…</span> : null}
              </div>
            </div>
          )
        }
        actions={
          selected ? (
            <button
              type='button'
              className='fc-btn is-tonal is-sm is-pill'
              onClick={e => {
                e.stopPropagation()
                closeDetail()
              }}
            >
              返回列表
            </button>
          ) : (
            <>
              <button
                type='button'
                className='fc-btn is-sm is-pill'
                disabled={busy}
                onClick={() => {
                  void loadFilters()
                  void load({ append: false, offset: 0 })
                }}
              >
                刷新
              </button>
              {entries.length > 0 ? (
                <button
                  type='button'
                  className='fc-btn is-danger is-sm is-pill'
                  onClick={() => {
                    setClearReports(false)
                    setClearOpen(true)
                  }}
                >
                  {t('清空')}
                </button>
              ) : null}
            </>
          )
        }
      >
        {selected ? (
          <Fragment>
          <CommonCard>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 14, fontWeight: 700 }}>请求详情</span>
              <button
                type='button'
                className='fc-btn is-sm is-pill'
                onClick={e => {
                  e.stopPropagation()
                  closeDetail()
                }}
              >
                返回列表
              </button>
            </div>
            <div className='fc-inner-block' style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className='fc-mono' style={{ fontSize: 13.5, fontWeight: 700 }}>
                {selected.model || selected.clientModel || '未知模型'}
              </div>
              {(() => {
                const proto = describeRequestProtocol(selected.clientProtocol, selected.upstreamProtocol, undefined, {
                  provider: selected.provider,
                  isStream: selected.isStream,
                })
                const streamLabel = streamModeLabel(selected)
                return proto.inlineText || streamLabel ? (
                  <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                    {proto.inlineText ? (
                      <>协议：<span className='fc-mono'>{proto.inlineText}</span></>
                    ) : null}
                    {proto.inlineText && streamLabel ? ' · ' : null}
                    {streamLabel || null}
                  </div>
                ) : null
              })()}
              <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                状态码：{selected.status ?? '进行中'} · 耗时：{formatDuration(selected.durationMs)}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                账号：{selected.accountName || selected.accountId || '—'} (
                {providerDisplayName(selected.provider, selected.providerLabel)})
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                Token：输入 {selected.promptTokens ?? 0} / 输出 {selected.completionTokens ?? 0} / 总计{' '}
                {selected.totalTokens ?? 0}
              </div>
              {(selected.cacheReadTokens || selected.cacheCreationTokens) ? (
                <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                  缓存：读取 {selected.cacheReadTokens ?? 0} / 写入 {selected.cacheCreationTokens ?? 0}
                </div>
              ) : null}
              <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                预估费用：
                {selected.costUsd !== null && selected.costUsd !== undefined
                  ? formatCost(selected.costUsd, pricing.currency, pricing.exchangeRate)
                  : '未定价'}
                {selected.priceSource ? `（${t(pricingSourceLabel(selected.priceSource))}）` : ''}
              </div>
              <div style={{ fontSize: 12, color: 'var(--fc-text-tertiary)' }}>
                时间：{formatDateTime(selected.ts)}
              </div>
            </div>
            {selected.error ? (
              <div
                className='fc-inner-block'
                style={{
                  color: 'var(--fc-danger)',
                  fontSize: 12.5,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {selected.error}
              </div>
            ) : null}
          </CommonCard>
          {selected?.id ? <RequestTrafficCard key={String(selected.id)} requestId={String(selected.id)} /> : null}
          </Fragment>
        ) : entries.length === 0 ? (
          <EmptyBlock
            icon='activity'
            title={busy ? '加载中…' : '暂无请求记录'}
            description={hasExtraFilter || filter !== 'all' ? '当前筛选条件下没有匹配的请求' : undefined}
          />
        ) : (
          <>
            {entries.map((row, idx) => {
              const ok = row.status && row.status >= 200 && row.status < 300
              const running = !row.status
              const proto = describeRequestProtocol(row.clientProtocol, row.upstreamProtocol, undefined, {
                provider: row.provider,
                isStream: row.isStream,
              })
              const streamLabel = streamModeLabel(row)
              return (
                <RecordCard
                  key={row.rowId || row.id || idx}
                  onClick={() => void handleOpenDetail(row)}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <span
                      className='fc-mono'
                      style={{
                        fontSize: 13.5,
                        fontWeight: 700,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {row.model || row.clientModel || '未知模型'}
                    </span>
                    <TonalChip tone={running ? 'primary' : ok ? 'success' : 'danger'}>
                      {running ? '进行中' : `HTTP ${row.status}`}
                    </TonalChip>
                  </div>
                  {proto.mainLabel || streamLabel ? (
                    <div
                      className='fc-mono'
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 1,
                        fontSize: 11.5,
                        color: 'var(--fc-text-secondary)',
                      }}
                    >
                      <span>
                        {proto.mainLabel || ''}
                        {proto.mainLabel && streamLabel ? ' · ' : ''}
                        {streamLabel || ''}
                      </span>
                      {proto.subLabel ? (
                        <span style={{ color: 'var(--fc-text-tertiary)' }}>↳ {proto.subLabel}</span>
                      ) : null}
                    </div>
                  ) : null}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 12,
                      color: 'var(--fc-text-secondary)',
                    }}
                  >
                    <span>
                      {providerDisplayName(row.provider, row.providerLabel)}
                      {row.accountName ? ` · ${row.accountName}` : ''}
                    </span>
                    <span className='fc-mono'>
                      {row.costUsd !== null && row.costUsd !== undefined
                        ? `${formatCost(row.costUsd, pricing.currency, pricing.exchangeRate)} · `
                        : ''}
                      {formatDuration(row.durationMs)} · {formatCompact(row.totalTokens)} T
                    </span>
                  </div>
                  {row.error ? (
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--fc-danger)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {row.error}
                    </div>
                  ) : null}
                </RecordCard>
              )
            })}
            {hasMore ? (
              <button
                type='button'
                className='fc-btn is-tonal is-full'
                disabled={loadingMore}
                onClick={() => void load({ append: true, offset: entries.length })}
              >
                {loadingMore ? '加载中…' : `加载更多（剩余 ${matchedTotal - entries.length} 条）`}
              </button>
            ) : null}
          </>
        )}
      </BottomSheet>

      <PickerSheet
        open={pickerOpen === 'provider'}
        title='按提供商筛选'
        options={providerOptions}
        value={providerFilter}
        searchable={providerOptions.length > 8}
        onSelect={v => {
          setProviderFilter(v)
          setPickerOpen(null)
        }}
        onClose={() => setPickerOpen(null)}
      />
      <PickerSheet
        open={pickerOpen === 'model'}
        title='按模型筛选'
        options={modelOptions}
        value={modelFilter}
        searchable={modelOptions.length > 8}
        onSelect={v => {
          setModelFilter(v)
          setPickerOpen(null)
        }}
        onClose={() => setPickerOpen(null)}
      />
      <PickerSheet
        open={pickerOpen === 'time'}
        title='按时间范围筛选'
        options={timeOptions}
        value={timeRange}
        onSelect={v => {
          setTimeRange(v as ReqTimeRange)
          setPickerOpen(null)
        }}
        onClose={() => setPickerOpen(null)}
      />
      <BottomSheet
        open={clearOpen}
        title={t('清理请求日志')}
        onClose={() => {
          if (!clearing) setClearOpen(false)
        }}
        footer={
          hasAnyFilter ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
              <div style={{ display: 'flex', gap: 10, width: '100%' }}>
                <button
                  type='button'
                  className='fc-btn is-tonal'
                  style={{ flex: 1 }}
                  disabled={clearing}
                  onClick={() => void handleClear(false)}
                >
                  {clearing ? t('清理中…') : t('仅清当前筛选')}
                </button>
                <button
                  type='button'
                  className='fc-btn is-danger'
                  style={{ flex: 1 }}
                  disabled={clearing}
                  onClick={() => void handleClear(true)}
                >
                  {clearing ? t('清理中…') : t('清空全部记录')}
                </button>
              </div>
              <button
                type='button'
                className='fc-btn'
                style={{ width: '100%' }}
                disabled={clearing}
                onClick={() => setClearOpen(false)}
              >
                {t('取消')}
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 10, width: '100%' }}>
              <button
                type='button'
                className='fc-btn'
                style={{ flex: 1 }}
                disabled={clearing}
                onClick={() => setClearOpen(false)}
              >
                {t('取消')}
              </button>
              <button
                type='button'
                className='fc-btn is-danger'
                style={{ flex: 1 }}
                disabled={clearing}
                onClick={() => void handleClear(true)}
              >
                {clearing ? t('清理中…') : t('清空全部')}
              </button>
            </div>
          )
        }
      >
        <div style={{ fontSize: 14, color: 'var(--fc-text-secondary)', lineHeight: 1.5 }}>
          {hasAnyFilter
            ? t('可仅删除当前筛选命中的记录，或清空全部记录（均保留用量统计与报表）。')
            : t('将清空全部请求记录与关联报文，默认保留用量统计与报表。')}
        </div>
        {!hasAnyFilter ? (
          <ListGroup>
            <ListItem
              title={t('同时重置用量统计与报表')}
              trailing={
                <CommonSwitch
                  checked={clearReports}
                  disabled={clearing}
                  onChange={setClearReports}
                />
              }
            />
          </ListGroup>
        ) : null}
      </BottomSheet>
    </>
  )
}

/* ─── 3. 运行日志抽屉 ────────────────────────────────────── */

type LogLevelFilter = 'all' | 'info' | 'warn' | 'error'

const LOG_LEVELS: ReadonlyArray<{ id: LogLevelFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'info', label: 'INFO' },
  { id: 'warn', label: 'WARN' },
  { id: 'error', label: 'ERROR' },
]

const DEBUG_MODE_CHOICES: Array<{ id: DebugModeLevel; label: string }> = [
  { id: 'off', label: '关闭' },
  { id: 'errors_only', label: '仅错误' },
  { id: 'all', label: '全部' },
]

export function LogsSheet({ onClose }: { onClose: () => void }) {
  const [level, setLevel] = useState<LogLevelFilter>('all')
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [debugMode, setDebugMode] = useState<DebugModeLevel>('off')
  const [clearOpen, setClearOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  const hasFilter = level !== 'all'

  const load = async (lvl = level) => {
    try {
      const page = await fetchLogs({ level: lvl, limit: 60 })
      setLogs(page.entries || [])
    } catch {
      /* ignore */
    }
  }

  const handleClear = async (clearAll: boolean) => {
    if (clearing) return
    setClearing(true)
    try {
      const isAll = clearAll || !hasFilter
      const res = await clearLogs(isAll ? { all: true } : { level })
      setClearOpen(false)
      const removed = typeof res?.removed === 'number' ? res.removed : null
      store.toast(
        removed !== null ? t('已清理 {n} 条运行日志', { n: removed }) : t('已清空运行日志'),
        'success',
      )
      await load(level)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('清理失败'), 'danger')
    } finally {
      setClearing(false)
    }
  }

  useEffect(() => {
    void load(level)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level])

  useEffect(() => {
    fetchDebugMode()
      .then(res => {
        if (res.mode === 'off' || res.mode === 'errors_only' || res.mode === 'all') {
          setDebugMode(res.mode)
        } else {
          setDebugMode(res.debugMode ? 'all' : 'off')
        }
      })
      .catch(() => {})
  }, [])

  return (
    <>
    <BottomSheet
      open
      title='运行日志'
      onClose={onClose}
      fixedHeader={
        <>
          <ListGroup>
            <ListItem
              icon='terminal'
              title='调试模式'
              subtitle={
                debugMode === 'errors_only'
                  ? '仅记录真实错误尝试的原始报文，正常请求不落盘'
                  : debugMode === 'all'
                    ? '记录全部请求的上下游原始报文与详细日志'
                    : '关闭，不保存原始报文'
              }
            />
          </ListGroup>
          <ConnectedButtonGroup
            options={DEBUG_MODE_CHOICES}
            value={debugMode}
            onChange={async next => {
              const prev = debugMode
              setDebugMode(next)
              try {
                await saveDebugMode(next)
                store.toast(
                  next === 'all'
                    ? '调试模式已设为「全部」'
                    : next === 'errors_only'
                      ? '调试模式已设为「仅错误」'
                      : '调试模式已关闭',
                  'success',
                )
              } catch (err) {
                setDebugMode(prev)
                store.toast(err instanceof Error ? err.message : '保存失败', 'danger')
              }
            }}
          />
          <ConnectedButtonGroup options={LOG_LEVELS} value={level} onChange={next => setLevel(next)} />
          <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', marginTop: 8, lineHeight: 1.5 }}>
            这里是文本事件摘要；开启调试模式后的完整请求头、响应头与报文体，请到「数据 → 请求日志 → 点开一条记录 → 原始报文」查看。
          </div>
        </>
      }
      actions={
        <>
          <button
            type='button'
            className='fc-btn is-sm is-pill'
            onClick={() => void load()}
          >
            刷新
          </button>
          {logs.length > 0 || level !== 'all' ? (
            <button
              type='button'
              className='fc-btn is-danger is-sm is-pill'
              onClick={() => setClearOpen(true)}
            >
              {level === 'all' ? t('清空全部') : t('清空筛选')}
            </button>
          ) : null}
        </>
      }
    >
      {logs.length === 0 ? (
        <EmptyBlock icon='terminal' title='暂无运行日志' />
      ) : (
        logs.map((entry, idx) => {
          const lvl = (entry.level || 'info').toLowerCase()
          const tone =
            lvl === 'error' ? 'danger' : lvl === 'warn' || lvl === 'warning' ? 'warning' : 'neutral'
          const source = logSource(entry, t)
          const summary = logSummary(entry, t)
          const context = logContext(entry, t)
          return (
            <RecordCard key={`${entry.id ?? entry.ts}-${idx}`}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <TonalChip tone={tone}>{(entry.level || 'INFO').toUpperCase()}</TonalChip>
                  {source && source !== '—' ? (
                    <span
                      style={{
                        fontSize: 11.5,
                        color: 'var(--fc-text-secondary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {source}
                    </span>
                  ) : null}
                </div>
                <span className='fc-mono' style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', flexShrink: 0 }}>
                  {formatDateTime(entry.ts)}
                </span>
              </div>
              <div
                style={{
                  fontSize: 13,
                  color: 'var(--fc-text)',
                  wordBreak: 'break-word',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {summary}
              </div>
              {context ? (
                <div
                  style={{
                    fontSize: 11.5,
                    lineHeight: 1.45,
                    color: 'var(--fc-text-tertiary)',
                    wordBreak: 'break-word',
                  }}
                >
                  {context}
                </div>
              ) : null}
            </RecordCard>
          )
        })
      )}
    </BottomSheet>
    <BottomSheet
      open={clearOpen}
      title={t('清空运行日志')}
      onClose={() => {
        if (!clearing) setClearOpen(false)
      }}
      footer={
        hasFilter ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
            <div style={{ display: 'flex', gap: 10, width: '100%' }}>
              <button
                type='button'
                className='fc-btn is-tonal'
                style={{ flex: 1 }}
                disabled={clearing}
                onClick={() => void handleClear(false)}
              >
                {clearing ? t('清理中…') : t('仅清当前筛选')}
              </button>
              <button
                type='button'
                className='fc-btn is-danger'
                style={{ flex: 1 }}
                disabled={clearing}
                onClick={() => void handleClear(true)}
              >
                {clearing ? t('清理中…') : t('清空全部')}
              </button>
            </div>
            <button
              type='button'
              className='fc-btn'
              style={{ width: '100%' }}
              disabled={clearing}
              onClick={() => setClearOpen(false)}
            >
              {t('取消')}
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 10, width: '100%' }}>
            <button
              type='button'
              className='fc-btn'
              style={{ flex: 1 }}
              disabled={clearing}
              onClick={() => setClearOpen(false)}
            >
              {t('取消')}
            </button>
            <button
              type='button'
              className='fc-btn is-danger'
              style={{ flex: 1 }}
              disabled={clearing}
              onClick={() => void handleClear(true)}
            >
              {clearing ? t('清理中…') : t('清空全部')}
            </button>
          </div>
        )
      }
    >
      <div style={{ fontSize: 14, color: 'var(--fc-text-secondary)', lineHeight: 1.5 }}>
        {hasFilter
          ? t('可仅删除当前筛选命中的日志，或清空全部日志。清空后无法恢复。')
          : t('将清空全部运行日志，清空后无法恢复。')}
      </div>
    </BottomSheet>
    </>
  )
}

/* ─── 4. 转发与超时参数抽屉 ──────────────────────────────── */

export function ForwardingConfigSheet({ onClose }: { onClose: () => void }) {
  const [bundle, setBundle] = useState<ForwardingBundle | null>(null)
  const [retryCount, setRetryCount] = useState('')
  const [crossRetryCount, setCrossRetryCount] = useState('')
  const [connectTimeout, setConnectTimeout] = useState('')
  const [streamIdleTimeout, setStreamIdleTimeout] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadNonce, setLoadNonce] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoadFailed(false)
    fetchForwardingBundle()
      .then(b => {
        if (cancelled) return
        setBundle(b)
        setRetryCount(b.retry.retryCount !== undefined ? String(b.retry.retryCount) : '')
        setCrossRetryCount(b.retry.retryCrossProviderCount !== undefined ? String(b.retry.retryCrossProviderCount) : '')
        setConnectTimeout(b.timeouts.connectTimeoutSeconds !== undefined ? String(b.timeouts.connectTimeoutSeconds) : '')
        setStreamIdleTimeout(b.timeouts.streamIdleTimeoutSeconds !== undefined ? String(b.timeouts.streamIdleTimeoutSeconds) : '')
        setLoadFailed(!b.retryLoaded || !b.timeoutsLoaded)
      })
      .catch(() => { if (!cancelled) setLoadFailed(true) })
    return () => { cancelled = true }
  }, [loadNonce])

  const handleSaveNumbers = async () => {
    if (busy || loadFailed || !bundle?.retryLoaded || !bundle?.timeoutsLoaded) return
    const parseIntRange = (raw: string, min: number, max: number, label: string): number | null => {
      const t = raw.trim()
      if (!/^\d+$/.test(t)) {
        store.toast(`${label}需填写 ${min}–${max} 的整数`, 'danger')
        return null
      }
      const n = Number(t)
      if (!Number.isInteger(n) || n < min || n > max) {
        store.toast(`${label}需在 ${min}–${max} 之间`, 'danger')
        return null
      }
      return n
    }
    const rc = parseIntRange(retryCount, 0, 100, '同提供商重试次数')
    if (rc === null) return
    const crc = parseIntRange(crossRetryCount, 0, 100, '跨提供商重试次数')
    if (crc === null) return
    const ct = parseIntRange(connectTimeout, 1, 3600, '连接超时')
    if (ct === null) return
    const sit = parseIntRange(streamIdleTimeout, 5, 86400, '流式空闲超时')
    if (sit === null) return
    setBusy(true)
    try {
      await Promise.all([
        saveRetrySettings({ retryCount: rc, retryCrossProviderCount: crc }),
        saveTimeoutSettings({ connectTimeoutSeconds: ct, streamIdleTimeoutSeconds: sit }),
      ])
      store.toast('已保存重试与超时设置', 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '保存失败', 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet
      open
      title='转发与超时参数'
      onClose={onClose}
      footer={
        <button
          type='button'
          className='fc-btn is-primary'
          style={{ width: '100%' }}
          disabled={busy || loadFailed || !bundle?.retryLoaded || !bundle?.timeoutsLoaded}
          onClick={handleSaveNumbers}
        >
          {busy ? '保存中…' : '保存重试与超时数值'}
        </button>
      }
    >
      <SectionHeader title='重试与超时（秒）' />
      {loadFailed || !bundle?.retryLoaded || !bundle?.timeoutsLoaded ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, fontSize: 12, color: 'var(--fc-danger)' }}>
          <span>配置读取不完整，为避免覆盖原值已禁用保存</span>
          <button type='button' className='fc-btn is-sm is-tonal' onClick={() => setLoadNonce(n => n + 1)}>重试</button>
        </div>
      ) : null}
      <CommonCard>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>同提供商重试次数</span>
            <input
              type='number'
              className='fc-input'
              value={retryCount}
              onChange={e => setRetryCount(e.target.value)}
            />
          </div>
          <div>
            <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>跨提供商重试次数</span>
            <input
              type='number'
              className='fc-input'
              value={crossRetryCount}
              onChange={e => setCrossRetryCount(e.target.value)}
            />
          </div>
          <div>
            <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>连接超时 (秒)</span>
            <input
              type='number'
              className='fc-input'
              value={connectTimeout}
              onChange={e => setConnectTimeout(e.target.value)}
            />
          </div>
          <div>
            <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>流式空闲超时 (秒)</span>
            <input
              type='number'
              className='fc-input'
              value={streamIdleTimeout}
              onChange={e => setStreamIdleTimeout(e.target.value)}
            />
          </div>
        </div>
      </CommonCard>

      <SectionHeader title='协议兼容开关' />
      <ListGroup>
        <ListItem
          icon='bolt'
          title='截断自动续写'
          subtitle='上游输出因长度中断时自动发起续写拼接'
          trailing={
            <CommonSwitch
              checked={Boolean(bundle?.autoContinue?.autoContinue)}
              onChange={async next => {
                const prevVal = Boolean(bundle?.autoContinue?.autoContinue)
                setBundle(cur =>
                  cur ? { ...cur, autoContinue: { ...cur.autoContinue, autoContinue: next } } : cur,
                )
                try {
                  await saveAutoContinue({ autoContinue: next })
                  store.toast('已更新自动续写', 'success')
                } catch (err) {
                  setBundle(cur => cur ? { ...cur, autoContinue: { ...cur.autoContinue, autoContinue: prevVal } } : cur)
                  store.toast(err instanceof Error ? err.message : '保存失败', 'danger')
                }
              }}
            />
          }
        />
        <ListItem
          icon='sliders'
          title='Developer 角色自动降级'
          subtitle='将 developer 角色转为 system 兼容更多上游'
          trailing={
            <CommonSwitch
              checked={Boolean(bundle?.developerRoleCompat)}
              onChange={async next => {
                const prevVal = Boolean(bundle?.developerRoleCompat)
                setBundle(cur => (cur ? { ...cur, developerRoleCompat: next } : cur))
                try {
                  await saveCompatSwitch('developer-role-compat', next)
                  store.toast('已更新角色兼容', 'success')
                } catch (err) {
                  setBundle(cur => (cur ? { ...cur, developerRoleCompat: prevVal } : cur))
                  store.toast(err instanceof Error ? err.message : '保存失败', 'danger')
                }
              }}
            />
          }
        />
      </ListGroup>
    </BottomSheet>
  )
}

/* ─── 5. 修改管理员密码抽屉 ──────────────────────────────── */

export function PasswordSheet({ onClose }: { onClose: () => void }) {
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const handleSubmit = async () => {
    if (!oldPassword || !newPassword) return
    if (newPassword.length < 8) {
      store.toast('新密码长度至少 8 位', 'danger')
      return
    }
    if (newPassword !== confirmPassword) {
      store.toast('两次输入的新密码不一致', 'danger')
      return
    }
    setBusy(true)
    try {
      await changePanelPassword(oldPassword, newPassword)
      store.toast('管理员密码已更新', 'success')
      onClose()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '修改密码失败', 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet
      open
      title='修改管理员密码'
      onClose={onClose}
      footer={
        <button
          type='button'
          className='fc-btn is-primary'
          style={{ width: '100%' }}
          disabled={!oldPassword || !newPassword || !confirmPassword || busy}
          onClick={handleSubmit}
        >
          {busy ? '提交中…' : '确认修改密码'}
        </button>
      }
    >
      <CommonCard>
        <input
          type='password'
          className='fc-input'
          value={oldPassword}
          onChange={e => setOldPassword(e.target.value)}
          placeholder='当前管理员密码'
        />
        <input
          type='password'
          className='fc-input'
          value={newPassword}
          onChange={e => setNewPassword(e.target.value)}
          placeholder='新密码（至少 8 位）'
        />
        <input
          type='password'
          className='fc-input'
          value={confirmPassword}
          onChange={e => setConfirmPassword(e.target.value)}
          placeholder='再次确认新密码'
        />
      </CommonCard>
    </BottomSheet>
  )
}
