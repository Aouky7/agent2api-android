import type {
  StatsDay,
  StatsDimension,
  StatsHeatmapDay,
  StatsHeatmapMonth,
  StatsHeatmapWeek,
  StatsHour,
  StatsSlice,
  StatsSummary,
  StatsUsage,
} from './api'
import { formatCompact, formatNumber, providerDisplayName } from './format'
import { t } from './i18n'
import { formatCost, type CurrencyCode } from './pricing'

/* ─── 与 Web 报表同口径的颜色与读数 ───────────────────────── */

/** 环形图 / 堆叠柱 / 排行的分类色板（与 Web 报表 --report-slice-1..16 对应）。 */
export const SLICE_COLORS: readonly string[] = [
  '#f73b00', '#f7bb07', '#4aaa4d', '#1872cb', '#3444a3', '#13c2c2', '#722ed1', '#eb2f96',
  '#a0d911', '#34d399', '#d946ef', '#ff85c0', '#b37feb', '#9d174d', '#ffa39e', '#69b1ff',
]
export const CHART_OTHER = 'var(--fc-chart-other)'
export const CHART_TOKENS = 'var(--fc-chart-tokens)'
export const CHART_RATE = 'var(--fc-chart-rate)'
export const CHART_SPEED = 'var(--fc-chart-speed)'

export function amount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

