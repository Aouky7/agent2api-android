import { useSyncExternalStore } from 'react'
import {
  terminateModelTest,
  testModelOnline,
  type FingerprintAnalysis,
  type ManageModel,
  type ModelTestResponse,
  type SavedFingerprintRecord,
} from '../../core/api'
import { modelApiKeyAllowsTest } from '../../../../ui-shared/model-api-key'
import { t } from '../../core/i18n'
import { ensureFingerprintBankReady, makeTestId, runFingerprintProbe } from './fingerprint-runner'
import { isNonChatModel, modelRowId } from './model-domain'
import {
  defaultPromptForProtocol,
  defaultProtocolForModel,
  pickApiKeyFor,
  setLastConnTest,
  type TestProtocol,
} from './model-test-utils'
import type { ModelApiKey } from '../../../../ui-shared/model-api-key'

export type TaskMode = 'connectivity' | 'fingerprint'
export type TaskStatus = 'running' | 'done'
export type TaskOutcome = 'ok' | 'warn' | 'fail' | 'neutral'

export type SingleTaskParams = {
  protocol?: TestProtocol
  accountId?: string
  apiKey?: string
  prompt?: string
  systemPrompt?: string
  reasoning?: string
  stream?: boolean
  timeoutSecs?: number
  imageSize?: string
  refImages?: string[]
  rounds?: number
  referenceModel?: string | null
}

export type BatchRowState = {
  status: 'queued' | 'running' | 'ok' | 'fail' | 'skipped' | 'done'
  round?: number
  totalRounds?: number
  durationMs?: number
  verdict?: string
  topModel?: string
  probability?: number | null
  detail?: string
}

export type TestTask = {
  id: string
  kind: 'single' | 'batch'
  mode: TaskMode
  provider: string
  model: ManageModel
  models?: ManageModel[]
  status: TaskStatus
  outcome: TaskOutcome
  cancelled?: boolean
  minimized: boolean
  startedAt: number
  finishedAt?: number
  progressLabel: string
  doneCount: number
  totalCount: number
  params?: SingleTaskParams
  concurrency?: number
  result?: ModelTestResponse | null
  analysis?: FingerprintAnalysis | null
  rounds?: Array<{ text: string; expected_count: number }>
  record?: SavedFingerprintRecord | null
  error?: string
  rows?: Record<string, BatchRowState>
}

export const MAX_CONCURRENT_SINGLE_TASKS = 5
export const MAX_CONCURRENT_BATCH_TASKS = 1

let tasks: TestTask[] = []
let snapshot: { tasks: TestTask[] } = { tasks }
let taskSeq = 1

const controllers = new Map<string, AbortController>()
const cancelFlags = new Map<string, boolean>()
const activeTestIds = new Map<string, Set<string>>()

const listeners = new Set<() => void>()
const fpSavedListeners = new Set<(rec: SavedFingerprintRecord) => void>()

function publish(): void {
  snapshot = { tasks: [...tasks] }
  for (const fn of listeners) fn()
}

function updateTask(id: string, patch: Partial<TestTask>): void {
  const idx = tasks.findIndex(item => item.id === id)
  if (idx < 0) return
  tasks = [...tasks.slice(0, idx), { ...tasks[idx], ...patch }, ...tasks.slice(idx + 1)]
  publish()
}

function patchBatchRow(id: string, key: string, patch: Partial<BatchRowState>, bumpDone = false): void {
  const task = tasks.find(item => item.id === id)
  if (!task || !task.rows) return
  const prevRow = task.rows[key] || { status: 'queued' as const }
  const rows = { ...task.rows, [key]: { ...prevRow, ...patch } }
  updateTask(id, {
    rows,
    ...(bumpDone ? { doneCount: Math.min(task.totalCount, task.doneCount + 1) } : {}),
  })
}

