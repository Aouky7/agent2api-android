import { useEffect, useMemo, useRef, useState } from 'react'
import {
  terminateModelTest,
  testModelOnline,
  type ManageModel,
  type SavedFingerprintRecord,
} from '../../core/api'
import { modelApiKeyAllowsTest, modelApiKeyLabel } from '../../../../ui-shared/model-api-key'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import { CommonCard, ConnectedButtonGroup, SectionHeader } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import { ensureFingerprintBankReady, fingerprintVerdictMeta, makeTestId, runFingerprintProbe } from './fingerprint-runner'
import {
  bindingsOf,
  CUSTOM_MODEL_PROTOCOLS,
  isCustomProviderId,
  isNonChatModel,
  modelRowId,
  reasoningCandidates,
  sameId,
} from './model-domain'
import { defaultPromptForProtocol, defaultProtocolForModel, pickApiKeyFor, setLastConnTest, useModelApiKeys } from './model-test-utils'
import type { useModelMutations } from './useModelMutations'
import { AppModal, ConfirmSheet, InlinePicker, ReasoningLevelEditor } from './shared'

export type BatchTarget = {
  model: ManageModel
  bindings: ReturnType<typeof bindingsOf>
}

/** 检查所选模型之间是否有「同一提供商 × 同一对外 alias」的不同上游绑定（防止互相顶掉）。 */
export function sharedAliasConflict(targets: BatchTarget[]): string {
  const seen = new Map<string, string>()
  for (const item of targets) {
    const provider = item.model.provider || ''
    for (const b of item.bindings) {
      const key = `${provider.toLowerCase()}\u0001${b.alias.trim().toLowerCase()}`
      const prev = seen.get(key)
      if (prev && !sameId(prev, modelRowId(item.model))) return b.alias
      if (!prev) seen.set(key, modelRowId(item.model))
    }
  }
  return ''
}