export function measured(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

export function tokensOf(row: { totalTokens?: number; tokens?: number }): number {
  return amount(row.totalTokens ?? row.tokens)
}

/** 比率 → 百分比文本。不夹到 100%：上游分报缓存读取与输入时，命中率合法地可能超过 100%。 */
export function formatRate(rate?: number | null): string {
  if (rate === undefined || rate === null || !Number.isFinite(rate)) return '—'
  return `${(rate * 100).toFixed(1)}%`
}

export function formatShare(ratio: number): string {
  if (!Number.isFinite(ratio)) return '—'
  return ratio > 0 && ratio < 0.001 ? '<0.1%' : `${(ratio * 100).toFixed(1)}%`
}

export function formatSpeed(rate?: number | null): string {
  const numeric = Number(rate)
  if (!Number.isFinite(numeric) || numeric <= 0) return '—'
  return numeric >= 100 ? `${Math.round(numeric)} tok/s` : `${numeric.toFixed(1)} tok/s`
}

export function formatTokenCount(value: unknown): string {
  return formatCompact(amount(value))
}

export function formatCount(value: unknown): string {
  return formatNumber(amount(value))
}

/* ─── 日期 / 小时 ─────────────────────────────────────────── */

export function parseDay(value?: string | null): Date {
  const [y, m, d] = String(value || '').split('-').map(Number)
  return new Date(y || 1970, (m || 1) - 1, d || 1)
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

export function dayLabel(key?: string | null): string {
  const date = parseDay(key)
  const wd = t(WEEKDAYS[date.getDay()])
  return t('{m}月{d}日 周{wd}', { m: date.getMonth() + 1, d: date.getDate(), wd })
}

export function dateShort(key?: string | null): string {
  const date = parseDay(key)
  return `${date.getMonth() + 1}/${date.getDate()}`
}

export function hourText(key?: string | null): string {
  const text = String(key || '')
  const match = text.match(/T(\d{2})/)
  return match ? `${match[1]}:00` : '—'
}

/* ─── 用量读数汇总 ────────────────────────────────────────── */

export function sumUsage(rows: StatsUsage[]): StatsUsage {
  const sum = (key: keyof StatsUsage) => rows.reduce((total, row) => total + amount(row[key]), 0)
  const complete = (key: keyof StatsUsage) => rows.every(row => measured(row[key]) !== null)
  const requests = sum('requests')
  const success = complete('success') ? sum('success') : null
  const promptTokens = complete('promptTokens') ? sum('promptTokens') : null
  const completionTokens = complete('completionTokens') ? sum('completionTokens') : null
  const cacheReadTokens = complete('cacheReadTokens') ? sum('cacheReadTokens') : null
  return {
    requests,
    success,
    totalTokens: sum('totalTokens'),
    failures: success === null ? null : Math.max(0, requests - success),
    successRate: success === null || !requests ? null : success / requests,
    promptTokens,
    completionTokens,
    cacheReadTokens,
    cacheRate: promptTokens && cacheReadTokens !== null ? cacheReadTokens / promptTokens : null,
    tokenDetailsComplete: promptTokens !== null && completionTokens !== null && cacheReadTokens !== null,
    costUsd: sum('costUsd'),
    unpricedRequests: sum('unpricedRequests'),
  }
}

/* ─── 用量分布（环图） ────────────────────────────────────── */

export type DonutRow = {
  key: string
  name: string
  tokens: number
  requests: number
  costUsd: number
  percentage: number
  color: string
}

export type DonutSlice = {
  key: string
  name: string
  value: number
  color: string
  members?: DonutRow[]
}

export type DonutView = {
  rows: DonutRow[]
  slices: DonutSlice[]
  total: number
}

/**
 * 模型 / 提供商共用。小项只在饼图上合并为「其他」，右侧列表始终完整。
 * 默认阈值 1%（与 Web 默认一致）。
 */
export function buildDonutView(
  list: StatsDimension[] | undefined,
  unknownLabel: string,
  options: { thresholdPercent?: number; providers?: boolean } = {},
): DonutView | null {
  const thresholdPercent = options.thresholdPercent ?? 1
  const merged = new Map<string, { name: string; tokens: number; requests: number; costUsd: number }>()
  for (const item of Array.isArray(list) ? list : []) {
    const tokens = tokensOf(item)
    if (!(tokens > 0)) continue
    const name = options.providers
      ? providerDisplayName(item.id, item.label) || unknownLabel
      : String(item.label ?? item.model ?? item.id ?? '').trim() || unknownLabel
    const previous = merged.get(name)
    if (previous) {
      previous.tokens += tokens
      previous.requests += amount(item.requests)
      previous.costUsd += amount(item.costUsd)
    } else {
      merged.set(name, { name, tokens, requests: amount(item.requests), costUsd: amount(item.costUsd) })
    }
  }
  const sorted = [...merged.values()].sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name))
  const total = sorted.reduce((sum, item) => sum + item.tokens, 0)
  if (!(total > 0)) return null
  const rows: DonutRow[] = sorted.map((item, index) => ({
    ...item,
    key: `${index}-${item.name}`,
    percentage: item.tokens / total,
    color: SLICE_COLORS[index % SLICE_COLORS.length],
  }))
  const threshold = thresholdPercent / 100
  const small = rows.filter(row => row.percentage < threshold)
  const slices: DonutSlice[] = rows
    .filter(row => row.percentage >= threshold)
    .map(row => ({ key: row.key, name: row.name, value: row.tokens, color: row.color }))
  if (small.length) {
    slices.push({
      key: '__other__',
      name: t('其他（{n} 项）', { n: small.length }),
      value: small.reduce((sum, row) => sum + row.tokens, 0),
      color: CHART_OTHER,
      members: small,
    })
  }
  return { rows, slices, total }
}

/* ─── 用量趋势（按日） ────────────────────────────────────── */

export type TrendDimension = 'models' | 'clients' | 'apiKeys'
export type TrendMetric = 'tokens' | 'requests'

export type TrendOption = { id: string; label: string }

export type TrendSegment = { name: string; value: number; color: string }

export type TrendPoint = {
  date: string
  total: number
  requests: number
  successRate: number | null
  costUsd: number
  breakdown: TrendSegment[]
  segments: TrendSegment[]
}

export type TrendView = {
  days: TrendPoint[]
  total: number
  average: number
  totals: StatsUsage
  legend: { name: string; color: string }[]
}

