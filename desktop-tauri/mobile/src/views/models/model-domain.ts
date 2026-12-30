import type {
  CustomProviderModelRecord,
  CustomProviderRecord,
  ManageMapping,
  ManageModel,
  ManageView,
} from '../../core/api'

export const ALL_CUSTOM = 'custom-all'
export const GROUP_LIMIT = 8

export const norm = (v: unknown): string => String(v ?? '').trim().toLowerCase()
export const sameId = (a: unknown, b: unknown): boolean => norm(a) === norm(b)
export const exactId = (a: unknown, b: unknown): boolean =>
  String(a ?? '').trim() === String(b ?? '').trim()
export const rowKeyOf = (m: ManageModel): string => `${m.provider || ''}\u0001${m.id || m.name || ''}`
export const modelRowId = (m: ManageModel): string => m.id || m.name || ''

export function isCustomProviderId(id: unknown): boolean {
  return typeof id === 'string' && id !== ALL_CUSTOM && id.startsWith('custom-')
}

export type ModelStateFilter = 'all' | 'enabled' | 'disabled' | 'mapped'
export type ModelVisibilityFilter = 'visible' | 'all' | 'hidden' | 'undeclared'
export type ModelSourceFilter = 'all' | 'remote' | 'builtin' | 'manual'
export type ModelSort = 'default' | 'rate-asc' | 'rate-desc' | 'price-asc' | 'price-desc'

export const CUSTOM_MODEL_PROTOCOLS = [
  { value: 'chat_completions', label: 'OpenAI - Chat Completions', shortLabel: 'Chat Completions' },
  { value: 'responses', label: 'OpenAI - Responses', shortLabel: 'Responses' },
  { value: 'anthropic', label: 'Anthropic - Messages', shortLabel: 'Anthropic Messages' },
  { value: 'gemini', label: 'Google - Gemini', shortLabel: 'Gemini' },
  { value: 'images', label: 'OpenAI - Images (/images/generations)', shortLabel: 'Images' },
  { value: 'images_edits', label: 'OpenAI - Images Edit (/images/edits, JSON)', shortLabel: 'Images Edit' },
  { value: 'embeddings', label: 'OpenAI - Embeddings', shortLabel: 'Embeddings' },
  { value: 'rerank', label: 'Rerank (/rerank)', shortLabel: 'Rerank' },
  { value: 'decisions', label: 'OpenAI - Decisions (/decisions)', shortLabel: 'Decisions' },
  { value: 'systemone', label: 'System One (/systemone)', shortLabel: 'System One' },
  { value: 'tts', label: 'OpenAI - Speech (/audio/speech)', shortLabel: 'Speech' },
  { value: 'gemini_tts', label: 'Gemini - Speech (/audio/speech, 翻译)', shortLabel: 'Gemini Speech' },
] as const

export type CustomProtocolValue = (typeof CUSTOM_MODEL_PROTOCOLS)[number]['value']

export function normalizeCustomProtocol(value: unknown): CustomProtocolValue | undefined {
  const text = String(value ?? '').trim()
  return CUSTOM_MODEL_PROTOCOLS.find(item => item.value === text)?.value
}

export function customProtocolLabel(value: unknown, short = false): string {
  const hit = CUSTOM_MODEL_PROTOCOLS.find(item => item.value === String(value ?? '').trim())
  if (!hit) return String(value || 'Chat Completions')
  return short ? hit.shortLabel : hit.label
}

export function normalizeImagesEditStyle(value: unknown): string | undefined {
  const text = String(value ?? '').trim()
  return text === 'multipart' || text === 'json' ? text : undefined
}

export function defaultProviderImagesEditStyle(cp: CustomProviderRecord | null | undefined): string {
  const explicit = normalizeImagesEditStyle(cp?.imagesEditStyle)
  if (explicit) return explicit
  const preset = String(cp?.presetKey ?? '').trim().toLowerCase()
  const base = String(cp?.baseUrl ?? '').trim().toLowerCase()
  if (preset === 'sensenova' || /^https?:\/\/token\.sensenova\.cn(?:[/:]|$)/.test(base)) return 'json'
  return 'multipart'
}

