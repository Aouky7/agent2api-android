import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ALL_PROVIDERS_KEY,
  DEFAULT_ACTIVE_LINES,
  buildAvailabilitySeries,
  buildStraightSegments,
  fetchAvailabilityRows,
  formatPercent,
  summarizeProvidersInRows,
  type AvailabilityRow,
} from '../../core/availability'
import { fetchRequestFilters } from '../../core/api-extras'
import type { StatsOrigin } from '../../core/api'
import { formatNumber, providerDisplayName, syncProviderLabels } from '../../core/format'
import { t } from '../../core/i18n'
import { serverIdentity } from '../../core/servers'
import {
  DashboardCard,
  TonalChip,
} from '../../ui/components'
import { useElementWidth, ChartToggle } from '../../ui/StatsCharts'
import { InlinePicker } from '../models/shared'

const STORAGE_KEY = 'agent2api.mobile.availabilityProvider'
const AUTO_REFRESH_MS = 60_000

function readSavedProvider(): string {
  try {
    return (localStorage.getItem(STORAGE_KEY) || '').trim()
  } catch {
    return ''
  }
}

function saveProvider(value: string) {
  try {
    localStorage.setItem(STORAGE_KEY, value)
  } catch {
    // ignore storage errors
  }
}

export function AvailabilityCard({
  origin = 'all',
  refreshToken = 0,
}: {
  origin?: StatsOrigin
  refreshToken?: number
}) {
  const [wrapRef, width] = useElementWidth<HTMLDivElement>(340)
  const [baseRows, setBaseRows] = useState<AvailabilityRow[]>([])
  const [truncated, setTruncated] = useState(false)
  const [available, setAvailable] = useState(true)
  const [filterProviders, setFilterProviders] = useState<Array<{ id: string; label?: string }>>([])
  const [selectedProvider, setSelectedProvider] = useState<string>(() => readSavedProvider() || ALL_PROVIDERS_KEY)
  const [now, setNow] = useState(() => Date.now())
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [providerLoading, setProviderLoading] = useState(false)
  const [providerRowsCache, setProviderRowsCache] = useState<Record<string, AvailabilityRow[]>>({})
  const [hidden, setHidden] = useState<Record<string, boolean>>({})
  const [zoom, setZoom] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)

  const initializedForServer = useRef<string>('')
  const requestSeq = useRef(0)
  const lastFilterLabelsRef = useRef<Map<string, string>>(new Map())

  const load = useCallback(
    async (silent = false, signal?: AbortSignal) => {
      const id = serverIdentity()
      const seq = ++requestSeq.current
      if (!silent) setLoading(true)
      else setRefreshing(true)
      setError('')
      try {
        const currentNow = Date.now()
        // 以本地当前整点为右端点，保证完整拉到最后一个整点桶内所有已完成请求
        const currentHourEnd = Math.floor(currentNow / 3_600_000) * 3_600_000 + 3_600_000
        const windowStart = currentHourEnd - 24 * 3_600_000
        const [rowsRes, filters] = await Promise.all([
          fetchAvailabilityRows(windowStart, currentHourEnd, { origin, maxPages: 12, signal }),
          fetchRequestFilters(signal).catch(() => ({ providers: [] as Array<{ id?: string; label?: string }> })),
        ])
        if (signal?.aborted || serverIdentity() !== id || seq !== requestSeq.current) return

        const labels = new Map<string, string>()
        for (const p of filters.providers || []) {
          if (p.id) labels.set(p.id, p.label || '')
        }
        lastFilterLabelsRef.current = labels
        syncProviderLabels((filters.providers || []).filter(p => p.id) as Array<{ id: string; label?: string }>)

        setBaseRows(rowsRes.rows)
        setTruncated(rowsRes.truncated)
        setAvailable(rowsRes.available)
        setFilterProviders(
          (filters.providers || [])
            .map(p => ({ id: (p.id || '').trim(), label: p.label || '' }))
            .filter(p => p.id),
        )
        setNow(currentNow)
        setProviderRowsCache({})

        // 首次加载（或切换服务器）时决定默认供应商：本地保存值 > 24h 请求量最高的一家 > 下拉第一家
        const serverKey = `${id}|${origin}`
        if (initializedForServer.current !== serverKey) {
          initializedForServer.current = serverKey
          const saved = readSavedProvider()
          const byCount = summarizeProvidersInRows(rowsRes.rows)
          const initialChoice = saved || byCount[0]?.id || filterFallbackFirst(filters.providers) || ALL_PROVIDERS_KEY
          setSelectedProvider(initialChoice)
        }
      } catch (err) {
        if (signal?.aborted || serverIdentity() !== id || seq !== requestSeq.current) return
        setError(err instanceof Error ? err.message : t('读取可用率数据失败'))
      } finally {
        if (!signal?.aborted && serverIdentity() === id && seq === requestSeq.current) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    },
    [origin],
  )

  useEffect(() => {
    const ac = new AbortController()
    void load(false, ac.signal)
    return () => ac.abort()
  }, [load, refreshToken])

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return
      void load(true)
    }, AUTO_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  // 超出首屏全量抓取上限时，切到具体供应商后单独精准拉该供应商 24h 明细（结果缓存避免重复请求）
  useEffect(() => {
    if (!truncated || selectedProvider === ALL_PROVIDERS_KEY) return
    if (providerRowsCache[selectedProvider]) return
    let alive = true
    const ac = new AbortController()
    setProviderLoading(true)
    const currentHourEnd = Math.floor(now / 3_600_000) * 3_600_000 + 3_600_000
    const windowStart = currentHourEnd - 24 * 3_600_000
    fetchAvailabilityRows(windowStart, currentHourEnd, {
      provider: selectedProvider,
      origin,
      maxPages: 30,
      signal: ac.signal,
    })
      .then(res => {
        if (alive) setProviderRowsCache(prev => ({ ...prev, [selectedProvider]: res.rows }))
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setProviderLoading(false)
      })
    return () => {
      alive = false
      ac.abort()
    }
  }, [truncated, selectedProvider, providerRowsCache, now, origin])

  const handleProviderChange = (next: string) => {
    setSelectedProvider(next)
    saveProvider(next)
    setHidden({})
    setSelectedIndex(null)
  }

  const view = useMemo(() => {
    const sourceRows =
      selectedProvider !== ALL_PROVIDERS_KEY && truncated
        ? providerRowsCache[selectedProvider] || baseRows
        : baseRows
    return buildAvailabilitySeries(sourceRows, selectedProvider, now)
  }, [baseRows, providerRowsCache, selectedProvider, truncated, now])

  const providerOptions = useMemo(() => {
    const byCount = new Map(summarizeProvidersInRows(baseRows).map(item => [item.id, item.count]))
    const ids = new Set<string>()
    for (const p of filterProviders) ids.add(p.id)
    for (const item of summarizeProvidersInRows(baseRows)) ids.add(item.id)
    // 保留当前已选中的值（即便历史筛选列表里暂时没有）
    if (selectedProvider && selectedProvider !== ALL_PROVIDERS_KEY) ids.add(selectedProvider)

    const labelOf = (id: string) => {
      const fromFilter = filterProviders.find(p => p.id === id)?.label
      return providerDisplayName(id, fromFilter || undefined)
    }
    const sorted = [...ids].sort((a, b) => {
      const ca = byCount.get(a) || 0
      const cb = byCount.get(b) || 0
      return cb - ca || labelOf(a).localeCompare(labelOf(b))
    })
    const list = [
      { value: ALL_PROVIDERS_KEY, label: t('全部供应商'), subtitle: t('跨供应商按模型汇总成功率') },
      ...sorted.map(id => ({
        value: id,
        label: labelOf(id),
        subtitle: byCount.has(id) ? t('近 24 小时 {n} 次完成请求', { n: formatNumber(byCount.get(id)!) }) : t('近 24 小时暂无完成请求'),
      })),
    ]
    return list
  }, [baseRows, filterProviders, selectedProvider])

  // 激活判定：默认前 DEFAULT_ACTIVE_LINES 个开启；hidden[model] 显式覆盖
  const enabledModels = useMemo(() => {
    return view.models.filter((m, idx) => {
      if (Object.prototype.hasOwnProperty.call(hidden, m.model)) return hidden[m.model]
      return idx < DEFAULT_ACTIVE_LINES
    })
  }, [view.models, hidden])

  const toggleModel = (model: string) => {
    setHidden(prev => {
      const next = { ...prev }
      const idx = view.models.findIndex(m => m.model === model)
      const currentlyActive = Object.prototype.hasOwnProperty.call(prev, model) ? prev[model] : idx < DEFAULT_ACTIVE_LINES
      next[model] = !currentlyActive
      return next
    })
  }

  // 计算所选时间桶读数与默认选中点（最近一个有数据的桶）
  const resolvedIndex = useMemo(() => {
    if (selectedIndex !== null && selectedIndex >= 0 && selectedIndex < 24) return selectedIndex
    for (let i = view.buckets.length - 1; i >= 0; i -= 1) {
      const anyData = enabledModels.some(m => m.points[i] !== null)
      if (anyData) return i
    }
    return view.buckets.length - 1
  }, [selectedIndex, view.buckets.length, enabledModels])

  // Y 轴：默认固定 0–100%；开启局部放大时对齐到 5% 整数刻度，保证刻度数字为整数百分比
  const yBounds = useMemo(() => {
    if (!zoom) return { min: 0, max: 1, step: 0.25 }
    let minV = 1
    let found = false
    for (const m of enabledModels) {
      for (const p of m.points) {
        if (p !== null) {
          found = true
          if (p < minV) minV = p
        }
      }
    }
    if (!found) return { min: 0, max: 1, step: 0.25 }
    const rawMin = Math.max(0, minV - 0.015)
    for (const step of [0.05, 0.1, 0.2, 0.25]) {
      if ((1 - rawMin) / step <= 5.05) {
        const min = Math.max(0, Math.floor(rawMin / step + 1e-6) * step)
        return { min: Number(min.toFixed(4)), max: 1, step }
      }
    }
    return { min: 0, max: 1, step: 0.25 }
  }, [zoom, enabledModels])

  const W = Math.max(260, width)
  const H = 214
  const top = 12
  const bottom = 26
  const left = 38
  const right = 12
  const plotW = Math.max(30, W - left - right)
  const plotH = Math.max(40, H - top - bottom)
  const x = (index: number) => left + (index / 23) * plotW
  const y = (value: number) => top + plotH - ((Math.min(yBounds.max, Math.max(yBounds.min, value)) - yBounds.min) / (yBounds.max - yBounds.min)) * plotH

  const yTicks = useMemo(() => {
    if (!zoom) return [0, 0.25, 0.5, 0.75, 1]
    const out: number[] = []
    for (let v = yBounds.min; v <= 1.0001; v += yBounds.step) {
      out.push(Number(Math.min(1, v).toFixed(4)))
    }
    if (out[out.length - 1] < 1) out.push(1)
    return [...new Set(out)]
  }, [zoom, yBounds.min, yBounds.step])

  const labelCount = W < 310 ? 4 : 5
  const labelIndexes = Array.from({ length: labelCount }, (_, k) =>
    Math.round((k * 23) / Math.max(1, labelCount - 1)),
  )

  const lowestModel = useMemo(() => {
    const withRate = view.models.filter(m => m.overallRate !== null)
    if (!withRate.length) return null
    return withRate.reduce((a, b) => ((b.overallRate as number) < (a.overallRate as number) ? b : a))
  }, [view.models])

  const selectedBucket = view.buckets[resolvedIndex]
  return (
    <DashboardCard
      icon='activity'
      title={t('24 小时模型可用率')}
      subtitle={t('直线趋势 · 每小时一格 · 不含测试与在途请求')}
      trailing={refreshing || loading ? <TonalChip>{t('更新中…')}</TonalChip> : undefined}
    >
      <div style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 8 }}>
          <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)', fontWeight: 600 }}>{t('供应商')}</span>
          <button
            type='button'
            className='fc-avail-zoom-btn'
            onClick={() => setZoom(z => !z)}
            title={t('切换纵轴量程')}
          >
            {zoom ? t('纵轴：局部放大') : t('纵轴：0–100%')}
          </button>
        </div>
        <InlinePicker
          value={selectedProvider}
          options={providerOptions}
          title={t('选择供应商')}
          placeholder={t('选择供应商')}
          searchable
          searchPlaceholder={t('搜索供应商…')}
          onSelect={handleProviderChange}
        />
      </div>

      {!available ? (
        <div className='fc-chart-empty' style={{ minHeight: 160 }}>
          {t('请求记录数据库不可用，无法统计可用率')}
        </div>
      ) : error && !baseRows.length ? (
        <div className='fc-chart-empty' style={{ minHeight: 160, flexDirection: 'column', gap: 10 }}>
          <span>{error}</span>
          <button type='button' className='fc-btn is-tonal is-sm' onClick={() => void load(false)}>
            {t('重试')}
          </button>
        </div>
      ) : loading && !baseRows.length ? (
        <div className='fc-chart-empty' style={{ minHeight: 160 }}>{t('正在读取近 24 小时请求记录…')}</div>
      ) : (
        <>
          <div className='fc-cache-trend-stats' style={{ marginBottom: 10 }}>
            <div className='fc-cache-trend-stat'>
              <span>{t('24 小时整体成功率')}</span>
              <strong>{formatPercent(view.overallRate, 2)}</strong>
            </div>
            <div className='fc-cache-trend-stat'>
              <span>{t('成功 / 完成请求')}</span>
              <strong>{`${formatNumber(view.totalOk)} / ${formatNumber(view.totalRequests)}`}</strong>
            </div>
            <div className='fc-cache-trend-stat'>
              <span>{t('有流量模型数')}</span>
              <strong>{t('{n} 个模型', { n: view.models.length })}</strong>
            </div>
            <div className='fc-cache-trend-stat' title={lowestModel?.model}>
              <span>{t('可用率最低模型')}</span>
              <strong>
                {lowestModel
                  ? `${lowestModel.model} · ${formatPercent(lowestModel.overallRate, 0)}`
                  : '—'}
              </strong>
            </div>
          </div>

          {view.models.length === 0 ? (
            <div className='fc-chart-empty' style={{ minHeight: 170 }}>
              {providerLoading ? t('正在读取该供应商记录…') : t('该供应商近 24 小时暂无已完成业务请求，可切换其他供应商查看')}
            </div>
          ) : enabledModels.length === 0 ? (
            <div className='fc-chart-empty' style={{ minHeight: 170 }}>{t('已隐藏全部模型折线，点击下方图例可重新显示')}</div>
          ) : (
            <div className='fc-chart-wrap' ref={wrapRef}>
              <svg
                className='fc-chart-svg'
                width={W}
                height={H}
                viewBox={`0 0 ${W} ${H}`}
                role='img'
                aria-label={t('近 24 小时各模型请求成功率折线图')}
              >
                {yTicks.map(tick => (
                  <g key={`y-${tick}`}>
                    <line x1={left} x2={left + plotW} y1={y(tick)} y2={y(tick)} stroke='var(--fc-divider)' strokeWidth={1} />
                    <text x={left - 6} y={y(tick) + 3.5} textAnchor='end' fontSize={10} fill='var(--fc-text-tertiary)'>
                      {`${Number((tick * 100).toFixed(1))}%`}
                    </text>
                  </g>
                ))}

                {/* 选中时段竖向参考虚线 */}
                <line
                  x1={x(resolvedIndex)}
                  x2={x(resolvedIndex)}
                  y1={top}
                  y2={top + plotH}
                  stroke='var(--fc-text-tertiary)'
                  strokeWidth={1}
                  strokeDasharray='3 3'
                  opacity={0.65}
                />

                {enabledModels.map(m => {
                  const { paths, isolatedDots } = buildStraightSegments(m.points, x, y)
                  return (
                    <g key={m.model}>
                      {paths.map((d, idx) => (
                        <path
                          key={`${m.model}-seg-${idx}`}
                          d={d}
                          fill='none'
                          stroke={m.color}
                          strokeWidth={2}
                          strokeLinejoin='round'
                          strokeLinecap='round'
                        />
                      ))}
                      {isolatedDots.map((pt, idx) => (
                        <circle key={`${m.model}-dot-${idx}`} cx={pt.x} cy={pt.y} r={2.8} fill={m.color} />
                      ))}
                      {m.points[resolvedIndex] !== null ? (
                        <circle
                          cx={x(resolvedIndex)}
                          cy={y(m.points[resolvedIndex] as number)}
                          r={3.4}
                          fill={m.color}
                          stroke='var(--fc-card)'
                          strokeWidth={2}
                        />
                      ) : null}
                    </g>
                  )
                })}

                {labelIndexes.map(index => (
                  <text
                    key={`x-${index}`}
                    x={x(index)}
                    y={H - 7}
                    textAnchor='middle'
                    fontSize={10}
                    fill='var(--fc-text-tertiary)'
                  >
                    {view.buckets[index]?.label}
                  </text>
                ))}

                <rect
                  x={left}
                  y={top}
                  width={plotW}
                  height={plotH}
                  fill='transparent'
                  style={{ cursor: 'pointer', touchAction: 'manipulation' }}
                  onClick={event => {
                    const box = event.currentTarget.getBoundingClientRect()
                    const ratio = Math.min(0.9999, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width)))
                    setSelectedIndex(Math.round(ratio * 23))
                  }}
                />
              </svg>
            </div>
          )}

          {view.models.length > 0 ? (
            <div className='fc-chart-toggles' style={{ marginTop: 6 }}>
              {view.models.map((m, idx) => {
                const isActive = Object.prototype.hasOwnProperty.call(hidden, m.model)
                  ? hidden[m.model]
                  : idx < DEFAULT_ACTIVE_LINES
                return (
                  <ChartToggle
                    key={m.model}
                    label={m.model}
                    color={m.color}
                    active={Boolean(isActive)}
                    onClick={() => toggleModel(m.model)}
                  />
                )
              })}
            </div>
          ) : null}

          {view.models.length > DEFAULT_ACTIVE_LINES ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, fontSize: 11, color: 'var(--fc-text-tertiary)' }}>
              <span>{t('模型较多时默认显示请求量前 {n} 条线，点图例可切换', { n: DEFAULT_ACTIVE_LINES })}</span>
            </div>
          ) : null}

          {selectedBucket && enabledModels.length > 0 ? (
            <div className='fc-avail-readout'>
              <div className='fc-avail-readout-head'>
                <strong>{selectedBucket.fullLabel}</strong>
                <span>{t('该时段成功率（点按图表其他位置切换）')}</span>
              </div>
              <div className='fc-avail-readout-list'>
                {enabledModels.map(m => {
                  const count = m.bucketCounts[resolvedIndex]
                  return (
                    <div key={`ro-${m.model}`} className='fc-avail-readout-row'>
                      <span className='fc-avail-dot' style={{ background: m.color }} />
                      <span className='fc-avail-name'>{m.model}</span>
                      <span className='fc-avail-val'>
                        {count.total > 0 ? `${formatPercent(count.ok / count.total, 1)}（${count.ok}/${count.total}）` : t('无请求')}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}

          {truncated && selectedProvider === ALL_PROVIDERS_KEY ? (
            <div style={{ fontSize: 11, color: 'var(--fc-text-tertiary)', marginTop: 8 }}>
              {t('近 24 小时请求量很大，「全部供应商」视图按最近 {n} 条明细统计；选择具体供应商可统计完整 24 小时。', { n: formatNumber(baseRows.length) })}
            </div>
          ) : null}
          {origin !== 'all' ? (
            <div style={{ fontSize: 11, color: 'var(--fc-text-tertiary)', marginTop: 6 }}>
              {t('已跟随总览「{origin}」来源筛选', { origin: origin === 'gateway' ? t('网关') : t('本机直连') })}
            </div>
          ) : null}
        </>
      )}
    </DashboardCard>
  )
}

function filterFallbackFirst(list?: Array<{ id?: string }>): string {
  for (const item of list || []) {
    if (item.id) return item.id
  }
  return ''
}
