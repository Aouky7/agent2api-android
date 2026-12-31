import { apiCall } from './client'

/** 轻量请求行（view=list）中计算可用率所需的最小字段集。 */
export type AvailabilityRow = {
  ts: number
  status: number
  error?: string | null
  model?: string
  clientModel?: string
  provider?: string
}

type RequestPageResponse = {
  entries?: AvailabilityRow[]
  matched?: number
  total?: number
  available?: boolean
}

export type FetchRowsResult = {
  rows: AvailabilityRow[]
  truncated: boolean
  matched: number
  available: boolean
}

const PAGE_LIMIT = 500

/**
 * 拉取 [startMs, endMs] 内已完成的正式业务请求（排除模型测试 is_test=1 与在途 status=0）。
 * view=list 不读取大字段，summary=none 跳过明细之外的汇总重算。
 */
export async function fetchAvailabilityRows(
  startMs: number,
  endMs: number,
  options?: { provider?: string; origin?: string; maxPages?: number; signal?: AbortSignal },
): Promise<FetchRowsResult> {
  const maxPages = options?.maxPages ?? 12
  const all: AvailabilityRow[] = []
  let offset = 0
  let matched = 0
  let available = true

  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams()
    params.set('start', String(startMs))
    params.set('end', String(endMs))
    params.set('limit', String(PAGE_LIMIT))
    params.set('offset', String(offset))
    params.set('view', 'list')
    params.set('summary', 'none')
    params.set('productionOnly', '1')
    params.set('completedOnly', '1')
    if (options?.provider && options.provider !== '__all__') params.set('provider', options.provider)
    if (options?.origin && options.origin !== 'all') params.set('origin', options.origin)

    const res = await apiCall<RequestPageResponse>(`/api/stats/requests?${params.toString()}`, {
      signal: options?.signal,
    })
    if (res.available === false) {
      return { rows: [], truncated: false, matched: 0, available: false }
    }
    const entries = Array.isArray(res.entries) ? res.entries : []
    if (page === 0) {
      matched = typeof res.matched === 'number' ? res.matched : typeof res.total === 'number' ? res.total : entries.length
    }
    all.push(...entries)
    offset += entries.length
    if (entries.length < PAGE_LIMIT || offset >= matched) break
  }

  const truncated = matched > all.length
  return { rows: all, truncated, matched, available }
}

/** 后端 SQL_SUCCESS / RequestEntry::is_success：HTTP 200–299 且无错误。 */
export function isAvailabilitySuccess(row: AvailabilityRow): boolean {
  if (row.status < 200 || row.status >= 300) return false
  if (typeof row.error === 'string' && row.error.trim().length > 0) return false
  return true
}

export type HourBucket = {
  start: number
  end: number
  label: string
  fullLabel: string
}

const HOUR_MS = 3_600_000
const pad2 = (n: number) => String(n).padStart(2, '0')

/** 最近 24 个本地整点小时桶（含当前小时桶内已完成的请求），标签为 HH:00。 */
export function buildHourlyBuckets(now: number): HourBucket[] {
  const nowDate = new Date(now)
  nowDate.setMinutes(0, 0, 0)
  const currentHourStart = nowDate.getTime()
  const firstStart = currentHourStart - 23 * HOUR_MS
  const list: HourBucket[] = []
  for (let i = 0; i < 24; i += 1) {
    const start = firstStart + i * HOUR_MS
    const end = start + HOUR_MS
    const d = new Date(start)
    const label = `${pad2(d.getHours())}:00`
    const crossDay = new Date(end).getDate() !== d.getDate()
    list.push({
      start,
      end,
      label,
      fullLabel: `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${label}${crossDay ? '' : `–${pad2((d.getHours() + 1) % 24)}:00`}`,
    })
  }
  return list
}

export type ModelAvailabilitySeries = {
  model: string
  color: string
  ok: number
  total: number
  overallRate: number | null
  /** 24 个点；某小时无请求为 null（折线断开） */
  points: Array<number | null>
  bucketCounts: Array<{ ok: number; total: number }>
}

export type AvailabilitySeriesView = {
  buckets: HourBucket[]
  models: ModelAvailabilitySeries[]
  totalOk: number
  totalRequests: number
  overallRate: number | null
  activeModelCount: number
}