export function effectiveModelImagesEditStyle(cp: CustomProviderRecord | null | undefined, explicit: unknown): string {
  return normalizeImagesEditStyle(explicit) || defaultProviderImagesEditStyle(cp)
}

export function looksLikeDecisionModel(modelId: unknown): boolean {
  const raw = String(modelId ?? '').trim()
  const bare = (raw.split('/').pop() || raw).toLowerCase()
  if (!bare) return false
  if (bare === 'jev' || bare.startsWith('jev-') || bare.startsWith('jev_') || bare.startsWith('jev.')) return true
  return bare.split(/[-_.:]/).some(part => part === 'decision' || part === 'decisions' || part === 'systemone')
}

export function inferDecisionProtocol(cp: CustomProviderRecord | null | undefined, modelId: unknown): CustomProtocolValue | undefined {
  if (!looksLikeDecisionModel(modelId)) return undefined
  const raw = String(modelId ?? '').trim()
  const bare = (raw.split('/').pop() || raw).toLowerCase()
  const preset = String(cp?.presetKey ?? '').trim().toLowerCase()
  const base = String(cp?.baseUrl ?? '').trim().toLowerCase()
  const isOpenAi = preset === 'openai' || base.includes('://api.openai.com')
  if (isOpenAi || bare.split(/[-_.:]/).some(part => part === 'decisions')) return 'decisions'
  return 'systemone'
}

export function looksLikeRerankModel(modelId: unknown): boolean {
  const raw = String(modelId ?? '').trim()
  const bare = (raw.split('/').pop() || raw).toLowerCase()
  return Boolean(bare) && (bare.includes('rerank') || bare.includes('re-rank'))
}

export function looksLikeEmbeddingModel(modelId: unknown): boolean {
  const raw = String(modelId ?? '').trim()
  const bare = (raw.split('/').pop() || raw).toLowerCase()
  if (!bare || bare.includes('rerank')) return false
  if (bare.includes('embedding')) return true
  if (bare.split(/[-_.:]/).some(part => part === 'embed')) return true
  return bare.startsWith('bge-')
}

export function inferOpencodeGoProtocol(cp: CustomProviderRecord | null | undefined, modelId: unknown): CustomProtocolValue | undefined {
  if (!cp) return undefined
  const base = String(cp.baseUrl ?? '').trim().replace(/\/+$/, '').toLowerCase()
  const isOpencodeGo = String(cp.presetKey ?? '').toLowerCase() === 'opencode-go'
    || base === 'https://opencode.ai/zen/go/v1'
  if (!isOpencodeGo) return undefined
  const raw = String(modelId ?? '').trim()
  const bare = (raw.split('/').pop() || raw).toLowerCase()
  if (bare.startsWith('claude')) return 'anthropic'
  if (bare.startsWith('gpt-') || bare.startsWith('o1') || bare.startsWith('o3') || bare.startsWith('o4') || bare.startsWith('codex')) return 'responses'
  return undefined
}

export function inferPresetModelProtocol(cp: CustomProviderRecord | null | undefined, modelId: unknown): CustomProtocolValue | undefined {
  if (!cp) return undefined
  const defaultProtocol = normalizeCustomProtocol(cp.protocol) || 'chat_completions'
  if (defaultProtocol !== 'anthropic' && defaultProtocol !== 'gemini' && defaultProtocol !== 'images') {
    const decision = inferDecisionProtocol(cp, modelId)
    if (decision) return decision
  }
  const opencode = inferOpencodeGoProtocol(cp, modelId)
  if (opencode) return opencode
  if (defaultProtocol !== 'anthropic' && defaultProtocol !== 'gemini' && defaultProtocol !== 'images') {
    if (looksLikeRerankModel(modelId)) return 'rerank'
    if (looksLikeEmbeddingModel(modelId)) return 'embeddings'
  }
  return undefined
}

export function effectiveCustomModelProtocol(cp: CustomProviderRecord | null | undefined, modelId: unknown, explicit?: unknown): CustomProtocolValue {
  return normalizeCustomProtocol(explicit) || inferPresetModelProtocol(cp, modelId) || normalizeCustomProtocol(cp?.protocol) || 'chat_completions'
}

