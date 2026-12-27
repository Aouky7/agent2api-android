import {
  analyzeFingerprint,
  fetchFingerprintStatus,
  generateFingerprintChallenges,
  refreshFingerprintBank,
  saveFingerprintRecord,
  testModelOnline,
  type FingerprintAnalysis,
  type SavedFingerprintRecord,
} from '../../core/api'

export const PERSISTABLE_VERDICTS = new Set([
  'match', 'mismatch', 'drift', 'blind', 'not_model', 'unscorable',
])

export function makeTestId(): string {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  } catch { /* ignore */ }
  return `fp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export async function ensureFingerprintBankReady(): Promise<{ ready: boolean; builtAt: string; error?: string }> {
  try {
    const res = await fetchFingerprintStatus()
    let status = res?.status
    if (status && !status.ready) {
      const refreshed = await refreshFingerprintBank()
      status = refreshed?.status || status
    }
    return { ready: Boolean(status?.ready), builtAt: status?.built_at || '', error: status?.error || undefined }
  } catch (err) {
    return { ready: false, builtAt: '', error: err instanceof Error ? err.message : '参考指纹库不可用' }
  }
}

export async function runFingerprintProbe(opts: {
  provider: string
  model: string
  rounds?: number
  referenceModel?: string | null
  accountId?: string
  apiKey?: string
  signal?: AbortSignal
  isCancelled?: () => boolean
  registerTestId?: (id: string) => void
  onProgress?: (doneRounds: number, totalRounds: number, phase: string) => void
}): Promise<{ analysis: FingerprintAnalysis; record?: SavedFingerprintRecord; rounds: Array<{ text: string; expected_count: number }> }> {
  const totalRounds = Math.min(3, Math.max(1, opts.rounds || 3))
  opts.onProgress?.(0, totalRounds, '正在生成探针…')
  const gen = await generateFingerprintChallenges(totalRounds)
  const challenges = Array.isArray(gen?.challenges) ? gen.challenges.slice(0, totalRounds) : []
  if (!challenges.length) throw new Error('指纹服务未返回探针题目')

  const outputs: Array<{ text: string; expected_count: number }> = []
  let firstError = ''
  let firstStatus = 0
  for (let i = 0; i < challenges.length; i++) {
    if (opts.signal?.aborted || opts.isCancelled?.()) throw new DOMException('已取消', 'AbortError')
    const ch = challenges[i]
    opts.onProgress?.(i, challenges.length, `正在发送第 ${i + 1}/${challenges.length} 轮探针…`)
    const testId = makeTestId()
    opts.registerTestId?.(testId)
    try {
      const res = await testModelOnline(
        {
          provider: opts.provider,
          model: opts.model,
          ...(opts.accountId ? { account_id: opts.accountId } : {}),
          prompt: ch.prompt,
          system_prompt: '',
          stream: false,
          timeout_secs: 120,
          test_id: testId,
        },
        opts.signal,
        opts.apiKey,
      )
      const status = Number(res?.status) || 0
      const text = String(res?.reply || '').trim()
      const errText = res?.error || ''
      if (errText && status < 200) firstStatus = firstStatus || status
      if (errText) {
        if (!firstError) firstError = errText
      } else if (status && (status < 200 || status >= 300)) {
        firstStatus = firstStatus || status
        if (!firstError) firstError = `HTTP ${status}`
      }
      outputs.push({ text, expected_count: ch.expected_count })
      if ([401, 403, 404, 429].includes(status)) break
    } catch (err) {
      if (opts.signal?.aborted || opts.isCancelled?.()) throw err
      const msg = err instanceof Error ? err.message : '探针请求失败'
      if (!firstError) firstError = msg
      outputs.push({ text: '', expected_count: ch.expected_count })
    }
  }

  if (!outputs.some(o => o.text.trim().length > 0)) {
    throw new Error(firstError ? `所有探针轮次均未返回有效正文（${firstStatus ? `HTTP ${firstStatus} · ` : ''}${firstError.slice(0, 160)}）` : '所有探针轮次均未返回有效正文')
  }

  opts.onProgress?.(challenges.length, challenges.length, '探针返回完毕，正在本地比对指纹库…')
  const analyzed = await analyzeFingerprint({
    outputs,
    reference_model: opts.referenceModel ?? null,
  })
  const analysis = analyzed?.analysis
  if (!analysis) throw new Error('指纹评分返回为空')

  let record: SavedFingerprintRecord | undefined
  if (PERSISTABLE_VERDICTS.has(analysis.verdict)) {
    record = {
      provider: opts.provider,
      model: opts.model,
      verdict: analysis.verdict,
      top_model: analysis.prediction_name || analysis.prediction,
      probability: analysis.probability ?? null,
      summary: analysis.summary || '',
      reference_model: analysis.reference_model ?? opts.referenceModel ?? null,
      bank_built_at: analysis.bank_built_at || analyzed.status?.built_at || '',
      updated_at_ms: Date.now(),
    }
    try {
      await saveFingerprintRecord(record)
    } catch { /* 保存失败不影响本次分析结果展示 */ }
  }
  return { analysis, record, rounds: outputs }
}

export function fingerprintVerdictMeta(verdict?: string): {
  label: string
  tone: 'success' | 'danger' | 'warning' | 'primary' | 'neutral'
} {
  switch (verdict) {
    case 'match': return { label: '指纹一致', tone: 'success' }
    case 'mismatch': return { label: '疑似替换', tone: 'danger' }
    case 'drift': return { label: '存在漂移', tone: 'warning' }
    case 'blind': return { label: '盲测完成', tone: 'primary' }
    case 'not_model': return { label: '疑似非模型', tone: 'warning' }
    case 'unscorable': return { label: '暂不可评分', tone: 'neutral' }
    default: return { label: '检测失败', tone: 'danger' }
  }
}
