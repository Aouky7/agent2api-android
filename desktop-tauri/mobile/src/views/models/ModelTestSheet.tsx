import { useEffect, useMemo, useRef, useState } from 'react'
import {
  deleteFingerprintRecord,
  fetchFingerprintRecords,
  fetchFingerprintStatus,
  refreshFingerprintBank,
  terminateModelTest,
  testModelOnline,
  type FingerprintAnalysis,
  type FingerprintBankStatus,
  type ManageModel,
  type ModelTestResponse,
  type SavedFingerprintRecord,
} from '../../core/api'
import { modelApiKeyAllowsTest, modelApiKeyLabel } from '../../../../ui-shared/model-api-key'
import { formatDuration, providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store, useStore } from '../../core/store'
import { BottomSheet, CommonCard, CommonSwitch, ConnectedButtonGroup, SectionHeader, SegmentedControl, TonalChip } from '../../ui/components'
import { GlyphIcon, ProviderAvatar } from '../../ui/icons'
import {
  DEFAULT_MOBILE_IMAGE_EDIT_PROMPT,
  DEFAULT_MOBILE_IMAGE_GENERATE_PROMPT,
  ModelTestImageParams,
  ModelTestImageResults,
} from '../ModelTestImageView'
import { fingerprintVerdictMeta, makeTestId, runFingerprintProbe } from './fingerprint-runner'
import { isNonChatModel } from './model-domain'
import {
  defaultPromptForProtocol,
  defaultProtocolForModel,
  pickApiKeyFor,
  setLastConnTest,
  useModelApiKeys,
  type TestProtocol,
} from './model-test-utils'
import { InlinePicker } from './shared'

type ProtocolOption = { id: TestProtocol; label: string }