function geminiVersionedBase(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '').replace(/\/models$/i, '')
  if (!trimmed) return ''
  return /\/(?:v1beta|v1alpha|v1)$/i.test(trimmed) ? trimmed : `${trimmed}/v1beta`
}

export function previewCustomEndpointUrl(baseUrl: unknown, protocol: unknown, urlSuffix: unknown = ''): string {
  const base = String(baseUrl ?? '').trim().replace(/\/+$/, '')
  if (!base) return ''
  const proto = normalizeCustomProtocol(protocol) || 'chat_completions'
  const suffix = String(urlSuffix ?? '').trim()
  if (proto === 'anthropic') {
    const path = base.toLowerCase().endsWith('/v1') ? '/messages' : '/v1/messages'
    return `${base}${path}${suffix}`
  }
  if (proto === 'gemini' || proto === 'gemini_tts') {
    const versioned = geminiVersionedBase(base)
    return versioned ? `${versioned}/models/{model}:generateContent${suffix}` : ''
  }
  if (proto === 'responses') return `${base}/responses${suffix}`
  if (proto === 'images') return `${base.replace(/\/images\/(?:generations|edits)$/i, '')}/images/generations${suffix}`
  if (proto === 'images_edits') return `${base.replace(/\/images\/(?:generations|edits)$/i, '')}/images/edits${suffix}`
  if (proto === 'tts') return `${base.replace(/\/audio\/speech$/i, '')}/audio/speech${suffix}`
  if (proto === 'embeddings') return `${base}/embeddings${suffix}`
  if (proto === 'rerank') return `${base}/rerank${suffix}`
  if (proto === 'decisions') return base.toLowerCase().endsWith('/decisions') ? `${base}${suffix}` : `${base}/decisions${suffix}`
  if (proto === 'systemone') {
    const lower = base.toLowerCase()
    if (lower.endsWith('/systemone')) return `${base}${suffix}`
    if (/^https?:\/\/(?:[^/]+\.)?volces\.com\/api\/(?:coding\/)?v3$/i.test(base)) {
      return `${base.replace(/\/api\/(?:coding\/)?v3$/i, '/api/v1/systemone')}${suffix}`
    }
    return `${base}/systemone${suffix}`
  }
  return `${base}/chat/completions${suffix}`
}

/* ─── 绑定互斥与归一（与 ui-shared/models-bindings 一致） ────── */

export function activeModelBindings(
  models: ReadonlyArray<{ id?: unknown; enabled?: unknown }>,
  mappings: ReadonlyArray<{ alias?: unknown; target?: unknown; enabled?: unknown }>,
  alias: string,
  target: string,
): Array<{ alias: string; target: string }> {
  return [
    ...models
      .filter(m => m.enabled !== false && sameId(m.id, alias) && !sameId(m.id, target))
      .map(m => ({ alias: String(m.id), target: String(m.id) })),
    ...mappings
      .filter(m => m.enabled !== false && sameId(m.alias, alias) && !sameId(m.target, target) && !exactId(m.alias, m.target))
      .map(m => ({ alias: String(m.alias), target: String(m.target) })),
  ]
}

export function disableOtherModelBindings(
  models: Array<{ id?: unknown; enabled?: unknown }>,
  mappings: Array<{ alias?: unknown; target?: unknown; enabled?: unknown }>,
  alias: string,
  target: string,
): void {
  for (const model of models) {
    if (sameId(model.id, alias) && !(exactId(model.id, alias) && sameId(model.id, target))) model.enabled = false
  }
  for (const mapping of mappings) {
    if (sameId(mapping.alias, alias) && !(exactId(mapping.alias, alias) && sameId(mapping.target, target))) {
      mapping.enabled = false
    }
  }
}

export function normalizeModelBindingStates(
  models: ReadonlyArray<{ id?: unknown; enabled?: unknown }>,
  mappings: Array<{ alias?: unknown; target?: unknown; enabled?: unknown }>,
): void {
  const claimed = new Set(models.filter(m => m.enabled !== false).map(m => norm(m.id)))
  for (const carried of [true, false]) {
    for (const mapping of mappings.filter(m => models.some(item => sameId(item.id, m.target)) === carried)) {
      if (mapping.enabled === false) continue
      const alias = norm(mapping.alias)
      if (claimed.has(alias)) mapping.enabled = false
      else claimed.add(alias)
    }
  }
}