export function dimensionKey(item: StatsDimension | StatsSlice, dimension: TrendDimension): string {
  if (dimension === 'models') return String(item.model ?? item.id ?? '__unknown__')
  if (dimension === 'clients') return String(item.id ?? '__unknown__')
  return String((item as StatsDimension).filterValue ?? item.id ?? 'unknown')
}

export function dimensionName(item: StatsDimension | StatsSlice, dimension: TrendDimension): string {
  if (dimension === 'models') {
    return String(item.label ?? '').trim() || String(item.model ?? '').trim() || t('未知模型')
  }
  if (dimension === 'clients') {
    const id = String(item.id ?? '').trim()
    if (!id) return t('未记录客户端')
    if (id === 'other') return t('其它')
    return String(item.label ?? '').trim() || id
  }
  const source = String((item as StatsDimension).source ?? '').trim()
  if (source === 'none') return t('免鉴权调用')
  if (source === 'env') return t('环境变量 Key')
  if (source === 'local_direct') return t('本机直连')
  if (source && source !== 'key') return t('历史未记录 Key')
  return String(item.label ?? '').trim()
    || String((item as StatsDimension).filterValue ?? item.id ?? '').trim()
    || t('历史未记录 Key')
}

function trendSliceValue(item: StatsSlice, metric: TrendMetric): number {
  return metric === 'tokens' ? tokensOf(item) : amount(item.requests)
}

function dimensionUnknownLabel(dimension: TrendDimension): string {
  if (dimension === 'models') return t('未知模型')
  if (dimension === 'clients') return t('未记录客户端')
  return t('历史未记录 Key')
}

function dimensionColorMap(summary: StatsSummary, dimension: TrendDimension): Map<string, string> {
  const map = new Map<string, string>()
  const sorted = [...(summary[dimension] || [])]
    .sort((a, b) => tokensOf(b) - tokensOf(a) || amount(b.requests) - amount(a.requests))
  for (const item of sorted) {
    const name = dimensionName(item, dimension)
    if (!name || map.has(name)) continue
    map.set(name, SLICE_COLORS[map.size % SLICE_COLORS.length])
  }
  return map
}

export function trendOptions(summary: StatsSummary | null, dimension: TrendDimension): TrendOption[] {
  const seen = new Set<string>()
  const options: TrendOption[] = []
  const add = (row: StatsDimension | StatsSlice) => {
    const id = dimensionKey(row, dimension)
    if (seen.has(id)) return
    seen.add(id)
    options.push({ id, label: dimensionName(row, dimension) })
  }
  for (const row of summary?.[dimension] || []) add(row)
  for (const day of summary?.dailyTrend || []) {
    for (const row of day[dimension] || []) add(row)
  }
  return [{ id: '__all__', label: t('全部') }, ...options]
}

export function trendOptionLabel(summary: StatsSummary | null, dimension: TrendDimension, selected: string): string {
  const match = trendOptions(summary, dimension).find(option => option.id === selected)
  return match && match.id !== '__all__' ? match.label : ''
}

/**
 * 按天趋势。维度：模型 / 客户端 / API Key；指标：Token / 请求数。
 * 与 Web 口径一致：选定单项后按该项的日用量重算合计；未选时以当日总用量为准。
 */