/** 色板：10 个在浅色/深色卡片底上都易区分的纯色。 */
export const MODEL_LINE_COLORS = [
  '#2563eb', // 蓝
  '#16a34a', // 绿
  '#d97706', // 琥珀橙
  '#dc2626', // 红
  '#7c3aed', // 紫
  '#0891b2', // 青
  '#db2777', // 玫红
  '#65a30d', // 橄榄绿
  '#4f46e5', // 靛蓝
  '#ea580c', // 橙红
]

export const ALL_PROVIDERS_KEY = '__all__'

export function modelNameOf(row: AvailabilityRow): string {
  return (row.model || row.clientModel || '').trim()
}

export function summarizeProvidersInRows(rows: AvailabilityRow[]): Array<{ id: string; count: number }> {
  const map = new Map<string, number>()
  for (const row of rows) {
    const id = (row.provider || '').trim()
    if (!id) continue
    map.set(id, (map.get(id) || 0) + 1)
  }
  return [...map.entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id))
}

export function buildAvailabilitySeries(
  rows: AvailabilityRow[],
  providerFilter: string,
  now: number,
): AvailabilitySeriesView {
  const buckets = buildHourlyBuckets(now)
  const windowStart = buckets[0].start
  const windowEnd = buckets[23].end

  const byModel = new Map<string, Array<{ ok: number; total: number }>>()
  let totalOk = 0
  let totalRequests = 0

  for (const row of rows) {
    if (row.ts < windowStart || row.ts >= windowEnd) continue
    if (providerFilter !== ALL_PROVIDERS_KEY && row.provider !== providerFilter) continue
    const model = modelNameOf(row)
    if (!model) continue
    const index = Math.floor((row.ts - windowStart) / HOUR_MS)
    if (index < 0 || index >= 24) continue
    let counts = byModel.get(model)
    if (!counts) {
      counts = Array.from({ length: 24 }, () => ({ ok: 0, total: 0 }))
      byModel.set(model, counts)
    }
    const ok = isAvailabilitySuccess(row)
    counts[index].total += 1
    if (ok) {
      counts[index].ok += 1
      totalOk += 1
    }
    totalRequests += 1
  }

  const entries = [...byModel.entries()].sort((a, b) => {
    const ta = a[1].reduce((s, c) => s + c.total, 0)
    const tb = b[1].reduce((s, c) => s + c.total, 0)
    return tb - ta || a[0].localeCompare(b[0])
  })

  const models: ModelAvailabilitySeries[] = entries.map(([model, counts], index) => {
    const ok = counts.reduce((s, c) => s + c.ok, 0)
    const total = counts.reduce((s, c) => s + c.total, 0)
    return {
      model,
      color: MODEL_LINE_COLORS[index % MODEL_LINE_COLORS.length],
      ok,
      total,
      overallRate: total > 0 ? ok / total : null,
      points: counts.map(c => (c.total > 0 ? c.ok / c.total : null)),
      bucketCounts: counts,
    }
  })

  return {
    buckets,
    models,
    totalOk,
    totalRequests,
    overallRate: totalRequests > 0 ? totalOk / totalRequests : null,
    activeModelCount: models.length,
  }
}

export const DEFAULT_ACTIVE_LINES = 8

/** 将连续非空段拆成 SVG path 与孤立单点；相邻非空点用直线（L）连接，遇到 null 断开。 */
export function buildStraightSegments(
  values: Array<number | null>,
  xOf: (index: number) => number,
  yOf: (value: number) => number,
): { paths: string[]; isolatedDots: Array<{ x: number; y: number }> } {
  const paths: string[] = []
  const isolatedDots: Array<{ x: number; y: number }> = []
  let i = 0
  while (i < values.length) {
    if (values[i] == null) {
      i += 1
      continue
    }
    const start = i
    while (i + 1 < values.length && values[i + 1] != null) i += 1
    const end = i
    if (start === end) {
      isolatedDots.push({ x: xOf(start), y: yOf(values[start] as number) })
    } else {
      const cmds: string[] = []
      for (let k = start; k <= end; k += 1) {
        const prefix = k === start ? 'M' : 'L'
        cmds.push(`${prefix} ${xOf(k).toFixed(2)} ${yOf(values[k] as number).toFixed(2)}`)
      }
      paths.push(cmds.join(' '))
    }
    i += 1
  }
  return { paths, isolatedDots }
}

export function formatPercent(rate: number | null, digits = 1): string {
  if (rate == null || !Number.isFinite(rate)) return '—'
  const pct = rate * 100
  if (pct === 100 || pct === 0) return `${Math.round(pct)}%`
  return `${pct.toFixed(digits)}%`
}