/* ─── 自定义提供商草稿与 buildView（对齐 Web） ─────────────── */

export type DraftModel = {
  id: string
  enabled: boolean
  reasoning: string
  serviceTier?: string
  protocol?: CustomProtocolValue
  imagesEditStyle?: string
  capabilities?: Record<string, number | boolean | string[]>
}

export type DraftMapping = { alias: string; target: string; enabled: boolean; reasoning: string; serviceTier?: string }

export function sparseCapabilities(value: unknown): Record<string, number | boolean | string[]> | undefined {
  if (!value || typeof value !== 'object') return undefined
  const src = value as Record<string, unknown>
  const result: Record<string, number | boolean | string[]> = {}
  const keys = ['maxInputTokens', 'maxOutputTokens', 'supportsToolCall', 'supportsImages', 'supportsVideo', 'supportsReasoning']
  for (const key of keys) {
    const item = src[key]
    if (typeof item === 'boolean') result[key] = item
    else if (typeof item === 'number' && Number.isFinite(item) && item >= 1) result[key] = Math.trunc(item)
  }
  if (Array.isArray(src.reasoningLevels)) {
    result.reasoningLevels = src.reasoningLevels.map(String).filter(Boolean)
  }
  return Object.keys(result).length ? result : undefined
}

export function draftOfCustom(cp: CustomProviderRecord | null | undefined): { models: DraftModel[]; mappings: DraftMapping[] } {
  const models: DraftModel[] = (Array.isArray(cp?.models) ? cp.models : [])
    .map(model => {
      const item = model as CustomProviderModelRecord
      const draft: DraftModel = {
        id: String(item?.id ?? '').trim(),
        enabled: item?.enabled !== false,
        reasoning: typeof item?.reasoning === 'string' ? item.reasoning : '',
      }
      const proto = normalizeCustomProtocol(item?.protocol)
      if (proto) draft.protocol = proto
      const style = normalizeImagesEditStyle(item?.imagesEditStyle)
      if (style) draft.imagesEditStyle = style
      if (item?.serviceTier) draft.serviceTier = item.serviceTier
      draft.capabilities = sparseCapabilities(item?.capabilities)
      return draft
    })
    .filter(m => Boolean(m.id))

  const mappings: DraftMapping[] = (Array.isArray(cp?.mappings) ? cp.mappings : [])
    .map(m => ({
      alias: String(m?.alias ?? '').trim(),
      target: String(m?.target ?? '').trim(),
      enabled: m?.enabled !== false,
      reasoning: typeof m?.reasoning === 'string' ? m.reasoning : '',
      ...(m?.serviceTier ? { serviceTier: m.serviceTier } : {}),
    }))
    .filter(m => Boolean(m.alias && m.target))

  for (const model of models) {
    const legacy = mappings.find(m => exactId(m.alias, model.id) && sameId(m.target, model.id))
    if (!legacy) continue
    model.enabled = model.enabled && legacy.enabled
    model.reasoning = legacy.reasoning || model.reasoning
  }
  const cleaned = mappings.filter(m => !models.some(model => exactId(m.alias, model.id) && sameId(m.target, model.id)))
  normalizeModelBindingStates(models, cleaned)
  return { models, mappings: cleaned }
}

