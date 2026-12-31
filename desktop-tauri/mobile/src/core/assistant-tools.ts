import { apiCall } from './client'
import { fetchAssistantConfig, fetchLogs, fetchRequests } from './api-extras'
import { fetchAccount, fetchAccounts, fetchManageModels, fetchStatsSummary, type StatsRange } from './api'

type ToolArgs = Record<string, unknown>

export type AssistantToolDef = {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

const TOOL_DEFS: AssistantToolDef[] = [
  {
    type: 'function',
    function: {
      name: 'list_runtime_logs',
      description:
        '查询网关运行日志摘要（凭证续期、插件加载、签到、配置与错误事件）。返回脱敏后的级别、时间与摘要文本，用户问“日志里有什么报错”“网关运行情况”时调用。',
      parameters: {
        type: 'object',
        properties: {
          level: { type: 'string', enum: ['all', 'error', 'warn', 'info', 'debug'], description: '默认 all' },
          view: { type: 'string', enum: ['important', 'all', 'debug'], description: '默认 important（重要事件），查全部传 all' },
          keyword: { type: 'string', description: '可选关键词过滤' },
          limit: { type: 'number', description: '条数 5-50，默认 20' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_request_logs',
      description:
        '查询最近的模型调用请求记录（模型、提供商、状态码、耗时、Token 与错误原因），用于排查请求失败或慢请求。注意不包含原始请求/响应正文。',
      parameters: {
        type: 'object',
        properties: {
          model: { type: 'string', description: '按模型名过滤（选填）' },
          provider: { type: 'string', description: '按提供商 ID 过滤（选填）' },
          status: { type: 'string', enum: ['all', 'ok', 'error', 'running'], description: '默认 all' },
          limit: { type: 'number', description: '条数 5-40，默认 15' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_accounts',
      description: '列出网关里已添加的上游账号（提供商、备注名、启用状态、优先级），不包含任何凭证或令牌。',
      parameters: {
        type: 'object',
        properties: { enabledOnly: { type: 'boolean', description: '仅看启用账号' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_account_detail',
      description: '按账号 ID 查询单个账号的运行状态（限流、并发/速率上限、启用状态等本地快照，不含令牌）。',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', description: '账号 ID（先用 list_accounts 获取）' } },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_models',
      description: '查询网关当前可用/配置的模型目录（模型 ID、所属提供商、启用状态）。',
      parameters: {
        type: 'object',
        properties: {
          provider: { type: 'string', description: '按提供商 ID 过滤（选填）' },
          keyword: { type: 'string', description: '按模型 ID 关键词过滤（选填）' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_routing_queue',
      description: '查看指定模型（留空为全局）下一次请求时的候选账号顺序与被跳过原因。',
      parameters: {
        type: 'object',
        properties: { model: { type: 'string', description: '模型名（选填，留空查全局）' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_usage_report',
      description: '查询网关生产流量用量统计（请求量、成功率、Token 与模型排行）。',
      parameters: {
        type: 'object',
        properties: { range: { type: 'string', enum: ['today', '7', '30'], description: '今天 today / 近 7 天 7 / 近 30 天 30，默认 today' } },
      },
    },
  },
]

const LABELS: Record<string, string> = {
  list_runtime_logs: '查询运行日志',
  list_request_logs: '查询请求日志',
  list_accounts: '获取账号列表',
  get_account_detail: '查询账号详情',
  list_models: '查询模型列表',
  get_routing_queue: '查询路由队列',
  get_usage_report: '查询用量报表',
}

const STR = (v: unknown, max = 120): string => (typeof v === 'string' ? v.slice(0, max) : '')

/**
 * 在序列化结果层面做结构化裁剪，保证输出始终是合法 JSON 且长度不超过 maxChars。
 */
export function compactForTool(data: unknown, maxChars = 18000): string {
  const limit = maxChars > 0 ? maxChars : 18000
  const full = JSON.stringify(data ?? null)
  if (full.length <= limit) return full

  const hint = '结果已裁剪，请用更具体的筛选/limit参数重查'
  const prune = (value: unknown, arrayLimit: number, strLimit: number, depth: number): unknown => {
    if (typeof value === 'string') return value.length > strLimit ? value.slice(0, strLimit) : value
    if (Array.isArray(value)) {
      return value.slice(0, arrayLimit).map(v => prune(v, arrayLimit, strLimit, depth - 1))
    }
    if (value && typeof value === 'object') {
      if (depth <= 0) return '[深层对象已省略]'
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        out[k] = prune(v, arrayLimit, strLimit, depth - 1)
      }
      return out
    }
    return value ?? null
  }
  const wrap = (pruned: unknown): Record<string, unknown> => {
    if (Array.isArray(pruned)) return { truncated: true, hint, items: pruned }
    if (pruned && typeof pruned === 'object') {
      return { ...(pruned as Record<string, unknown>), truncated: true, hint }
    }
    return { truncated: true, hint, data: pruned ?? null }
  }

  for (const strLimit of [2000, 800, 300, 120]) {
    for (const arrayLimit of [200, 100, 50, 20, 10, 4, 1, 0]) {
      const candidate = JSON.stringify(wrap(prune(data, arrayLimit, strLimit, 6)))
      if (candidate.length <= limit) return candidate
    }
  }
  const fallback = JSON.stringify({ truncated: true, hint })
  return fallback.length <= limit ? fallback : '{}'
}

export async function getEnabledAssistantTools(): Promise<AssistantToolDef[]> {
  const cfg = await fetchAssistantConfig().catch(() => ({}) as Awaited<ReturnType<typeof fetchAssistantConfig>>)
  // 与服务端 tool_enabled 口径一致：显式 false 的排除，缺省开启
  return TOOL_DEFS.filter(t => cfg.tools?.[t.function.name] !== false)
}

export function assistantToolLabel(name: string): string {
  return LABELS[name] || name
}

export async function runAssistantReadTool(name: string, argsJson: string): Promise<{ text: string; label: string; count?: number }> {
  const label = assistantToolLabel(name)
  let args: ToolArgs = {}
  try {
    const parsed = argsJson.trim() ? JSON.parse(argsJson) : {}
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as ToolArgs
  } catch {
    return { text: JSON.stringify({ error: '工具参数不是合法 JSON' }), label: `${label}（参数错误）` }
  }

  try {
    let data: unknown
    let count: number | undefined

    switch (name) {
      case 'list_runtime_logs': {
        const q = new URLSearchParams()
        const limit = Math.max(5, Math.min(50, Math.round(Number(args.limit) || 20)))
        q.set('limit', String(limit))
        if (typeof args.level === 'string' && args.level !== 'all') q.set('level', args.level)
        if (typeof args.view === 'string') q.set('view', args.view)
        if (STR(args.keyword).trim()) q.set('keyword', STR(args.keyword).trim())
        const res = await apiCall<{
          entries?: Array<Record<string, unknown>>
          matched?: number
          total?: number
        }>(`/api/logs?${q.toString()}`)
        const rows = (res.entries || []).slice(0, limit).map(e => {
          const inner = (e.data && typeof e.data === 'object' ? e.data : {}) as Record<string, unknown>
          const summary = STR(inner.summary, 400) || STR(e.message, 400) || STR(e.text, 400) || STR(e.summary, 400)
          return {
            ts: e.ts,
            level: e.level,
            category: e.category,
            summary: summary || JSON.stringify(inner).slice(0, 300),
            detail: STR(inner.detail, 400) || undefined,
          }
        })
        count = rows.length
        data = { matched: res.matched ?? res.total, logs: rows }
        break
      }
      case 'list_request_logs': {
        const limit = Math.max(5, Math.min(40, Math.round(Number(args.limit) || 15)))
        const st = args.status === 'ok' || args.status === 'error' || args.status === 'running' ? args.status : undefined
        const res = await fetchRequests({
          limit,
          status: st,
          model: STR(args.model).trim() || undefined,
          provider: STR(args.provider).trim() || undefined,
        })
        const rows = (res.entries || []).slice(0, limit).map(r => ({
          id: r.id,
          ts: r.ts,
          model: r.model || r.clientModel,
          provider: r.providerLabel || r.provider,
          status: r.status,
          durationMs: r.durationMs,
          totalTokens: r.totalTokens,
          error: r.error ? String(r.error).slice(0, 300) : null,
          attempts: r.attempts,
        }))
        count = rows.length
        data = { matched: res.matched ?? res.total, requests: rows, note: '完整请求头/响应头/正文请在「请求日志 → 详情 → 原始报文」查看' }
        break
      }
      case 'list_accounts': {
        const res = await fetchAccounts()
        let list = res.accounts || []
        if (args.enabledOnly === true) list = list.filter(a => a.enabled !== false)
        const rows = list.slice(0, 60).map(a => {
          const rec = a as unknown as Record<string, unknown>
          return {
            id: a.id,
            name: rec.name || rec.nickname || rec.displayName || '',
            provider: a.provider,
            enabled: a.enabled !== false,
            priority: rec.priority,
            reason: STR(rec.reason || rec.disabledReason || rec.error, 120) || undefined,
          }
        })
        count = rows.length
        data = { total: list.length, accounts: rows }
        break
      }
      case 'get_account_detail': {
        const id = STR(args.id).trim()
        if (!id) return { text: JSON.stringify({ error: '缺少 id 参数' }), label: `${label}（缺少 ID）` }
        const a = await fetchAccount(id) as unknown as Record<string, unknown>
        data = {
          id: a.id,
          name: a.name || a.nickname || a.displayName,
          provider: a.provider,
          enabled: a.enabled !== false,
          priority: a.priority,
          maxConcurrent: a.maxConcurrent,
          maxRpm: a.maxRpm,
          rpmWaitSeconds: a.rpmWaitSeconds,
          breakerUntil: a.breakerUntil,
          rateLimitReason: a.rateLimitReason || a.limitedReason || a.statusReason,
        }
        break
      }
      case 'list_models': {
        const res = await fetchManageModels()
        const kw = STR(args.keyword).trim().toLowerCase()
        const prov = STR(args.provider).trim().toLowerCase()
        const filtered = (res.models || []).filter(m => {
          if (prov && String(m.provider || '').toLowerCase() !== prov) return false
          if (kw && !String(m.id || '').toLowerCase().includes(kw)) return false
          return true
        })
        const rows = filtered.slice(0, 50).map(m => ({ id: m.id, provider: m.provider, enabled: m.enabled !== false }))
        count = rows.length
        data = { total: filtered.length, models: rows }
        break
      }
      case 'get_routing_queue': {
        const model = STR(args.model).trim()
        const res = await apiCall<{
          strategy?: string
          sticky?: string
          busyPolicy?: string
          ordered?: Array<Record<string, unknown>>
          blocked?: Array<Record<string, unknown>>
        }>(`/api/routing/queue${model ? `?model=${encodeURIComponent(model)}` : ''}`)
        const pick = (list?: Array<Record<string, unknown>>) =>
          (list || []).slice(0, 15).map(r => ({
            name: STR(r.name, 60) || STR(r.id, 60),
            provider: r.provider,
            state: r.state,
            reason: STR(r.reason, 140),
          }))
        data = {
          strategy: res.strategy,
          sticky: res.sticky,
          busyPolicy: res.busyPolicy,
          candidates: pick(res.ordered),
          skipped: pick(res.blocked),
        }
        break
      }
      case 'get_usage_report': {
        const range: StatsRange = args.range === '7' || args.range === '30' ? args.range : 'today'
        const summary = await fetchStatsSummary(range)
        // 只投影小体积核心字段，剔除 heatmap/dailyTrend/cacheTrend24h 等大数组
        data = {
          range: summary.range || range,
          startDate: summary.startDate,
          endDate: summary.endDate,
          currency: summary.currency,
          exchangeRate: summary.exchangeRate,
          overview: summary.overview,
          models: (summary.models || []).slice(0, 20),
          providers: (summary.providers || []).slice(0, 15),
          clients: (summary.clients || []).slice(0, 10),
          truncatedNote: '已省略 heatmap/dailyTrend 等时间序列大数组，仅保留核心汇总与前若干排行',
        }
        break
      }
      default:
        return { text: JSON.stringify({ error: `未支持的工具：${name}` }), label }
    }

    return { text: compactForTool(data), label: count !== undefined ? `${label}（${count} 条）` : label, count }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { text: JSON.stringify({ error: msg.slice(0, 400) }), label: `${label}（失败）` }
  }
}