export function BatchActionSheet({
  targets,
  viewReasoningLevels,
  mutations,
  onDone,
  onClose,
}: {
  targets: BatchTarget[]
  viewReasoningLevels?: string[]
  mutations: ReturnType<typeof useModelMutations>
  onDone: () => void
  onClose: () => void
}) {
  type Action = 'enable' | 'disable' | 'reasoning' | 'protocol' | 'edit_style' | 'delete'
  const models = useMemo(() => targets.map(t => t.model), [targets])
  const customCount = models.filter(m => isCustomProviderId(m.provider)).length
  const customImageCount = models.filter(m => isCustomProviderId(m.provider) && m.effectiveProtocol === 'images').length
  const removableCount = models.filter(m => m.source === 'manual' || isCustomProviderId(m.provider)).length

  const [action, setAction] = useState<Action>('enable')
  const [level, setLevel] = useState('')
  const [protocol, setProtocol] = useState('')
  const [editStyle, setEditStyle] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [result, setResult] = useState<{ ok: number; failed: number; skipped: number; firstError: string } | null>(null)

  const candidates = useMemo(() => {
    if (!models.length) return []
    const sets = models.map(m => reasoningCandidates(m, viewReasoningLevels))
    const first = sets[0]
    return first.filter(l => sets.every(s => s.includes(l)))
  }, [models, viewReasoningLevels])

  const actionOptions: Array<{ value: Action; label: string }> = [
    { value: 'enable', label: t('启用') },
    { value: 'disable', label: t('禁用') },
    { value: 'reasoning', label: t('设置思考等级') },
    ...(customCount ? [{ value: 'protocol' as const, label: t('设置请求协议') }] : []),
    ...(customImageCount ? [{ value: 'edit_style' as const, label: t('图片编辑格式') }] : []),
    { value: 'delete', label: t('删除登记') },
  ]

  const runExecute = async () => {
    if (busy) return
    setBusy(true)
    setResult(null)
    try {
      if (action === 'enable' || action === 'disable') {
        const conflict = sharedAliasConflict(targets)
        if (conflict) {
          setResult({ ok: 0, failed: models.length, skipped: 0, firstError: t('所选模型含同一提供商的同名绑定「{id}」，请分别启用，避免相互关闭', { id: conflict }) })
          return
        }
        const res = await mutations.batchBindings(targets, { enabled: action === 'enable' })
        const summary = { ok: res.ok, failed: res.failed, skipped: 0, firstError: res.firstError }
        setResult(summary)
        if (!res.failed) {
          store.toast(t('批量操作完成：已{action} {n} 个模型', { action: action === 'enable' ? t('启用') : t('禁用'), n: res.ok }), 'success')
          onDone()
          onClose()
        }
        return
      }
      if (action === 'reasoning') {
        const res = await mutations.batchBindings(targets, { reasoning: level })
        setResult({ ok: res.ok, failed: res.failed, skipped: 0, firstError: res.firstError })
        if (!res.failed) {
          store.toast(t('已为 {n} 个模型的全部绑定更新思考等级', { n: res.ok }), 'success')
          onDone()
          onClose()
        }
        return
      }
      if (action === 'protocol' || action === 'edit_style') {
        const targetModels = models.filter(m => isCustomProviderId(m.provider))
        const res = await mutations.batchUpdateCustomFields(targetModels, action === 'protocol' ? { protocol: protocol || null } : { imagesEditStyle: editStyle || null })
        const skipped = models.length - targetModels.length
        setResult({ ok: res.ok, failed: res.failed, skipped, firstError: res.firstError })
        await mutations.reload()
        if (!res.failed) {
          store.toast(t('批量设置完成（修改 {n} 个，跳过 {s} 个）', { n: res.ok, s: skipped }), 'success')
          onDone()
          onClose()
        }
        return
      }
      if (action === 'delete') {
        const byProvider = new Map<string, string[]>()
        for (const m of models) {
          if (m.source !== 'manual' && !isCustomProviderId(m.provider)) continue
          const arr = byProvider.get(m.provider || '') || []
          arr.push(modelRowId(m))
          byProvider.set(m.provider || '', arr)
        }
        let removed = 0
        let failed = 0
        let firstError = ''
        for (const [pid, ids] of byProvider) {
          try {
            removed += await mutations.removeModelsBulk(pid, ids)
          } catch (err) {
            failed += ids.length
            if (!firstError) firstError = err instanceof Error ? err.message : '删除失败'
          }
        }
        const skipped = models.length - removableCount
        setResult({ ok: removed, failed, skipped, firstError })
        setConfirmDelete(false)
        await mutations.reload()
        if (!failed) {
          store.toast(t('已删除 {n} 个模型登记（跳过 {s} 个非手动项）', { n: removed, s: skipped }), 'success')
          onDone()
          onClose()
        }
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <AppModal
        title={t('批量操作 · 已选 {n} 个模型', { n: models.length })}
        onClose={onClose}
        blockClose={busy}
        footer={
          <button
            type='button'
            className={`fc-btn ${action === 'delete' ? 'is-danger' : 'is-primary'}`}
            style={{ width: '100%' }}
            disabled={busy}
            onClick={() => {
              if (action === 'delete') setConfirmDelete(true)
              else void runExecute()
            }}
          >
            {busy ? t('批量执行中…') : t('执行：{label}', { label: actionOptions.find(o => o.value === action)?.label || '' })}
          </button>
        }
      >
        <CommonCard>
          <div className='mm-label' style={{ marginBottom: 6 }}>{t('将作用于以下模型（{n}）', { n: models.length })}</div>
          <div className='mm-hint' style={{ maxHeight: 76, overflowY: 'auto', wordBreak: 'break-all' }}>
            {models.map(m => modelRowId(m)).join('、')}
          </div>
        </CommonCard>

        <SectionHeader title={t('选择批量动作')} />
        <div className='mm-active-chips'>
          {actionOptions.map(opt => (
            <button
              key={opt.value}
              type='button'
              className={`fc-btn is-sm is-pill ${action === opt.value ? 'is-primary' : ''}`}
              disabled={busy}
              onClick={() => { setAction(opt.value); setResult(null) }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {action === 'reasoning' ? (
          <CommonCard>
            <div className='mm-label' style={{ marginBottom: 6 }}>{t('目标思考等级（应用到每个模型的全部绑定）')}</div>
            <ReasoningLevelEditor value={level} candidates={candidates} onChange={setLevel} allowCustom={models.every(m => m.reasoningBindingSupported !== true)} />
            <div className='mm-hint'>{t('留空（不覆盖）即清除已有思考等级绑定。')}</div>
          </CommonCard>
        ) : null}

        {action === 'protocol' ? (
          <CommonCard>
            <div className='mm-field'>
              <span className='mm-label'>{t('请求协议（仅修改自定义提供商模型）')}</span>
              <InlinePicker
                value={protocol}
                options={[
                  { value: '', label: t('跟随提供商默认 / 自动匹配') },
                  ...CUSTOM_MODEL_PROTOCOLS.map(p => ({ value: p.value, label: p.label })),
                ]}
                title={t('请求协议')}
                onSelect={setProtocol}
              />
            </div>
            {models.length > customCount ? <div className='mm-hint'>{t('其余 {n} 个内置模型将被跳过。', { n: models.length - customCount })}</div> : null}
          </CommonCard>
        ) : null}

        {action === 'edit_style' ? (
          <CommonCard>
            <div className='mm-field'>
              <span className='mm-label'>{t('图片编辑格式')}</span>
              <InlinePicker
                value={editStyle}
                options={[
                  { value: '', label: t('跟随提供商默认') },
                  { value: 'multipart', label: '表单上传（multipart/form-data）' },
                  { value: 'json', label: '纯 JSON（images[].image_url）' },
                ]}
                title={t('图片编辑格式')}
                onSelect={setEditStyle}
              />
            </div>
            <div className='mm-hint'>{t('将修改 {n} 个自定义 Images 模型，其余模型跳过。', { n: customImageCount })}</div>
          </CommonCard>
        ) : null}

        {action === 'delete' ? (
          <div className='mm-fp-banner' style={{ background: 'var(--fc-danger-soft)', color: 'var(--fc-danger)' }}>
            {t('只可删除手动登记（source = manual）或自定义家的模型；远程 / 内置目录模型会自动跳过。可删除 {n} 个，跳过 {s} 个。', { n: removableCount, s: models.length - removableCount })}
          </div>
        ) : null}

        {result ? (
          <div className='mm-fp-banner' style={result.failed ? { background: 'var(--fc-danger-soft)', color: 'var(--fc-danger)' } : undefined}>
            成功 {result.ok} 个{result.failed ? `，失败 ${result.failed} 个` : ''}{result.skipped ? `，跳过 ${result.skipped} 个` : ''}
            {result.firstError ? `；原因：${result.firstError}` : ''}
          </div>
        ) : null}
      </AppModal>

      {confirmDelete ? (
        <ConfirmSheet
          title={t('删除选中的 {n} 个模型登记？', { n: removableCount })}
          message={t('删除后 /v1/models 不再广告这些模型，相关请求也会被拒。另有 {s} 个非手动登记的模型将被跳过。此操作不可撤销。', { s: models.length - removableCount })}
          confirmLabel={t('确认删除')}
          danger
          busy={busy}
          onConfirm={runExecute}
          onClose={() => setConfirmDelete(false)}
        />
      ) : null}
    </>
  )
}

/* ─── 批量测试（连通 / 指纹） ─────────────────────────────── */

type TestRowState = {
  status: 'queued' | 'running' | 'ok' | 'fail' | 'skipped' | 'done'
  round?: number
  totalRounds?: number
  durationMs?: number
  verdict?: string
  topModel?: string
  probability?: number | null
  detail?: string
}

export function BatchTestSheet({
  mode,
  models,
  onRecordSaved,
  onClose,
}: {
  mode: 'connectivity' | 'fingerprint'
  models: ManageModel[]
  onRecordSaved?: (record: SavedFingerprintRecord) => void
  onClose: () => void
}) {
  const { keys } = useModelApiKeys()
  const [concurrency, setConcurrency] = useState<number>(mode === 'fingerprint' ? 2 : 3)
  const [running, setRunning] = useState(false)
  const [started, setStarted] = useState(false)
  const [rows, setRows] = useState<Record<string, TestRowState>>(() => {
    const init: Record<string, TestRowState> = {}
    for (const m of models) {
      const skip = mode === 'fingerprint' && isNonChatModel(m)
      init[`${m.provider}\u0001${modelRowId(m)}`] = skip
        ? { status: 'skipped', detail: t('非对话模型不支持指纹检测') }
        : { status: 'queued' }
    }
    return init
  })
  const abortRef = useRef<AbortController | null>(null)
  const cancelRef = useRef(false)
  const testIdsRef = useRef<Set<string>>(new Set())

  const updateRow = (key: string, patch: Partial<TestRowState>) => {
    setRows(prev => ({ ...prev, [key]: { ...(prev[key] || { status: 'queued' }), ...patch } }))
  }

  const stopAll = () => {
    cancelRef.current = true
    abortRef.current?.abort()
    for (const id of testIdsRef.current) void terminateModelTest(id).catch(() => {})
  }

  useEffect(() => {
    return () => {
      cancelRef.current = true
      abortRef.current?.abort()
      for (const id of testIdsRef.current) void terminateModelTest(id).catch(() => {})
    }
  }, [])

  const runBatch = async () => {
    if (running) return
    setRunning(true)
    setStarted(true)
    cancelRef.current = false
    const ac = new AbortController()
    abortRef.current = ac
    let bankBuiltAt = ''
    if (mode === 'fingerprint') {
      const bank = await ensureFingerprintBankReady()
      if (!bank.ready) {
        store.toast(bank.error || t('参考指纹库未就绪，无法批量检测'), 'danger')
        setRunning(false)
        return
      }
      bankBuiltAt = bank.builtAt
    }
    const queue = models.filter(m => !(mode === 'fingerprint' && isNonChatModel(m)))
    let cursor = 0
    const workers = Array.from({ length: Math.max(1, Math.min(5, concurrency)) }, async () => {
      while (cursor < queue.length) {
        if (cancelRef.current || ac.signal.aborted) return
        const item = queue[cursor++]
        const key = `${item.provider}\u0001${modelRowId(item)}`
        const pid = item.provider || ''
        const mid = modelRowId(item)
        const apiKey = pickApiKeyFor(keys, pid, mid)
        if (apiKey) {
          // 找到对应 key 做范围预检（仅在已知 keys 列表时检查，未知默认 Key 直接发）
          const matched = keys.find(k => k.key === apiKey)
          if (matched && !modelApiKeyAllowsTest(matched, mid, pid)) {
            updateRow(key, { status: 'fail', detail: t('网关 Key 不包含该模型/提供商权限') })
            continue
          }
        }
        if (mode === 'connectivity') {
          updateRow(key, { status: 'running' })
          setLastConnTest(pid, mid, { state: 'testing', at: Date.now() })
          const proto = defaultProtocolForModel(item)
          const testId = makeTestId()
          testIdsRef.current.add(testId)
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
            testIdsRef.current.delete(testId)
            if (cancelRef.current) return
            const st = Number(res.status) || 0
            const ok = !res.error && res.success !== false && (st === 0 || (st >= 200 && st < 300))
            updateRow(key, {
              status: ok ? 'ok' : 'fail',
              durationMs: Number(res.duration_ms || res.durationMs) || undefined,
              detail: ok ? (res.reply || '').slice(0, 60) : (res.error || `HTTP ${st}`).slice(0, 100),
            })
            setLastConnTest(pid, mid, ok
              ? { state: 'ok', durationMs: Number(res.duration_ms || res.durationMs) || undefined, at: Date.now() }
              : { state: 'fail', status: st || undefined, error: res.error || '', at: Date.now() })
          } catch (err) {
            testIdsRef.current.delete(testId)
            if (cancelRef.current) return
            const msg = err instanceof Error ? err.message : '请求失败'
            updateRow(key, { status: 'fail', detail: msg.slice(0, 120) })
            setLastConnTest(pid, mid, { state: 'fail', error: msg, at: Date.now() })
          }
        } else {
          updateRow(key, { status: 'running', round: 0, totalRounds: 3 })
          try {
            const out = await runFingerprintProbe({
              provider: pid,
              model: mid,
              rounds: 3,
              referenceModel: null,
              apiKey: apiKey || undefined,
              signal: ac.signal,
              isCancelled: () => cancelRef.current,
              registerTestId: id => testIdsRef.current.add(id),
              onProgress: (done, total) => {
                if (!cancelRef.current) updateRow(key, { round: done, totalRounds: total })
              },
            })
            if (cancelRef.current) return
            const meta = fingerprintVerdictMeta(out.analysis.verdict)
            updateRow(key, {
              status: 'done',
              verdict: out.analysis.verdict,
              topModel: out.analysis.prediction_name || out.analysis.prediction,
              probability: out.analysis.probability,
              detail: out.analysis.summary,
            })
            if (out.record) onRecordSaved?.(out.record)
            else if (bankBuiltAt) {
              // record 持久化失败时仍更新本地展示
              onRecordSaved?.({
                provider: pid,
                model: mid,
                verdict: out.analysis.verdict,
                top_model: out.analysis.prediction_name || out.analysis.prediction,
                probability: out.analysis.probability,
                summary: out.analysis.summary,
                bank_built_at: bankBuiltAt,
                updated_at_ms: Date.now(),
              })
            }
            void meta
          } catch (err) {
            if (cancelRef.current) return
            updateRow(key, { status: 'fail', detail: err instanceof Error ? err.message.slice(0, 140) : '检测失败' })
          }
        }
      }
    })
    await Promise.all(workers)
    if (!cancelRef.current) store.toast(t('批量测试完成'), 'success')
    setRunning(false)
  }

  const stats = useMemo(() => {
    const list = Object.values(rows)
    return {
      total: list.length,
      running: list.filter(r => r.status === 'running').length,
      ok: list.filter(r => r.status === 'ok' || (r.status === 'done' && ['match', 'blind'].includes(r.verdict || ''))).length,
      done: list.filter(r => r.status === 'done').length,
      fail: list.filter(r => r.status === 'fail').length,
      skipped: list.filter(r => r.status === 'skipped').length,
    }
  }, [rows])

  return (
    <AppModal
      title={mode === 'connectivity' ? t('批量连通测试（{n}）', { n: models.length }) : t('批量行为指纹（{n}）', { n: models.length })}
      onClose={() => {
        if (running) stopAll()
        onClose()
      }}
      actions={
        running ? (
          <button type='button' className='fc-btn is-danger is-sm is-pill' onClick={stopAll}>{t('停止')}</button>
        ) : (
          <button type='button' className='fc-btn is-primary is-sm is-pill' onClick={() => void runBatch()}>
            <GlyphIcon name='bolt' size={13} />
            <span>{started ? t('重跑全部') : t('开始测试')}</span>
          </button>
        )
      }
      fixedHeader={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className='mm-field-row'>
            <span className='mm-label'>{t('并发数')}</span>
            <ConnectedButtonGroup
              value={String(concurrency)}
              onChange={v => setConcurrency(Number(v))}
              options={[
                { id: '1', label: '1' },
                { id: '2', label: '2' },
                { id: '3', label: '3' },
                { id: '5', label: '5' },
              ]}
            />
          </div>
          {started ? (
            <div className='mm-hint'>
              {mode === 'connectivity'
                ? t('共 {n} 个 · 进行中 {r} · 通过 {ok} · 失败 {f} · 跳过 {s}', { n: stats.total, r: stats.running, ok: stats.ok, f: stats.fail, s: stats.skipped })
                : t('共 {n} 个 · 进行中 {r} · 完成 {d}（一致 {ok}）· 失败 {f} · 跳过 {s}', { n: stats.total, r: stats.running, d: stats.done, ok: stats.ok, f: stats.fail, s: stats.skipped })}
            </div>
          ) : null}
        </div>
      }
    >
      {!started ? (
        <div className='mm-fp-banner'>
          {mode === 'connectivity'
            ? t('将对选中的 {n} 个模型逐个发送一次真实最小请求（消耗上游额度），测试期间可点「停止」取消在途请求。', { n: models.length })
            : t('将对选中的可对话模型逐个执行 3 轮盲测探针并与本地参考库比对，结果会自动写入指纹列。非对话模型会自动跳过。')}
        </div>
      ) : null}

      {models.map(m => {
        const key = `${m.provider}\u0001${modelRowId(m)}`
        const st = rows[key] || { status: 'queued' as const }
        const statusChip = (() => {
          switch (st.status) {
            case 'queued': return <span className='mm-mini-tag'>{t('排队中')}</span>
            case 'running': return <span className='mm-mini-tag is-blue'>{mode === 'fingerprint' ? `探针 ${st.round || 0}/${st.totalRounds || 3}` : t('测试中…')}</span>
            case 'ok': return <span className='mm-mini-tag is-green'>✓ {st.durationMs ? `${(st.durationMs / 1000).toFixed(2)}s` : t('可用')}</span>
            case 'fail': return <span className='mm-mini-tag is-red'>{t('失败')}</span>
            case 'skipped': return <span className='mm-mini-tag'>{t('跳过')}</span>
            case 'done': {
              const meta = fingerprintVerdictMeta(st.verdict)
              return <span className={`mm-mini-tag ${meta.tone === 'success' ? 'is-green' : meta.tone === 'danger' ? 'is-red' : meta.tone === 'warning' ? 'is-amber' : 'is-blue'}`}>{t(meta.label)}{typeof st.probability === 'number' ? ` ${Math.round(st.probability * 100)}%` : ''}</span>
            }
          }
        })()
        return (
          <div key={key} className='mm-bind-card'>
            <div className='mm-bind-top'>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className='fc-mono' style={{ fontSize: 13, fontWeight: 700, wordBreak: 'break-all' }}>{modelRowId(m)}</div>
                <div className='mm-hint'>{m.providerLabel || m.provider}</div>
              </div>
              {statusChip}
            </div>
            {st.topModel ? <div style={{ fontSize: 12, fontWeight: 600 }}>→ {st.topModel}</div> : null}
            {st.detail ? (
              <div className='mm-hint' style={{ color: st.status === 'fail' ? 'var(--fc-danger)' : undefined }}>{st.detail}</div>
            ) : null}
          </div>
        )
      })}
    </AppModal>
  )
}