export function buildCustomView(cp: CustomProviderRecord): { models: ManageModel[]; mappings: ManageMapping[] } {
  const providerId = String(cp.id || '')
  const draft = draftOfCustom(cp)
  const name = cp.name || providerId
  const providerProtocol = normalizeCustomProtocol(cp.protocol) || 'chat_completions'
  const rawById = new Map<string, CustomProviderModelRecord>()
  for (const item of Array.isArray(cp.models) ? cp.models : []) {
    const key = norm(item?.id)
    if (key && !rawById.has(key)) rawById.set(key, item)
  }
  const models: ManageModel[] = []
  const mappings: ManageMapping[] = []
  for (const model of draft.models) {
    const raw = rawById.get(norm(model.id))
    const effProtocol = effectiveCustomModelProtocol(cp, model.id, model.protocol)
    const row: ManageModel = {
      id: model.id,
      name: '',
      provider: providerId,
      providerLabel: name,
      source: '',
      kind:
        effProtocol === 'images' || effProtocol === 'images_edits'
          ? 'image'
          : effProtocol === 'embeddings'
            ? 'embedding'
            : effProtocol === 'rerank'
              ? 'rerank'
              : effProtocol === 'tts' || effProtocol === 'gemini_tts'
                ? 'speech'
                : effProtocol === 'decisions' || effProtocol === 'systemone'
                  ? 'decision'
                  : (typeof raw?.kind === 'string' ? raw.kind : undefined),
      supports_image_generation: effProtocol === 'images',
      supports_image_editing: effProtocol === 'images' || effProtocol === 'images_edits',
      supports_embeddings: effProtocol === 'embeddings',
      supports_rerank: effProtocol === 'rerank',
      supports_decisions: effProtocol === 'decisions' || effProtocol === 'systemone',
      enabled: model.enabled,
      aliases: [],
      protocol: model.protocol || '',
      effectiveProtocol: effProtocol,
      providerProtocol,
      imagesEditStyle: model.imagesEditStyle || '',
      effectiveImagesEditStyle: effectiveModelImagesEditStyle(cp, model.imagesEditStyle),
      providerImagesEditStyle: defaultProviderImagesEditStyle(cp),
      capabilities: (raw?.effectiveCapabilities as Record<string, unknown> | undefined) || model.capabilities || {},
      capOverrides: Array.isArray(raw?.capOverrides)
        ? raw.capOverrides
        : Object.keys(model.capabilities || {}),
      capSources: (raw?.capSources as Record<string, unknown> | undefined) || undefined,
      reasoningLevels: (raw?.reasoningLevels as string[] | undefined) || null,
      reasoningDefaultLevel: raw?.reasoningDefaultLevel,
      reasoningFixedLevel: raw?.reasoningFixedLevel,
      reasoningBindingSupported: raw?.reasoningBindingSupported,
      reasoningSource: raw?.reasoningSource,
      modelsDevCanonical: raw?.modelsDevCanonical,
      modelsDevLevelsProvider: raw?.modelsDevLevelsProvider,
      pricing: raw?.pricing ?? null,
    }
    models.push(row)
    mappings.push({
      alias: model.id,
      target: model.id,
      provider: providerId,
      enabled: model.enabled,
      reasoning: model.reasoning,
      isDefault: true,
      dangling: false,
      carried: true,
    })
  }
  for (const mapping of draft.mappings) {
    const row = models.find(m => sameId(m.id, mapping.target))
    mappings.push({
      alias: mapping.alias,
      target: mapping.target,
      provider: providerId,
      enabled: mapping.enabled,
      reasoning: mapping.reasoning,
      isDefault: false,
      dangling: !row,
      carried: Boolean(row),
    })
    if (row) row.aliases = [...(row.aliases || []), mapping.alias]
  }
  return { models, mappings }
}

/* ─── 视图与绑定查询 ───────────────────────────────────────── */

export type Binding = {
  alias: string
  target: string
  provider: string
  enabled: boolean
  isDefault: boolean
  reasoning: string
  ownedBy: string
}

export function bindingsOf(model: ManageModel, mappings: readonly ManageMapping[]): Binding[] {
  const provider = model.provider || ''
  const id = modelRowId(model)
  const unique = new Map<string, ManageMapping>()
  for (const mapping of mappings) {
    if (!sameId(mapping.target, id)) continue
    if (mapping.provider && !sameId(mapping.provider, provider)) continue
    const key = String(mapping.alias ?? '').trim()
    if (!key) continue
    if (!unique.has(key) || mapping.provider) unique.set(key, mapping)
  }
  const idKey = id.trim()
  const defaults = unique.get(idKey)
  unique.delete(idKey)
  const rows: Binding[] = [
    {
      alias: id,
      target: id,
      provider,
      enabled: model.enabled !== false && defaults?.enabled !== false,
      isDefault: true,
      reasoning: defaults?.reasoning || '',
      ownedBy: defaults?.ownedBy || '',
    },
  ]
  for (const m of unique.values()) {
    rows.push({
      alias: String(m.alias || '').trim(),
      target: String(m.target || id),
      provider: m.provider || provider,
      enabled: m.enabled !== false,
      isDefault: Boolean(m.isDefault),
      reasoning: m.reasoning || '',
      ownedBy: m.ownedBy || '',
    })
  }
  return rows
}