export function ModelTestSheet({
  model,
  initialMode = 'connectivity',
  initialAccountId = '',
  onClose,
}: {
  model: ManageModel
  initialMode?: 'connectivity' | 'fingerprint'
  initialAccountId?: string
  onClose: () => void
}) {
  const { session } = useStore()
  const modelId = model.id || model.name || ''
  const provider = model.provider || ''
  const nonChat = isNonChatModel(model)
  const [mode, setMode] = useState<'connectivity' | 'fingerprint'>(
    initialMode === 'fingerprint' && !nonChat ? 'fingerprint' : 'connectivity',
  )

  const isImage = model.kind === 'image'
    || model.supports_image_generation === true
    || model.supports_image_editing === true
    || model.effectiveProtocol === 'images'
  const supportsGen = isImage && model.supports_image_generation !== false
  const supportsEdit = isImage && model.supports_image_editing === true

  const protocolOptions = useMemo<ProtocolOption[]>(() => {
    if (isImage) {
      return [
        ...(supportsGen ? [{ id: 'images_generations' as const, label: '图片生成' }] : []),
        ...(supportsEdit ? [{ id: 'images_edits' as const, label: '图片编辑' }] : []),
      ]
    }
    if (model.kind === 'embedding' || model.supports_embeddings) return [{ id: 'embeddings', label: 'Embeddings' }]
    if (model.kind === 'rerank' || model.supports_rerank) return [{ id: 'rerank', label: 'Rerank' }]
    if (model.kind === 'decision' || model.supports_decisions) {
      return [{ id: 'decisions', label: 'Decisions' }, { id: 'systemone', label: 'System One' }]
    }
    if (model.kind === 'speech') return [{ id: 'tts', label: 'Speech 语音' }]
    return [
      { id: 'chat_completions', label: 'Chat' },
      { id: 'responses', label: 'Responses' },
      { id: 'anthropic', label: 'Claude' },
      { id: 'gemini', label: 'Gemini' },
    ]
  }, [isImage, supportsGen, supportsEdit, model.kind, model.supports_embeddings, model.supports_rerank, model.supports_decisions])

  const [protocol, setProtocol] = useState<TestProtocol>(() => {
    const d = defaultProtocolForModel(model)
    const opts = protocolOptions
    if (opts.some(o => o.id === d)) return d
    return opts[0]?.id || 'chat_completions'
  })
  const [prompt, setPrompt] = useState(() => defaultPromptForProtocol(protocol))
  const [systemPrompt, setSystemPrompt] = useState('')
  const [reasoning, setReasoning] = useState('')
  const [stream, setStream] = useState(true)
  const [timeoutText, setTimeoutText] = useState('180')
  const [size, setSize] = useState('')
  const [refImages, setRefImages] = useState<string[]>([])
  const [accountId, setAccountId] = useState(initialAccountId)
  const [apiKeyId, setApiKeyId] = useState('__auto__')
  const [showAdvanced, setShowAdvanced] = useState(false)

  const { keys, loading: keysLoading } = useModelApiKeys()

  const providerAccounts = useMemo(() => {
    const all = (session?.accounts?.accounts || []) as Array<{ id: string; provider?: string; name?: string; displayName?: string; nickname?: string; email?: string; enabled?: boolean }>
    return all.filter(a => a.provider === provider && a.enabled !== false)
  }, [session?.accounts?.accounts, provider])

  const accountOptions = useMemo(() => [
    { value: '', label: t('自动选择（优先级队列）') },
    ...providerAccounts.map(a => ({
      value: a.id,
      label: a.displayName || a.nickname || a.name || a.email || a.id.slice(0, 8),
      subtitle: a.id,
    })),
  ], [providerAccounts])

  const allowedKeys = useMemo(
    () => keys.filter(k => modelApiKeyAllowsTest(k, modelId, provider)),
    [keys, modelId, provider],
  )
  const keyOptions = useMemo(() => [
    { value: '__auto__', label: keysLoading ? t('正在加载 Key…') : t('自动匹配可用 Key') },
    ...allowedKeys.map(k => ({ value: k.id, label: modelApiKeyLabel(k) || k.id, subtitle: k.source === 'env' ? '环境变量 Key' : undefined })),
  ], [allowedKeys, keysLoading])

  /* ── 连通测试状态 ── */
  const [connBusy, setConnBusy] = useState(false)
  const [connResult, setConnResult] = useState<ModelTestResponse | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const activeTestIds = useRef<Set<string>>(new Set())
  const mountedRef = useRef(true)

  const cancelInFlight = () => {
    abortRef.current?.abort()
    for (const id of activeTestIds.current) {
      void terminateModelTest(id).catch(() => {})
    }
    activeTestIds.current.clear()
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      cancelInFlight()
    }
  }, [])

  useEffect(() => {
    setProtocol(protocolOptions.some(o => o.id === defaultProtocolForModel(model)) ? defaultProtocolForModel(model) : (protocolOptions[0]?.id || 'chat_completions'))
    setPrompt(defaultPromptForProtocol(defaultProtocolForModel(model)))
    setResultReset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, modelId])

  function setResultReset() {
    setConnResult(null)
    setSize('')
    setRefImages([])
  }

  const isImageEdit = protocol === 'images_edits'
  const isImageProto = protocol === 'images_generations' || protocol === 'images_edits'
  const resolvedStream = isImageProto || protocol === 'embeddings' || protocol === 'rerank' || protocol === 'decisions' || protocol === 'systemone' ? false : stream

  const handleRunConn = async () => {
    if (connBusy) return
    if (protocol === 'images_edits' && !refImages.length) {
      setConnResult({ error: '图片编辑需要至少选择 1 张参考图' })
      return
    }
    const ac = new AbortController()
    abortRef.current = ac
    const testId = makeTestId()
    activeTestIds.current.add(testId)
    setConnBusy(true)
    setConnResult(null)
    setLastConnTest(provider, modelId, { state: 'testing', at: Date.now() })
    try {
      const timeoutSecs = Math.max(10, Math.min(600, Number(timeoutText) || 180))
      const apiKey = pickApiKeyFor(keys, provider, modelId, apiKeyId)
      const res = await testModelOnline(
        {
          provider,
          model: modelId,
          ...(accountId ? { account_id: accountId } : {}),
          prompt: prompt.trim() || defaultPromptForProtocol(protocol),
          ...(systemPrompt.trim() ? { system_prompt: systemPrompt.trim() } : {}),
          ...(reasoning.trim() ? { reasoning: reasoning.trim() } : {}),
          stream: resolvedStream,
          protocol,
          timeout_secs: timeoutSecs,
          test_id: testId,
          ...(isImageProto && size ? { size } : {}),
          ...(isImageEdit ? { images: refImages } : {}),
        },
        ac.signal,
        apiKey || undefined,
      )
      if (!mountedRef.current) return
      setConnResult(res)
      const status = Number(res.status) || 0
      const ok = !res.error && res.success !== false && (status === 0 || (status >= 200 && status < 300))
      setLastConnTest(provider, modelId, ok
        ? { state: 'ok', durationMs: Number(res.duration_ms || res.durationMs) || undefined, at: Date.now() }
        : { state: 'fail', status: status || undefined, error: res.error || '', at: Date.now() })
    } catch (err) {
      if (!mountedRef.current) return
      if (err instanceof DOMException && err.name === 'AbortError') {
        setConnResult({ error: '已手动中止测试' })
        setLastConnTest(provider, modelId, { state: 'fail', error: '已中止', at: Date.now() })
      } else {
        const msg = err instanceof Error ? err.message : '请求失败'
        setConnResult({ error: msg })
        setLastConnTest(provider, modelId, { state: 'fail', error: msg, at: Date.now() })
      }
    } finally {
      activeTestIds.current.delete(testId)
      if (mountedRef.current) setConnBusy(false)
    }
  }

  /* ── 指纹检测状态 ── */
  const [bankStatus, setBankStatus] = useState<FingerprintBankStatus | null>(null)
  const [bankBusy, setBankBusy] = useState(false)
  const [bankErr, setBankErr] = useState('')
  const [savedRecord, setSavedRecord] = useState<SavedFingerprintRecord | null>(null)
  const [recordLoaded, setRecordLoaded] = useState(false)
  const [roundsCount, setRoundsCount] = useState<number>(3)
  const [refModel, setRefModel] = useState('')
  const [fpBusy, setFpBusy] = useState(false)
  const [fpProgress, setFpProgress] = useState('')
  const [fpAnalysis, setFpAnalysis] = useState<FingerprintAnalysis | null>(null)
  const [fpRounds, setFpRounds] = useState<Array<{ text: string; expected_count: number }>>([])
  const [fpError, setFpError] = useState('')
  const cancelledRef = useRef(false)
  const [confirmClearFp, setConfirmClearFp] = useState(false)

  useEffect(() => {
    if (mode !== 'fingerprint') return
    let cancelled = false
    setBankErr('')
    fetchFingerprintStatus()
      .then(res => {
        if (!cancelled) setBankStatus(res?.status || null)
      })
      .catch(() => {})
    fetchFingerprintRecords()
      .then(res => {
        if (cancelled) return
        const found = (res?.records || []).find(r => r.provider === provider && r.model.toLowerCase() === modelId.toLowerCase())
        setSavedRecord(found || null)
        setRecordLoaded(true)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [mode, provider, modelId])

  const handleRefreshBank = async () => {
    if (bankBusy) return
    setBankBusy(true)
    setBankErr('')
    try {
      const res = await refreshFingerprintBank()
      if (res?.status) setBankStatus(res.status)
    } catch (err) {
      setBankErr(err instanceof Error ? err.message : t('更新参考库失败'))
    } finally {
      setBankBusy(false)
    }
  }

  const handleRunFp = async () => {
    if (fpBusy || nonChat) return
    const ac = new AbortController()
    abortRef.current = ac
    cancelledRef.current = false
    setFpBusy(true)
    setFpError('')
    setFpProgress('正在准备参考指纹库…')
    setFpAnalysis(null)
    try {
      const ready = await runFingerprintProbe({
        provider,
        model: modelId,
        rounds: roundsCount,
        referenceModel: refModel.trim() || null,
        accountId: accountId || undefined,
        apiKey: pickApiKeyFor(keys, provider, modelId, apiKeyId) || undefined,
        signal: ac.signal,
        isCancelled: () => cancelledRef.current,
        registerTestId: id => activeTestIds.current.add(id),
        onProgress: (done, total, phase) => {
          if (mountedRef.current) setFpProgress(`${phase}${total ? `（${Math.min(done, total)}/${total}）` : ''}`)
        },
      })
      if (!mountedRef.current) return
      setFpAnalysis(ready.analysis)
      setFpRounds(ready.rounds)
      if (ready.record) setSavedRecord(ready.record)
    } catch (err) {
      if (!mountedRef.current) return
      if (err instanceof DOMException && err.name === 'AbortError') setFpError(t('已取消本次指纹检测'))
      else setFpError(err instanceof Error ? err.message : t('指纹检测失败'))
    } finally {
      if (mountedRef.current) setFpBusy(false)
    }
  }

  const handleClearFp = async () => {
    try {
      await deleteFingerprintRecord({ provider, model: modelId })
      setSavedRecord(null)
      setFpAnalysis(null)
      setConfirmClearFp(false)
      storeToast(t('已清除该模型的指纹记录'))
    } catch (err) {
      storeToast(err instanceof Error ? err.message : t('清除失败'), 'danger')
    }
  }

  const bankModels = bankStatus?.models || []
  const refOptions = useMemo(() => [
    { value: '', label: t('盲测（自动比对参考库全部模型）') },
    ...bankModels.map(m => ({ value: m.id, label: m.display_name || m.id, subtitle: m.family_name || m.family || m.id })),
  ], [bankModels])

  const connStatus = Number(connResult?.status) || 0
  const connOk = Boolean(connResult && !connResult.error && connResult.success !== false && (connStatus === 0 || (connStatus >= 200 && connStatus < 300)))
  const durationMs = connResult?.duration_ms ?? connResult?.durationMs
  const ttfbMs = connResult?.ttfb_ms ?? connResult?.firstByteMs ?? connResult?.firstResponseMs
  const images = Array.isArray(connResult?.images) ? connResult.images : []
  const replyText = connResult?.reply || connResult?.content || ''
  const fpMeta = fingerprintVerdictMeta(fpAnalysis?.verdict || savedRecord?.verdict)

  return (
    <BottomSheet
      open
      title={t('模型测试')}
      onClose={() => {
        cancelInFlight()
        onClose()
      }}
      fixedHeader={
        !nonChat ? (
          <SegmentedControl
            value={mode}
            onChange={next => {
              cancelInFlight()
              setConnBusy(false)
              setFpBusy(false)
              setMode(next)
            }}
            options={[
              { id: 'connectivity', label: t('连通测试') },
              { id: 'fingerprint', label: t('行为指纹') },
            ]}
            inCard
          />
        ) : undefined
      }
    >
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ProviderAvatar provider={provider} label={model.providerLabel} size={38} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className='fc-mono' style={{ fontSize: 13.5, fontWeight: 700, wordBreak: 'break-all', color: 'var(--fc-text)' }}>{modelId}</div>
            <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>{providerDisplayName(provider, model.providerLabel)}</div>
          </div>
        </div>
      </CommonCard>

      <CommonCard>
        <div className='mm-field'>
          <span className='mm-label'>{t('网关 API Key（测试鉴权）')}</span>
          <InlinePicker
            value={apiKeyId}
            options={keyOptions}
            title={t('选择网关 API Key')}
            searchable={allowedKeys.length > 8}
            onSelect={setApiKeyId}
          />
          {!keysLoading && allowedKeys.length === 0 ? (
            <span className='mm-hint' style={{ color: 'var(--fc-warning)' }}>{t('未获取到可用模型 Key，将尝试使用 App 当前默认 Key。')}</span>
          ) : null}
        </div>
        {providerAccounts.length > 0 ? (
          <div className='mm-field'>
            <span className='mm-label'>{t('指定测试账号')}</span>
            <InlinePicker value={accountId} options={accountOptions} title={t('选择测试账号')} onSelect={setAccountId} />
          </div>
        ) : null}
      </CommonCard>

      {mode === 'connectivity' ? (
        <>
          <CommonCard>
            <div className='mm-field'>
              <span className='mm-label'>{t('测试协议')}</span>
              <ConnectedButtonGroup
                value={protocol}
                onChange={next => {
                  const prevDefault = defaultPromptForProtocol(protocol)
                  setProtocol(next)
                  if (!prompt.trim() || prompt.trim() === prevDefault) {
                    setPrompt(protocol === 'images_generations'
                      ? DEFAULT_MOBILE_IMAGE_GENERATE_PROMPT
                      : protocol === 'images_edits'
                        ? DEFAULT_MOBILE_IMAGE_EDIT_PROMPT
                        : defaultPromptForProtocol(next))
                  }
                }}
                options={protocolOptions.map(o => ({ id: o.id, label: o.label }))}
              />
            </div>

            {isImageProto ? (
              <ModelTestImageParams
                editing={protocol === 'images_edits'}
                size={size}
                onSizeChange={setSize}
                images={refImages}
                onImagesChange={setRefImages}
              />
            ) : (
              <div className='mm-field'>
                <label className='mm-label'>{t('提示词 Prompt')}</label>
                <textarea className='fc-textarea' rows={3} value={prompt} onChange={e => setPrompt(e.target.value)} />
              </div>
            )}

            {!isImageProto ? (
              <div className='mm-field-row'>
                <span className='mm-label'>{t('流式请求（SSE）')}</span>
                <CommonSwitch checked={resolvedStream} onChange={setStream} />
              </div>
            ) : null}

            <button type='button' className='mm-active-chip' style={{ alignSelf: 'flex-start' }} onClick={() => setShowAdvanced(v => !v)}>
              {showAdvanced ? t('收起高级参数 ▴') : t('高级参数（System / 思考等级 / 超时）▾')}
            </button>
            {showAdvanced ? (
              <>
                {!isImageProto ? (
                  <div className='mm-field'>
                    <label className='mm-label'>System Prompt（可选）</label>
                    <input type='text' className='fc-input' value={systemPrompt} onChange={e => setSystemPrompt(e.target.value)} placeholder={t('留空不发送')} />
                  </div>
                ) : null}
                {!isImageProto && protocol !== 'embeddings' && protocol !== 'rerank' ? (
                  <div className='mm-field'>
                    <label className='mm-label'>{t('思考等级（可选）')}</label>
                    <input type='text' className='fc-input fc-mono' value={reasoning} onChange={e => setReasoning(e.target.value)} placeholder='low / medium / high' />
                  </div>
                ) : null}
                <div className='mm-field'>
                  <label className='mm-label'>{t('超时上限（秒，10~600）')}</label>
                  <input type='text' inputMode='numeric' className='fc-input fc-mono' value={timeoutText} onChange={e => setTimeoutText(e.target.value.replace(/[^0-9]/g, ''))} />
                </div>
              </>
            ) : null}

            {connBusy ? (
              <button type='button' className='fc-btn is-danger' style={{ width: '100%' }} onClick={cancelInFlight}>
                <GlyphIcon name='stop' size={15} />
                <span>{t('中止测试')}</span>
              </button>
            ) : (
              <button type='button' className='fc-btn is-primary' style={{ width: '100%' }} onClick={() => void handleRunConn()}>
                <GlyphIcon name='bolt' size={15} />
                <span>{t('发送测试请求（真实消耗额度）')}</span>
              </button>
            )}
          </CommonCard>

          {connResult ? (
            <CommonCard>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <TonalChip tone={connOk ? 'success' : 'danger'}>
                  {connOk ? t('测试成功') : t('测试失败')}{connStatus ? ` · HTTP ${connStatus}` : ''}
                </TonalChip>
                {durationMs ? <span className='mm-mini-tag'>{formatDuration(durationMs)}</span> : null}
                {ttfbMs ? <span className='mm-mini-tag'>{t('首字 {n}ms', { n: ttfbMs })}</span> : null}
                {connResult.account_name || connResult.account_id ? (
                  <span className='mm-mini-tag'>{connResult.account_name || connResult.account_id}</span>
                ) : null}
              </div>
              {connResult.error ? (
                <div className='mm-fp-banner fc-mono' style={{ background: 'var(--fc-danger-soft)', color: 'var(--fc-danger)', whiteSpace: 'pre-wrap' }}>
                  {connResult.error}
                </div>
              ) : null}
              {connResult.reasoning ? (
                <div style={{ marginTop: 8 }}>
                  <div className='mm-label' style={{ marginBottom: 4 }}>{t('思考过程')}</div>
                  <pre className='mm-fp-banner' style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0, maxHeight: 220, overflow: 'auto', fontSize: 12 }}>{connResult.reasoning}</pre>
                </div>
              ) : null}
              {replyText ? (
                <div style={{ marginTop: 8 }}>
                  <div className='mm-label' style={{ marginBottom: 4 }}>{t('模型回复')}</div>
                  <pre className='mm-fp-banner' style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0, maxHeight: 280, overflow: 'auto', fontSize: 12.5, background: 'var(--fc-block)' }}>{replyText}</pre>
                </div>
              ) : null}
              {images.length ? <div style={{ marginTop: 8 }}><ModelTestImageResults images={images} /></div> : null}
              {connResult.total_tokens ? (
                <div className='mm-hint' style={{ marginTop: 6 }}>
                  Tokens：输入 {connResult.prompt_tokens || 0} / 输出 {connResult.completion_tokens || 0} / 合计 {connResult.total_tokens}
                </div>
              ) : null}
            </CommonCard>
          ) : null}
        </>
      ) : null}

      {mode === 'fingerprint' ? (
        <>
          <CommonCard>
            <div className='mm-field-row'>
              <span className='mm-label'>{t('本地参考指纹库')}</span>
              <button type='button' className='fc-btn is-sm is-tonal is-pill' disabled={bankBusy || fpBusy} onClick={() => void handleRefreshBank()}>
                {bankBusy ? t('检查中…') : t('检查更新')}
              </button>
            </div>
            <div className='mm-hint' style={{ marginTop: 6 }}>
              {bankStatus
                ? bankStatus.ready
                  ? t('已就绪 · 收录 {n} 个模型 · 基准 {at}', { n: bankStatus.model_count || bankModels.length || 0, at: formatBankDate(bankStatus.built_at) })
                  : t('参考库尚未就绪，开始检测时将自动下载/构建（需能访问 GitHub）')
                : t('正在读取参考库状态…')}
            </div>
            {bankErr ? <div className='mm-error'>{bankErr}</div> : null}
          </CommonCard>

          {recordLoaded && savedRecord ? (
            <CommonCard>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <FpBadge verdict={savedRecord.verdict} />
                  {typeof savedRecord.probability === 'number' ? <span className='mm-mini-tag is-blue'>{Math.round(savedRecord.probability * 100)}%</span> : null}
                </div>
                <button type='button' className='mm-active-chip' onClick={() => setConfirmClearFp(true)}>{t('清除记录')}</button>
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>{savedRecord.top_model || '—'}</div>
              {savedRecord.summary ? <div className='mm-hint' style={{ marginTop: 4 }}>{savedRecord.summary}</div> : null}
            </CommonCard>
          ) : null}

          <CommonCard>
            <div className='mm-field'>
              <span className='mm-label'>{t('探针轮数（越多越准，默认 3 轮）')}</span>
              <ConnectedButtonGroup
                value={String(roundsCount)}
                onChange={v => setRoundsCount(Number(v))}
                options={[
                  { id: '1', label: '1 轮（快测）' },
                  { id: '2', label: '2 轮' },
                  { id: '3', label: '3 轮（推荐）' },
                ]}
              />
            </div>
            <div className='mm-field'>
              <span className='mm-label'>{t('指定参考模型（可选）')}</span>
              <InlinePicker
                value={refModel}
                options={refOptions}
                title={t('选择参考模型')}
                searchable={refOptions.length > 8}
                searchPlaceholder={t('搜索参考库模型…')}
                onSelect={setRefModel}
              />
            </div>

            {fpBusy ? (
              <>
                <div className='mm-fp-banner'>{fpProgress || t('正在探测…')}</div>
                <button type='button' className='fc-btn is-danger' style={{ width: '100%' }} onClick={() => {
                  cancelledRef.current = true
                  cancelInFlight()
                }}>
                  {t('取消检测')}
                </button>
              </>
            ) : (
              <button type='button' className='fc-btn is-primary' style={{ width: '100%' }} onClick={() => void handleRunFp()}>
                <GlyphIcon name='activity' size={15} />
                <span>{savedRecord ? t('重新检测行为指纹') : t('开始行为指纹检测')}</span>
              </button>
            )}
            {fpError ? (
              <div className='mm-fp-banner' style={{ background: 'var(--fc-danger-soft)', color: 'var(--fc-danger)' }}>{fpError}</div>
            ) : null}
          </CommonCard>

          {fpAnalysis ? (
            <CommonCard>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <FpBadge verdict={fpAnalysis.verdict} />
                {typeof fpAnalysis.probability === 'number' ? <span className='mm-mini-tag is-blue'>{Math.round(fpAnalysis.probability * 100)}%</span> : null}
                <span className='mm-mini-tag'>{t('有效样本 {a}/{b}', { a: fpAnalysis.used_outputs, b: fpAnalysis.total_outputs })}</span>
              </div>
              <div style={{ fontSize: 14, fontWeight: 700 }}>{fpAnalysis.prediction_name || fpAnalysis.prediction}</div>
              {fpAnalysis.family_prediction_name ? <div className='mm-hint'>{t('所属家族：{f}', { f: fpAnalysis.family_prediction_name })}</div> : null}
              <div className='mm-fp-banner' style={{ marginTop: 8 }}>{fpAnalysis.summary}</div>
              {Array.isArray(fpAnalysis.results) && fpAnalysis.results.length > 0 ? (
                <div style={{ marginTop: 10 }}>
                  <div className='mm-label' style={{ marginBottom: 6 }}>{t('候选匹配（Top {n}）', { n: Math.min(5, fpAnalysis.results.length) })}</div>
                  {fpAnalysis.results.slice(0, 5).map((item, i) => (
                    <div key={item.model || i} className='mm-field-row' style={{ padding: '5px 0', fontSize: 12 }}>
                      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{i + 1}. {item.display_name || item.model}</span>
                      <span className='fc-mono mm-hint'>
                        {typeof item.probability === 'number' ? `${Math.round(item.probability * 100)}%` : `${item.relative_share?.toFixed?.(2) ?? item.score?.toFixed?.(2) ?? ''}`}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </CommonCard>
          ) : null}

          {fpRounds.length > 0 ? (
            <CommonCard>
              <div className='mm-label' style={{ marginBottom: 6 }}>{t('各轮探针返回摘要')}</div>
              {fpRounds.map((r, idx) => (
                <div key={idx} style={{ marginBottom: 8 }}>
                  <div className='mm-hint'>#{idx + 1} · 期望数字数 {r.expected_count}</div>
                  <div className='mm-fp-banner' style={{ marginTop: 3, fontSize: 12, maxHeight: 90, overflow: 'hidden', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                    {r.text || t('（空回复）')}
                  </div>
                </div>
              ))}
            </CommonCard>
          ) : null}
        </>
      ) : null}

      {confirmClearFp ? (
        <CommonCard>
          <div style={{ fontSize: 13, marginBottom: 10 }}>{t('确定清除该模型的历史指纹检测记录？')}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type='button' className='fc-btn' style={{ flex: 1 }} onClick={() => setConfirmClearFp(false)}>{t('取消')}</button>
            <button type='button' className='fc-btn is-danger' style={{ flex: 1 }} onClick={() => void handleClearFp()}>{t('清除')}</button>
          </div>
        </CommonCard>
      ) : null}
    </BottomSheet>
  )
}

function FpBadge({ verdict }: { verdict?: string }) {
  const meta = fingerprintVerdictMeta(verdict)
  return <TonalChip tone={meta.tone}>{t(meta.label)}</TonalChip>
}

function formatBankDate(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

function storeToast(text: string, tone: 'success' | 'danger' = 'success') {
  store.toast(text, tone)
}