export function buildTrendView(
  summary: StatsSummary,
  dimension: TrendDimension,
  metric: TrendMetric,
  selected: string,
): TrendView {
  const colors = dimensionColorMap(summary, dimension)
  const unknownLabel = dimensionUnknownLabel(dimension)
  const rawDays = summary.dailyTrend || []
  const maxStack = rawDays.length > 30 ? 5 : 6

  const days: TrendPoint[] = rawDays.map(day => {
    const source = (day[dimension] || [])
      .map(item => ({
        key: dimensionKey(item, dimension),
        name: dimensionName(item, dimension),
        value: trendSliceValue(item, metric),
        requests: amount(item.requests),
        usage: {
          ...item,
          totalTokens: tokensOf(item),
        } as StatsUsage,
      }))
      .filter(item => item.value > 0)
      .filter(item => selected === '__all__' || item.key === selected)

    let total = selected === '__all__'
      ? amount(metric === 'tokens' ? tokensOf(day) : day.requests)
      : source.reduce((sum, item) => sum + item.value, 0)

    // 明细与合计不一致时仍以合计画柱：剩余部分计入「未知」，超出则退回单一合计段。
    const grouped = new Map<string, { name: string; value: number; requests: number; usage: StatsUsage[] }>()
    for (const item of source) {
      const previous = grouped.get(item.name)
      if (previous) {
        previous.value += item.value
        previous.requests += item.requests
        previous.usage.push(item.usage)
      } else {
        grouped.set(item.name, { name: item.name, value: item.value, requests: item.requests, usage: [item.usage] })
      }
    }
    const items = [...grouped.values()]
    const sum = items.reduce((acc, item) => acc + item.value, 0)
    if (selected === '__all__' && sum < total) {
      const previous = items.find(item => item.name === unknownLabel)
      if (previous) previous.value += total - sum
      else items.push({ name: unknownLabel, value: total - sum, requests: 0, usage: [] })
    } else if (selected === '__all__' && sum > total) {
      items.splice(0, items.length, {
        name: metric === 'tokens' ? t('总 Token') : t('总请求数'),
        value: total,
        requests: amount(day.requests),
        usage: [],
      })
    }
    if (selected !== '__all__') total = items.reduce((acc, item) => acc + item.value, 0)

    items.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    const breakdown: TrendSegment[] = items.map((item, index) => ({
      name: item.name,
      value: item.value,
      color: colors.get(item.name) || SLICE_COLORS[index % SLICE_COLORS.length],
    }))

    const segments: TrendSegment[] = []
    if (breakdown.length > maxStack) {
      for (const item of breakdown.slice(0, maxStack)) segments.push({ ...item })
      const rest = breakdown.slice(maxStack)
      const restValue = rest.reduce((acc, item) => acc + item.value, 0)
      if (restValue > 0) {
        const otherName = t('其他')
        const existing = segments.find(item => item.name === otherName)
        if (existing) existing.value += restValue
        else segments.push({ name: otherName, value: restValue, color: CHART_OTHER })
      }
    } else {
      for (const item of breakdown) segments.push({ ...item })
    }
    const emptySegments = segments.filter(item => item.value > 0)
    const shownSegments = emptySegments.length ? emptySegments : segments

    // 读数：未筛选时用全日 usage；筛选时用该项明细重算（明细缺失时退回当日 usage 的请求/成功字段）。
    const usageRows = items.flatMap(item => item.usage)
    const usage = selected === '__all__'
      ? ({ ...day, totalTokens: tokensOf(day) } as StatsUsage)
      : usageRows.length
        ? sumUsage(usageRows)
        : ({ ...day, totalTokens: total, requests: amount(day.requests) } as StatsUsage)

    return {
      date: String(day.date || ''),
      total,
      requests: selected === '__all__' ? amount(day.requests) : amount(usage.requests),
      successRate: usage.successRate ?? (
        measured(usage.requests) && measured(usage.success) !== null && usage.requests
          ? Number(usage.success) / Number(usage.requests)
          : null
      ),
      costUsd: selected === '__all__' ? amount(day.costUsd) : amount(usage.costUsd),
      breakdown,
      segments: shownSegments,
    }
  })

  const total = days.reduce((sum, day) => sum + day.total, 0)
  const average = days.length ? total / days.length : 0
  const totals = sumUsage(days.map(day => ({
    requests: day.requests,
    success: day.successRate !== null && day.requests > 0 ? day.requests * day.successRate : undefined,
    totalTokens: metric === 'tokens' ? day.total : 0,
    costUsd: day.costUsd,
  })))

  // 图例：按颜色表（用量排序）列出实际出现过的分项。
  const used = new Set<string>()
  for (const day of days) for (const segment of day.breakdown) used.add(segment.name)
  const legend: { name: string; color: string }[] = []
  for (const [name, color] of colors) {
    if (used.has(name)) {
      legend.push({ name, color })
      used.delete(name)
    }
  }
  let extraIndex = 0
  for (const name of used) {
    legend.push({ name, color: SLICE_COLORS[(colors.size + extraIndex) % SLICE_COLORS.length] })
    extraIndex += 1
  }
  if (selected !== '__all__') {
    const only = legend.slice(0, 1)
    legend.splice(0, legend.length, ...only)
  }

  return { days, total, average, totals, legend }
}