export function rowEnabled(model: ManageModel, mappings: readonly ManageMapping[]): boolean {
  return bindingsOf(model, mappings).some(b => b.enabled)
}

export function visibilityOf(model: ManageModel): 'visible' | 'hidden' | 'undeclared' {
  const raw = typeof model.visibility === 'string' ? model.visibility.trim().toLowerCase() : ''
  if (raw === 'hidden') return 'hidden'
  if (raw === 'shown' || raw === 'visible') return 'visible'
  return 'undeclared'
}

export type ScopeData = {
  models: ManageModel[]
  mappings: ManageMapping[]
}

export function scopeData(
  providerId: string,
  manage: ManageView | null,
  customProviders: CustomProviderRecord[],
): ScopeData {
  if (providerId === ALL_CUSTOM) {
    const models: ManageModel[] = []
    const mappings: ManageMapping[] = []
    for (const cp of customProviders) {
      if (!isCustomProviderId(cp.id)) continue
      const v = buildCustomView(cp)
      models.push(...v.models)
      mappings.push(...v.mappings)
    }
    return { models, mappings }
  }
  if (isCustomProviderId(providerId)) {
    const cp = customProviders.find(item => item.id === providerId)
    return cp ? buildCustomView(cp) : { models: [], mappings: [] }
  }
  return { models: manage?.models || [], mappings: manage?.mappings || [] }
}

export function modelMatches(
  model: ManageModel,
  mappings: readonly ManageMapping[],
  opts: {
    keyword: string
    providerId: string
    stateFilter: ModelStateFilter
    visibilityFilter: ModelVisibilityFilter
    sourceFilter: ModelSourceFilter
  },
): boolean {
  const isCustomScope = isCustomProviderId(opts.providerId) || opts.providerId === ALL_CUSTOM
  const enabled = rowEnabled(model, mappings)
  if (opts.stateFilter === 'enabled' && !enabled) return false
  if (opts.stateFilter === 'disabled' && enabled) return false
  if (opts.stateFilter === 'mapped' && !(model.aliases || []).length) return false
  if (!isCustomScope) {
    const visibility = visibilityOf(model)
    if (opts.visibilityFilter === 'visible' && visibility === 'hidden') return false
    if (opts.visibilityFilter === 'hidden' && visibility !== 'hidden') return false
    if (opts.visibilityFilter === 'undeclared' && visibility !== 'undeclared') return false
    if (opts.sourceFilter === 'remote' && model.source !== 'remote') return false
    if (opts.sourceFilter === 'builtin' && model.source !== 'builtin') return false
    if (opts.sourceFilter === 'manual' && model.source !== 'manual' && !(!model.source && isCustomProviderId(model.provider))) return false
  }
  if (opts.providerId !== 'all' && opts.providerId !== ALL_CUSTOM && (model.provider || '') !== opts.providerId) return false
  const q = opts.keyword.trim().toLowerCase()
  if (!q) return true
  const hay = [model.id, model.name, ...(model.aliases || [])].join(' ').toLowerCase()
  return hay.includes(q)
}

export function creditRateOf(model: ManageModel): { rate: number | null; text: string; isFree: boolean } {
  const p = model.pricing as ({ creditRate?: number | null } & Record<string, unknown>) | null | undefined
  let rate: number | null = null
  if (typeof p?.creditRate === 'number' && Number.isFinite(p.creditRate) && p.creditRate >= 0) {
    rate = p.creditRate
  } else {
    const match = /x\s*([\d.]+)/i.exec(String(model.credits || ''))
    if (match) {
      const value = Number(match[1])
      if (Number.isFinite(value) && value >= 0) rate = value
    }
  }
  if (rate === null) return { rate: null, text: '', isFree: false }
  if (rate === 0) return { rate: 0, text: '限免', isFree: true }
  return { rate, text: `${Number(rate.toFixed(3))}×`, isFree: false }
}