export function subscribeTasks(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getTasksSnapshot(): { tasks: TestTask[] } {
  return snapshot
}

export function useTasksSnapshot(): { tasks: TestTask[] } {
  return useSyncExternalStore(subscribeTasks, getTasksSnapshot, getTasksSnapshot)
}

export function subscribeFingerprintSaved(listener: (rec: SavedFingerprintRecord) => void): () => void {
  fpSavedListeners.add(listener)
  return () => { fpSavedListeners.delete(listener) }
}

export function getTask(id?: string | null): TestTask | undefined {
  if (!id) return undefined
  return tasks.find(item => item.id === id)
}

export function findRunningSingleTaskForModel(provider: string, modelId: string, mode?: TaskMode): TestTask | undefined {
  return tasks.find(item =>
    item.kind === 'single' && item.status === 'running'
    && item.provider === provider && modelRowId(item.model) === modelId
    && (mode ? item.mode === mode : true))
}

export function findRunningBatchTask(): TestTask | undefined {
  return tasks.find(item => item.kind === 'batch' && item.status === 'running')
}

export function focusTask(id: string): void {
  updateTask(id, { minimized: false })
}

export function minimizeTask(id: string): void {
  updateTask(id, { minimized: true })
}

export function abortTask(id: string): void {
  cancelFlags.set(id, true)
  controllers.get(id)?.abort()
  const ids = activeTestIds.get(id)
  if (ids) {
    for (const testId of ids) void terminateModelTest(testId).catch(() => {})
    ids.clear()
  }
}

export function removeTask(id: string): void {
  const task = getTask(id)
  if (task?.status === 'running') abortTask(id)
  tasks = tasks.filter(item => item.id !== id)
  publish()
}

export function clearTaskRecord(id: string): void {
  updateTask(id, { record: null })
}

export function clearCompletedTasks(): void {
  tasks = tasks.filter(item => item.status === 'running')
  publish()
}

function cleanupRuntime(id: string): void {
  controllers.delete(id)
  cancelFlags.delete(id)
  activeTestIds.delete(id)
}

function finish(id: string, patch: Partial<TestTask>): void {
  const cur = getTask(id)
  if (!cur || cur.status !== 'running') {
    cleanupRuntime(id)
    return
  }
  const cancelled = Boolean(patch.cancelled || cancelFlags.get(id))
  finishCleanup(id, {
    ...patch,
    status: 'done',
    finishedAt: Date.now(),
    cancelled,
    outcome: patch.outcome || (cancelled ? 'neutral' : cur.outcome),
  })
}

function finishCleanup(id: string, patch: Partial<TestTask>): void {
  cleanupRuntime(id)
  updateTask(id, patch)
}

/* ─── 启动单模型测试任务 ───────────────────────────────────── */

export function startSingleTask(input: {
  model: ManageModel
  mode: TaskMode
  params: SingleTaskParams
}): string | null {
  const runningCount = tasks.filter(item => item.kind === 'single' && item.status === 'running').length
  if (runningCount >= MAX_CONCURRENT_SINGLE_TASKS) return null

  const id = `st-${Date.now()}-${taskSeq++}`
  const m = input.model
  const provider = m.provider || ''
  const modelId = modelRowId(m)
  const p = input.params

  const task: TestTask = {
    id,
    kind: 'single',
    mode: input.mode,
    provider,
    model: m,
    status: 'running',
    outcome: 'ok',
    minimized: false,
    startedAt: Date.now(),
    progressLabel: input.mode === 'connectivity' ? t('正在发送测试请求…') : t('正在准备参考指纹库…'),
    doneCount: 0,
    totalCount: input.mode === 'connectivity' ? 1 : (p.rounds || 3),
    params: p,
  }
  tasks = [task, ...tasks]
  publish()

  const ac = new AbortController()
  controllers.set(id, ac)
  cancelFlags.set(id, false)
  const testIds = new Set<string>()
  activeTestIds.set(id, testIds)

  if (input.mode === 'connectivity') {
    const proto: TestProtocol = p.protocol || defaultProtocolForModel(m)
    const isImageProto = proto === 'images_generations' || proto === 'images_edits'
    const stream = isImageProto || ['embeddings', 'rerank', 'decisions', 'systemone'].includes(proto) ? false : (p.stream !== false)
    void (async () => {
      try {
        const timeoutSecs = Math.max(10, Math.min(600, Number(p.timeoutSecs) || 180))
        const testId = makeTestId()
        testIds.add(testId)
        const res = await testModelOnline(
          {
            provider,
            model: modelId,
            ...(p.accountId ? { account_id: p.accountId } : {}),
            prompt: (p.prompt || '').trim() || defaultPromptForProtocol(proto),
            ...((p.systemPrompt || '').trim() ? { system_prompt: p.systemPrompt!.trim() } : {}),
            ...((p.reasoning || '').trim() ? { reasoning: p.reasoning!.trim() } : {}),
            stream,
            protocol: proto,
            timeout_secs: timeoutSecs,
            test_id: testId,
            ...(isImageProto && p.imageSize ? { size: p.imageSize } : {}),
            ...(proto === 'images_edits' && p.refImages?.length ? { images: p.refImages } : {}),
          },
          ac.signal,
          p.apiKey || undefined,
        )
        testIds.delete(testId)
        const status = Number(res.status) || 0
        const ok = !res.error && res.success !== false && (status === 0 || (status >= 200 && status < 300))
        const durationMs = Number(res.duration_ms || res.durationMs) || undefined
        setLastConnTest(provider, modelId, ok
          ? { state: 'ok', durationMs, at: Date.now() }
          : { state: 'fail', status: status || undefined, error: res.error || '', at: Date.now() })
        finish(id, {
          result: res,
          outcome: ok ? 'ok' : 'fail',
          doneCount: 1,
          progressLabel: ok ? t('测试成功') : t('测试失败'),
          ...(ok ? {} : { error: res.error || `HTTP ${status || 0}` }),
        })
      } catch (err) {
        if (cancelFlags.get(id) || ac.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          setLastConnTest(provider, modelId, { state: 'fail', error: '已中止', at: Date.now() })
          finish(id, { cancelled: true, outcome: 'neutral', error: t('已手动中止测试'), progressLabel: t('已中止') })
        } else {
          const msg = err instanceof Error ? err.message : '请求失败'
          setLastConnTest(provider, modelId, { state: 'fail', error: msg, at: Date.now() })
          finish(id, { outcome: 'fail', error: msg, progressLabel: t('测试失败'), result: { error: msg, ok: false } })
        }
      }
    })()
  } else {
    void (async () => {
      try {
        const bank = await ensureFingerprintBankReady()
        if (!bank.ready) throw new Error(bank.error || t('参考指纹库未就绪，请先在指纹页点击「检查更新」'))
        updateTask(id, { progressLabel: t('参考库就绪，正在发送探针…') })
        const out = await runFingerprintProbe({
          provider,
          model: modelId,
          rounds: p.rounds || 3,
          referenceModel: p.referenceModel ?? null,
          accountId: p.accountId || undefined,
          apiKey: p.apiKey || undefined,
          signal: ac.signal,
          isCancelled: () => Boolean(cancelFlags.get(id)),
          registerTestId: tid => {
            testIds.add(tid)
          },
          onProgress: (done, total, phase) => {
            if (getTask(id)?.status === 'running') {
              updateTask(id, { doneCount: done, totalCount: total, progressLabel: `${phase}（${Math.min(done, total)}/${total}）` })
            }
          },
        })
        if (out.record) {
          for (const fn of fpSavedListeners) fn(out.record)
        }
        const v = out.analysis.verdict
        const outcome: TaskOutcome = v === 'match' || v === 'blind' ? 'ok' : 'warn'
        finish(id, {
          analysis: out.analysis,
          rounds: out.rounds,
          record: out.record || null,
          outcome,
          doneCount: out.rounds.length,
          totalCount: Math.max(out.rounds.length, task.totalCount),
          progressLabel: outcome === 'ok' ? t('指纹检测完成') : t('指纹检测有异常'),
        })
      } catch (err) {
        if (cancelFlags.get(id) || ac.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          finish(id, { cancelled: true, outcome: 'neutral', error: t('已取消本次指纹检测'), progressLabel: t('已中止') })
        } else {
          finish(id, {
            outcome: 'fail',
            error: err instanceof Error ? err.message : t('指纹检测失败'),
            progressLabel: t('指纹检测失败'),
          })
        }
      }
    })()
  }
  return id
}

/* ─── 启动批量测试任务 ─────────────────────────────────────── */

export function startBatchTask(input: {
  models: ManageModel[]
  mode: TaskMode
  concurrency: number
  keys: ModelApiKey[]
  reasoning?: string
}): string | null {
  const runningBatch = tasks.some(item => item.kind === 'batch' && item.status === 'running')
  if (runningBatch) return null

  const id = `bt-${Date.now()}-${taskSeq++}`
  const rows: Record<string, BatchRowState> = {}
  for (const m of input.models) {
    const skip = input.mode === 'fingerprint' && isNonChatModel(m)
    const key = `${m.provider || ''}\u0001${modelRowId(m)}`
    rows[key] = skip ? { status: 'skipped', detail: t('非对话模型不支持指纹检测') } : { status: 'queued' }
  }
  const skippedCount = Object.values(rows).filter(r => r.status === 'skipped').length
  const task: TestTask = {
    id,
    kind: 'batch',
    mode: input.mode,
    provider: '',
    model: input.models[0] || { id: '' },
    models: input.models,
    status: 'running',
    outcome: 'ok',
    minimized: false,
    startedAt: Date.now(),
    progressLabel: '',
    doneCount: skippedCount,
    totalCount: input.models.length,
    rows,
    concurrency: input.concurrency,
  }
  tasks = [task, ...tasks]
  publish()

  const ac = new AbortController()
  controllers.set(id, ac)
  cancelFlags.set(id, false)
  const testIds = new Set<string>()
  activeTestIds.set(id, testIds)
  const concurrency = Math.max(1, Math.min(5, input.concurrency || 3))
  const keys = input.keys

  void (async () => {
    try {
      let bankOk = true
      if (input.mode === 'fingerprint') {
        updateTask(id, { progressLabel: t('正在准备参考指纹库…') })
        const bank = await ensureFingerprintBankReady()
        if (!bank.ready) {
          for (const m of input.models) {
            const key = `${m.provider || ''}\u0001${modelRowId(m)}`
            if (rows[key]?.status !== 'skipped') {
              patchBatchRow(id, key, { status: 'fail', detail: bank.error || t('参考指纹库未就绪') }, true)
            }
          }
          bankOk = false
        }
      }

      if (bankOk) {
        const queue = input.models.filter(m => !(input.mode === 'fingerprint' && isNonChatModel(m)))
        let cursor = 0
        const workers = Array.from({ length: concurrency }, async () => {
          while (cursor < queue.length) {
            if (cancelFlags.get(id) || ac.signal.aborted) return
            const item = queue[cursor++]
            const key = `${item.provider || ''}\u0001${modelRowId(item)}`
            const pid = item.provider || ''
            const mid = modelRowId(item)
            const apiKey = pickKeyForBatch(keys, pid, mid)
            if (apiKey) {
              const matched = keys.find(k => k.key === apiKey)
              if (matched && !modelApiKeyAllowsTest(matched, mid, pid)) {
                patchBatchRow(id, key, { status: 'fail', detail: t('网关 Key 不包含该模型/提供商权限') }, true)
                continue
              }
            }
            if (input.mode === 'connectivity') {
              patchBatchRow(id, key, { status: 'running' })
              setLastConnTest(pid, mid, { state: 'testing', at: Date.now() })
              const proto = defaultProtocolForModel(item)
              const testId = makeTestId()
              testIds.add(testId)
              try {
                const res = await testModelOnline(
                  {
                    provider: pid,
                    model: mid,
                    prompt: defaultPromptForProtocol(proto),
                    protocol: proto,
                    stream: false,
                    timeout_secs: 90,
                    test_id: testId,
                  },
                  ac.signal,
                  apiKey || undefined,
                )
                testIds.delete(testId)
                if (cancelFlags.get(id)) return
                const st = Number(res.status) || 0
                const ok = !res.error && res.success !== false && (st === 0 || (st >= 200 && st < 300))
                patchBatchRow(id, key, {
                  status: ok ? 'ok' : 'fail',
                  durationMs: Number(res.duration_ms || res.durationMs) || undefined,
                  detail: ok ? (res.reply || '').slice(0, 60) : (res.error || `HTTP ${st}`).slice(0, 100),
                }, true)
                setLastConnTest(pid, mid, ok
                  ? { state: 'ok', durationMs: Number(res.duration_ms || res.durationMs) || undefined, at: Date.now() }
                  : { state: 'fail', status: st || undefined, error: res.error || '', at: Date.now() })
              } catch (err) {
                testIds.delete(testId)
                if (cancelFlags.get(id) || ac.signal.aborted) return
                const msg = err instanceof Error ? err.message : '请求失败'
                patchBatchRow(id, key, { status: 'fail', detail: msg.slice(0, 120) }, true)
                setLastConnTest(pid, mid, { state: 'fail', error: msg, at: Date.now() })
              }
            } else {
              patchBatchRow(id, key, { status: 'running', round: 0, totalRounds: 3 })
              try {
                const out = await runFingerprintProbe({
                  provider: pid,
                  model: mid,
                  rounds: 3,
                  referenceModel: null,
                  apiKey: apiKey || undefined,
                  signal: ac.signal,
                  isCancelled: () => Boolean(cancelFlags.get(id)),
                  registerTestId: tid => testIds.add(tid),
                  onProgress: (done, total) => {
                    if (!cancelFlags.get(id)) patchBatchRow(id, key, { round: done, totalRounds: total })
                  },
                })
                if (cancelFlags.get(id)) return
                if (out.record) for (const fn of fpSavedListeners) fn(out.record)
                patchBatchRow(id, key, {
                  status: 'done',
                  verdict: out.analysis.verdict,
                  topModel: out.analysis.prediction_name || out.analysis.prediction,
                  probability: out.analysis.probability,
                  detail: out.analysis.summary,
                }, true)
              } catch (err) {
                if (cancelFlags.get(id) || ac.signal.aborted) return
                patchBatchRow(id, key, { status: 'fail', detail: err instanceof Error ? err.message.slice(0, 140) : '检测失败' }, true)
              }
            }
            if (!cancelFlags.get(id)) {
              const cur = getTask(id)
              if (cur) updateTask(id, { progressLabel: t('批量{mode}进行中', { mode: input.mode === 'fingerprint' ? t('指纹') : t('测试') }) })
            }
          }
        })
        await Promise.all(workers)
      }

      if (cancelFlags.get(id)) {
        finish(id, { cancelled: true, outcome: 'neutral', progressLabel: t('已停止') })
        return
      }
      const allRows = Object.values(getTask(id)?.rows || {})
      const fails = allRows.filter(r => r.status === 'fail').length
      const skipped = allRows.filter(r => r.status === 'skipped').length
      const okCount = allRows.filter(r => r.status === 'ok' || r.status === 'done').length
      const outcome: TaskOutcome = fails === 0 ? 'ok' : (okCount > 0 ? 'warn' : 'fail')
      finish(id, { outcome, progressLabel: t('批量测试完成') + (skipped ? `（跳过 ${skipped}）` : '') })
    } catch (err) {
      finish(id, { outcome: 'fail', error: err instanceof Error ? err.message : t('批量测试失败') })
    }
  })()
  return id
}

function pickKeyForBatch(keys: ModelApiKey[], provider: string, model: string): string {
  return pickApiKeyFor(keys, provider, model)
}

/* ─── 胶囊与弹窗共用的展示文案 ─────────────────────────────── */

export function taskProgressSummary(task: TestTask): { done: number; total: number; unit: 'round' | 'item' } {
  if (task.kind === 'batch') return { done: task.doneCount, total: task.totalCount, unit: 'item' }
  return { done: task.doneCount, total: task.totalCount, unit: task.mode === 'fingerprint' ? 'round' : 'item' }
}

export function taskStatusLabel(task: TestTask): string {
  const progress = taskProgressSummary(task)
  if (task.status === 'running') {
    if (task.kind === 'batch') {
      return task.mode === 'fingerprint'
        ? `批量指纹 ${progress.done}/${progress.total}`
        : `批量测试 ${progress.done}/${progress.total}`
    }
    if (task.mode === 'fingerprint') {
      return progress.total > 0 ? `指纹 ${progress.done}/${progress.total}轮` : '指纹检测中'
    }
    return '模型测试中'
  }
  if (task.cancelled || task.outcome === 'neutral') return task.kind === 'batch' ? '批量测试已中止' : '测试已中止'
  if (task.kind === 'batch') {
    return task.outcome === 'fail' ? '批量测试失败' : task.outcome === 'warn' ? '批量测试有异常' : '批量测试完成'
  }
  if (task.mode === 'fingerprint') {
    return task.outcome === 'fail' ? '指纹检测失败' : task.outcome === 'warn' ? '指纹有异常' : '指纹检测完成'
  }
  return task.outcome === 'fail' ? '模型测试失败' : task.outcome === 'warn' ? '测试部分失败' : '模型测试完成'
}

export function formatElapsed(startedAt: number, endAt: number): string {
  const secs = Math.max(1, Math.round((endAt - startedAt) / 1000))
  if (secs < 60) return `${secs}s`
  const mins = Math.floor(secs / 60)
  const rem = secs % 60
  return `${mins}m${rem < 10 ? '0' : ''}${rem}s`
}