/* ─── 24 小时缓存趋势 ────────────────────────────────────── */

export type CacheTrendRow = {
  hour: string
  label: string
  rate: number | null
  tokens: number | null
  hitTokens: number
  inputTokens: number
  speed: number | null
  speedTokens: number
  speedMs: number
  requests: number
}

export function buildCacheTrendRows(hours: StatsHour[]): CacheTrendRow[] {
  return hours.map(hour => {
    const input = amount(hour.inputTokens ?? hour.promptTokens)
    const hit = amount(hour.hitTokens ?? hour.cacheReadTokens)
    const rate = input > 0 ? amount(hour.rate ?? hit / input) : null
    const tokens = input > 0 ? amount(hour.totalTokens) : null
    const rawSpeed = measured(hour.tokensPerSec)
    const speedTokens = amount(hour.speedDecodeTokens)
    const speedMs = amount(hour.speedDecodeMs)
    const speed = rawSpeed !== null && rawSpeed > 0
      ? rawSpeed
      : speedTokens > 0 && speedMs > 0
        ? Math.round((speedTokens * 1000 / speedMs) * 10) / 10
        : null
    return {
      hour: String(hour.hour || ''),
      label: hourText(hour.hour),
      rate,
      tokens,
      hitTokens: hit,
      inputTokens: input,
      speed,
      speedTokens,
      speedMs,
      requests: amount(hour.requests),
    }
  })
}

export type CacheTrendSummary = {
  latestRate: string
  overallRate: string
  totalTokens: string
  requests: string
  avgSpeed: string
  lastRateValue: number | null
  overallRateValue: number | null
  lastTokensValue: number | null
  requestsValue: number | null
  avgSpeedValue: number | null
}

export function summarizeCacheTrend(hours: StatsHour[]): CacheTrendSummary {
  const totalInput = hours.reduce((sum, hour) => sum + amount(hour.inputTokens ?? hour.promptTokens), 0)
  const totalHit = hours.reduce((sum, hour) => sum + amount(hour.hitTokens ?? hour.cacheReadTokens), 0)
  const totalTokens = hours.reduce((sum, hour) => sum + amount(hour.totalTokens), 0)
  const requestsKnown = hours.length > 0 && hours.every(hour => typeof hour.requests === 'number')
  const requests = hours.reduce((sum, hour) => sum + amount(hour.requests), 0)
  const speedTokens = hours.reduce((sum, hour) => sum + amount(hour.speedDecodeTokens), 0)
  const speedMs = hours.reduce((sum, hour) => sum + amount(hour.speedDecodeMs), 0)
  const avgSpeed = speedTokens > 0 && speedMs > 0 ? speedTokens * 1000 / speedMs : null
  const latest = hours.length ? hours[hours.length - 1] : null
  const latestInput = amount(latest?.inputTokens ?? latest?.promptTokens)
  const lastRateValue = latest && latestInput > 0 ? amount(latest.rate ?? amount(latest.hitTokens ?? latest.cacheReadTokens) / latestInput) : null
  const overallRateValue = totalInput > 0 ? totalHit / totalInput : null
  const lastTokensValue = latest && latestInput > 0 ? amount(latest.totalTokens) : null
  return {
    latestRate: formatRate(lastRateValue),
    overallRate: formatRate(overallRateValue),
    totalTokens: `${formatCompact(totalTokens)} Token`,
    requests: requestsKnown ? formatNumber(requests) : '—',
    avgSpeed: formatSpeed(avgSpeed),
    lastRateValue,
    overallRateValue,
    lastTokensValue,
    requestsValue: requestsKnown ? requests : null,
    avgSpeedValue: avgSpeed,
  }
}