function inputPriceUsd(model: ManageModel, fxRate: number): number | null {
  const p = model.pricing
  if (p?.costMode === 'credit') return null
  const eff = p?.effective || p?.base
  if (!p?.priced || !eff || typeof eff.input !== 'number' || !Number.isFinite(eff.input)) return null
  const cur = eff.currency || p.currency || 'usd'
  return cur === 'cny' && fxRate > 0 ? eff.input / fxRate : eff.input
}

export function sortModels(
  list: ManageModel[],
  mappings: readonly ManageMapping[],
  sort: ModelSort,
  fxRate: number,
): ManageModel[] {
  const out = [...list]
  const byEnabled = (a: ManageModel, b: ManageModel) => Number(rowEnabled(b, mappings)) - Number(rowEnabled(a, mappings))
  out.sort((a, b) => {
    if (sort === 'default') return byEnabled(a, b)
    const base = byEnabled(a, b)
    if (sort === 'rate-asc' || sort === 'rate-desc') {
      const ra = creditRateOf(a).rate
      const rb = creditRateOf(b).rate
      if (ra === null && rb === null) return base
      if (ra === null) return 1
      if (rb === null) return -1
      if (ra !== rb) return sort === 'rate-asc' ? ra - rb : rb - ra
      return base
    }
    const pa = inputPriceUsd(a, fxRate)
    const pb = inputPriceUsd(b, fxRate)
    if (pa === null && pb === null) return base
    if (pa === null) return 1
    if (pb === null) return -1
    if (pa !== pb) return sort === 'price-asc' ? pa - pb : pb - pa
    return base
  })
  return out
}

export function isNonChatModel(model: ManageModel): boolean {
  if (
    model.kind === 'image'
    || model.supports_image_generation === true
    || model.supports_image_editing === true
    || model.kind === 'embedding'
    || model.supports_embeddings === true
    || model.kind === 'rerank'
    || model.supports_rerank === true
    || model.kind === 'decision'
    || model.supports_decisions === true
    || model.kind === 'speech'
    || model.kind === 'transcription'
  ) return true
  const proto = String(model.effectiveProtocol || model.protocol || '').toLowerCase()
  return ['images', 'images_edits', 'images_generations', 'embeddings', 'rerank', 'decisions', 'systemone', 'tts', 'gemini_tts', 'transcription'].includes(proto)
}

export function protocolShortLabel(model: ManageModel): string {
  const p = String(model.effectiveProtocol || model.protocol || '').toLowerCase()
  switch (p) {
    case 'chat_completions': return 'Chat'
    case 'responses': return 'Responses'
    case 'anthropic': return 'Anthropic'
    case 'gemini': return 'Gemini'
    case 'images': return '生图'
    case 'images_edits': return '改图'
    case 'embeddings': return '嵌入'
    case 'rerank': return '重排'
    case 'decisions': return '决策'
    case 'systemone': return 'System One'
    case 'tts':
    case 'gemini_tts': return '语音'
    case 'transcription': return '转写'
    default:
      if (model.kind === 'image') return '生图'
      if (model.kind === 'embedding') return '嵌入'
      if (model.kind === 'rerank') return '重排'
      if (model.kind === 'decision') return '决策'
      if (model.kind === 'speech') return '语音'
      if (model.kind === 'transcription') return '转写'
      return 'Chat'
  }
}

/* ─── 能力位与思考档位 ─────────────────────────────────────── */

export const CAPABILITY_KEYS = ['maxInputTokens', 'maxOutputTokens', 'supportsToolCall', 'supportsImages', 'supportsVideo', 'supportsReasoning'] as const
export type CapabilityKey = (typeof CAPABILITY_KEYS)[number]