/* ─── 热力图 ──────────────────────────────────────────────── */

export type HeatMetric = 'tokens' | 'requests' | 'costUsd'
export type HeatGranularity = 'day' | 'week' | 'month'
export type HeatLevel = 0 | 1 | 2 | 3 | 4

export type HeatCell = {
  key: string
  label: string
  value: number
  level: HeatLevel
}

export type DailyHeatmapView = {
  columns: Array<Array<HeatCell | null>>
  months: Array<{ col: number; text: string }>
}

export type YearHeatmapView = {
  years: Array<{ year: number; cells: HeatCell[] }>
}

function heatMetricValue(item: { tokens?: number; requests?: number; costUsd?: number }, metric: HeatMetric): number {
  if (metric === 'requests') return amount(item.requests)
  if (metric === 'costUsd') return amount(item.costUsd)
  return amount(item.tokens)
}

function quantizeHeat(value: number, max: number): HeatLevel {
  if (!(value > 0) || !(max > 0)) return 0
  return Math.min(4, Math.max(1, Math.ceil((value / max) * 4))) as HeatLevel
}

function heatLabel(value: number, metric: HeatMetric, currency: CurrencyCode, rate: number): string {
  if (metric === 'requests') return t('{n} 次请求', { n: formatNumber(value) })
  if (metric === 'costUsd') return formatCost(value, currency, rate)
  return `${formatCompact(value)} Token`
}

export function heatCellValueLabel(value: number, metric: HeatMetric, currency: CurrencyCode, rate: number): string {
  return heatLabel(value, metric, currency, rate)
}

/** 日热力图：固定近一年，按周一分组铺成 7 行 × N 列的日历格。 */
export function buildDailyHeatmap(
  days: StatsHeatmapDay[] | undefined,
  metric: HeatMetric,
  currency: CurrencyCode,
  rate: number,
): DailyHeatmapView | null {
  const list = Array.isArray(days) ? days : []
  if (!list.length) return null
  const max = list.reduce((peak, day) => Math.max(peak, heatMetricValue(day, metric)), 0)
  const first = parseDay(list[0].date)
  const pad = (first.getDay() + 6) % 7 // 周一为第 0 行
  const raw: Array<StatsHeatmapDay | null> = new Array(pad).fill(null).concat(list)
  while (raw.length % 7 !== 0) raw.push(null)
  const colCount = raw.length / 7
  const columns: Array<Array<HeatCell | null>> = []
  const months: Array<{ col: number; text: string }> = []
  let lastMonth = -1
  let lastLabelCol = -9
  for (let col = 0; col < colCount; col += 1) {
    const column: Array<HeatCell | null> = []
    let head: StatsHeatmapDay | null = null
    for (let row = 0; row < 7; row += 1) {
      const day = raw[col * 7 + row] || null
      if (day && !head) head = day
      if (!day) {
        column.push(null)
        continue
      }
      const value = heatMetricValue(day, metric)
      column.push({
        key: String(day.date),
        label: `${dayLabel(day.date)} · ${heatLabel(value, metric, currency, rate)}`,
        value,
        level: quantizeHeat(value, max),
      })
    }
    columns.push(column)
    if (head) {
      const month = parseDay(head.date).getMonth()
      if (month !== lastMonth && col - lastLabelCol >= 3) {
        lastMonth = month
        lastLabelCol = col
        months.push({ col, text: t('{m}月', { m: month + 1 }) })
      } else if (month !== lastMonth) {
        lastMonth = month
      }
    }
  }
  return { columns, months }
}