export const CAPABILITY_LABELS: Record<CapabilityKey, string> = {
  maxInputTokens: '上下文窗口',
  maxOutputTokens: '最大输出 Token',
  supportsToolCall: '工具调用',
  supportsImages: '图片识别',
  supportsVideo: '视频识别',
  supportsReasoning: '支持思考',
}

export const BOOLEAN_CAP_KEYS: CapabilityKey[] = ['supportsToolCall', 'supportsImages', 'supportsVideo', 'supportsReasoning']
export const STANDARD_REASONING_LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export const FALLBACK_REASONING_LEVELS = ['off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

export function capsOf(model: ManageModel): Record<string, unknown> {
  return model.capabilities && typeof model.capabilities === 'object' ? model.capabilities : {}
}

export function overridesOf(model: ManageModel): string[] {
  return Array.isArray(model.capOverrides) ? model.capOverrides.filter((x): x is string => typeof x === 'string') : []
}

export function formatTokens(value: unknown): string {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return '—'
  const trim = (v: number) => v.toFixed(1).replace(/\.0$/, '')
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}M`
  if (n >= 1000) return `${trim(n / 1000)}K`
  return String(Math.round(n))
}

export function applyCustomBindingPatch(
  draft: { models: DraftModel[]; mappings: DraftMapping[] },
  alias: string,
  target: string,
  patch: { enabled?: boolean; reasoning?: string; create?: boolean },
): void {
  const cleanAlias = alias.trim()
  const cleanTarget = target.trim()
  const targetModel = draft.models.find(item => sameId(item.id, cleanTarget))
  const canonicalTarget = targetModel ? targetModel.id : cleanTarget
  const isDefault = exactId(cleanAlias, canonicalTarget)
  const existing = draft.mappings.find(m => exactId(m.alias, cleanAlias) && sameId(m.target, canonicalTarget))
  if (patch.create && (isDefault || existing)) {
    throw new Error(`模型 ID「${cleanAlias}」已绑定到此上游模型，请直接使用已有绑定`)
  }
  if (!existing && patch.create === false && !isDefault) {
    throw new Error(`映射「${cleanAlias} → ${canonicalTarget}」不存在`)
  }
  if (isDefault) {
    if (!targetModel) throw new Error(`该提供商的清单里没有模型「${cleanTarget}」`)
    if (patch.enabled === true) disableOtherModelBindings(draft.models, draft.mappings, cleanAlias, canonicalTarget)
    if (patch.enabled !== undefined) targetModel.enabled = patch.enabled
    if (patch.reasoning !== undefined) targetModel.reasoning = String(patch.reasoning ?? '')
    return
  }
  if (existing) {
    if (patch.enabled === true) disableOtherModelBindings(draft.models, draft.mappings, cleanAlias, canonicalTarget)
    if (patch.enabled !== undefined) existing.enabled = patch.enabled
    if (patch.reasoning !== undefined) existing.reasoning = String(patch.reasoning ?? '')
    return
  }
  if (patch.enabled === false) throw new Error(`映射「${cleanAlias} → ${canonicalTarget}」不存在`)
  if (!targetModel) throw new Error(`该提供商的清单里没有模型「${cleanTarget}」`)
  if (activeModelBindings(draft.models, draft.mappings, cleanAlias, canonicalTarget).length) {
    throw new Error(`模型 ID「${cleanAlias}」在该提供商已有启用绑定，请先关闭它再添加`)
  }
  disableOtherModelBindings(draft.models, draft.mappings, cleanAlias, canonicalTarget)
  draft.mappings.push({
    alias: cleanAlias,
    target: canonicalTarget,
    enabled: patch.enabled ?? true,
    reasoning: String(patch.reasoning ?? ''),
  })
}

export function reasoningCandidates(model: ManageModel, viewLevels?: string[]): string[] {
  if (model.reasoningBindingSupported === false) return []
  if (Array.isArray(model.reasoningLevels)) {
    if (model.reasoningLevels.length === 0) return []
    const filterOff = model.reasoningBindingSupported === true
    return model.reasoningLevels.filter(l => !filterOff || !['off', 'none'].includes(l))
  }
  if (viewLevels && viewLevels.length) return viewLevels
  return [...FALLBACK_REASONING_LEVELS]
}