/** 周热力图：每年一行 52 周（跨年，来自全量历史）。 */
export function buildWeeklyHeatmap(
  weeks: StatsHeatmapWeek[] | undefined,
  metric: HeatMetric,
  currency: CurrencyCode,
  rate: number,
): YearHeatmapView | null {
  const list = Array.isArray(weeks) ? weeks : []
  const byYear = new Map<number, Map<number, StatsHeatmapWeek>>()
  let max = 0
  for (const item of list) {
    const year = Number(item.year)
    const week = Number(item.week)
    if (!Number.isFinite(year) || !Number.isFinite(week)) continue
    const bucket = byYear.get(year) || new Map<number, StatsHeatmapWeek>()
    bucket.set(week, item)
    byYear.set(year, bucket)
    max = Math.max(max, heatMetricValue(item, metric))
  }
  if (!byYear.size) return null
  const years = [...byYear.keys()].sort((a, b) => b - a).map(year => {
    const bucket = byYear.get(year) || new Map<number, StatsHeatmapWeek>()
    const cells: HeatCell[] = []
    for (let week = 1; week <= 52; week += 1) {
      const item = bucket.get(week)
      const value = item ? heatMetricValue(item, metric) : 0
      cells.push({
        key: `${year}-${week}`,
        label: `${t('{year} 年 第 {week} 周', { year, week })} · ${heatLabel(value, metric, currency, rate)}`,
        value,
        level: quantizeHeat(value, max),
      })
    }
    return { year, cells }
  })
  return { years }
}

/** 月热力图：每年一行 12 个月（跨年，来自全量历史）。 */
export function buildMonthlyHeatmap(
  months: StatsHeatmapMonth[] | undefined,
  metric: HeatMetric,
  currency: CurrencyCode,
  rate: number,
): YearHeatmapView | null {
  const list = Array.isArray(months) ? months : []
  const byYear = new Map<number, Map<number, StatsHeatmapMonth>>()
  let max = 0
  for (const item of list) {
    const year = Number(item.year)
    const month = Number(item.month)
    if (!Number.isFinite(year) || !Number.isFinite(month)) continue
    const bucket = byYear.get(year) || new Map<number, StatsHeatmapMonth>()
    bucket.set(month, item)
    byYear.set(year, bucket)
    max = Math.max(max, heatMetricValue(item, metric))
  }
  if (!byYear.size) return null
  const years = [...byYear.keys()].sort((a, b) => b - a).map(year => {
    const bucket = byYear.get(year) || new Map<number, StatsHeatmapMonth>()
    const cells: HeatCell[] = []
    for (let month = 1; month <= 12; month += 1) {
      const item = bucket.get(month)
      const value = item ? heatMetricValue(item, metric) : 0
      cells.push({
        key: `${year}-${month}`,
        label: `${t('{year} 年 {month} 月', { year, month })} · ${heatLabel(value, metric, currency, rate)}`,
        value,
        level: quantizeHeat(value, max),
      })
    }
    return { year, cells }
  })
  return { years }
}

/* ─── 坐标轴 ──────────────────────────────────────────────── */

/** 先选好读的步长再乘四段，避免峰值四等分后产生难读的刻度。 */
export function niceAxis(peak: number, minimum = 0): { max: number; ticks: number[] } {
  const safe = Math.max(0, Number.isFinite(peak) ? peak : 0, minimum)
  const raw = safe > 0 ? safe / 4 : 0.25
  const pow = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / pow
  const ladder = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]
  const step = (ladder.find(item => item >= norm - 1e-9) ?? 10) * pow
  const max = Math.max(minimum > 0 ? minimum : 0, step * 4)
  return { max, ticks: Array.from({ length: 5 }, (_, index) => max * index / 4) }
}
