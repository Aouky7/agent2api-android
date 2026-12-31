import { useEffect, useMemo, useRef, useState } from 'react'
import {
  deleteFingerprintRecord,
  fetchFingerprintRecords,
  fetchFingerprintStatus,
  refreshFingerprintBank,
  type FingerprintBankStatus,
  type ManageModel,
  type SavedFingerprintRecord,
} from '../../core/api'
import { modelApiKeyAllowsTest, modelApiKeyLabel } from '../../../../ui-shared/model-api-key'
import { formatDuration, providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store, useStore } from '../../core/store'
import { BottomSheet, CommonCard, CommonSwitch, ConnectedButtonGroup, SegmentedControl, TonalChip } from '../../ui/components'
import { GlyphIcon, ProviderAvatar } from '../../ui/icons'
import {
  DEFAULT_MOBILE_IMAGE_EDIT_PROMPT,
  DEFAULT_MOBILE_IMAGE_GENERATE_PROMPT,
  ModelTestImageParams,
  ModelTestImageResults,
} from '../ModelTestImageView'
import { fingerprintVerdictMeta } from './fingerprint-runner'
import { isNonChatModel } from './model-domain'
import {
  defaultPromptForProtocol,
  defaultProtocolForModel,
  pickApiKeyFor,
  useModelApiKeys,
  type TestProtocol,
} from './model-test-utils'
import {
  abortTask,
  clearTaskRecord,
  findRunningSingleTaskForModel,
  getTask,
  minimizeTask,
  type TestTask,
  startSingleTask,
  useTasksSnapshot,
} from './test-tasks-store'
import { InlinePicker } from './shared'

type ProtocolOption = { id: TestProtocol; label: string }

function promptDefaultForProtocol(proto: TestProtocol): string {
  if (proto === 'images_generations') return DEFAULT_MOBILE_IMAGE_GENERATE_PROMPT
  if (proto === 'images_edits') return DEFAULT_MOBILE_IMAGE_EDIT_PROMPT
  return defaultPromptForProtocol(proto)
}

export function ModelTestSheet({
  model,
  initialMode = 'connectivity',
  initialAccountId = '',
  taskId,
  onClose,
}: {
  model: ManageModel
  initialMode?: 'connectivity' | 'fingerprint'
  initialAccountId?: string
  taskId?: string
  onClose: () => void
}) {
  const { session } = useStore()
  const { tasks } = useTasksSnapshot()
  const modelId = model.id || model.name || ''
  const provider = model.provider || ''
  const nonChat = isNonChatModel(model)
  const [mode, setMode] = useState<'connectivity' | 'fingerprint'>(
    taskId ? (getTask(taskId)?.mode || initialMode) : (initialMode === 'fingerprint' && !nonChat ? 'fingerprint' : 'connectivity'),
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

  const initialProto = useMemo(() => {
    const d = defaultProtocolForModel(model)
    return protocolOptions.some(o => o.id === d) ? d : (protocolOptions[0]?.id || 'chat_completions')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, modelId])

  const [protocol, setProtocol] = useState<TestProtocol>(initialProto)
  const [prompt, setPrompt] = useState(() => promptDefaultForProtocol(initialProto))
  const [systemPrompt, setSystemPrompt] = useState('')
  const [reasoning, setReasoning] = useState('')
  const [stream, setStream] = useState(true)
  const [timeoutText, setTimeoutText] = useState('180')
  const [size, setSize] = useState('')
  const [refImages, setRefImages] = useState<string[]>([])
  const [accountId, setAccountId] = useState(initialAccountId)
  const [apiKeyId, setApiKeyId] = useState('__auto__')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [roundsCount, setRoundsCount] = useState<number>(3)
  const [refModel, setRefModel] = useState('')

  const { keys, loading: keysLoading } = useModelApiKeys()

  // 附加的后台任务 id（每个页签各记各的）
  const [connTaskId, setConnTaskId] = useState<string | undefined>(() => {
    if (taskId && getTask(taskId)?.mode === 'connectivity') return taskId
    return findRunningSingleTaskForModel(provider, modelId, 'connectivity')?.id
  })
  const [fpTaskId, setFpTaskId] = useState<string | undefined>(() => {
    if (taskId && getTask(taskId)?.mode === 'fingerprint') return taskId
    return findRunningSingleTaskForModel(provider, modelId, 'fingerprint')?.id
  })

  const connTask = tasks.find(item => item.id === connTaskId)
  const fpTask = tasks.find(item => item.id === fpTaskId)

  function applyParamsInner(p: NonNullable<TestTask['params']>) {
    if (p.protocol) setProtocol(p.protocol)
    if (p.prompt !== undefined) setPrompt(p.prompt)
    if (p.systemPrompt !== undefined) setSystemPrompt(p.systemPrompt)
    if (p.reasoning !== undefined) setReasoning(p.reasoning)
    if (p.stream !== undefined) setStream(p.stream)
    if (p.timeoutSecs !== undefined) setTimeoutText(String(p.timeoutSecs))
    if (p.imageSize !== undefined) setSize(p.imageSize)
    if (p.rounds !== undefined) setRoundsCount(p.rounds)
    if (p.referenceModel !== undefined && p.referenceModel !== null) setRefModel(p.referenceModel)
    if (p.accountId !== undefined) setAccountId(p.accountId)
  }

  // 外部从胶囊指定 taskId 进来时还原参数
  useEffect(() => {
    if (!taskId) return
    const task = getTask(taskId)
    if (!task || task.provider !== provider || (task.model.id || '') !== modelId) return
    setMode(task.mode)
    if (task.params) applyParamsInner(task.params)
    if (task.mode === 'connectivity') setConnTaskId(task.id)
    else setFpTaskId(task.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, provider, modelId])

  // 组件卸载（X / 遮罩 / 硬件返回键 / 切页）不中止任务：把仍在运行的任务最小化到顶部胶囊
  const attachedIdsRef = useRef<Array<string | undefined>>([connTaskId, fpTaskId])
  attachedIdsRef.current = [connTaskId, fpTaskId]
  useEffect(() => {
    return () => {
      for (const id of attachedIdsRef.current) {
        const task = id ? getTask(id) : undefined
        if (task && task.status === 'running' && !task.minimized) minimizeTask(id!)
      }
    }
  }, [])

  // 切换关联模型时重置草稿（首屏不执行，避免覆盖刚还原的任务参数）
  const prevModelKeyRef = useRef(`${provider}\u0001${modelId}`)
  useEffect(() => {
    const key = `${provider}\u0001${modelId}`
    if (prevModelKeyRef.current === key) return
    prevModelKeyRef.current = key
    setProtocol(initialProto)
    setPrompt(promptDefaultForProtocol(initialProto))
    setSystemPrompt('')
    setReasoning('')
    setStream(true)
    setTimeoutText('180')
    setSize('')
    setRefImages([])
    const rc = findRunningSingleTaskForModel(provider, modelId, 'connectivity')
    const rf = findRunningSingleTaskForModel(provider, modelId, 'fingerprint')
    setConnTaskId(rc?.id)
    setFpTaskId(rf?.id)
  }, [provider, modelId, initialProto])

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

  /* ── 参考库与持久化记录（用于未跑任务时的展示） ── */
  const [bankStatus, setBankStatus] = useState<FingerprintBankStatus | null>(null)
  const [bankBusy, setBankBusy] = useState(false)
  const [bankErr, setBankErr] = useState('')
  const [savedRecord, setSavedRecord] = useState<SavedFingerprintRecord | null>(null)
  const [recordLoaded, setRecordLoaded] = useState(false)
  const [confirmClearFp, setConfirmClearFp] = useState(false)

  useEffect(() => {
    if (mode !== 'fingerprint') return
    let cancelled = false
    setBankErr('')
    fetchFingerprintStatus()
      .then(res => { if (!cancelled) setBankStatus(res?.status || null) })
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

  const handleClearFp = async () => {
    try {
      await deleteFingerprintRecord({ provider, model: modelId })
      setSavedRecord(null)
      if (fpTask) clearTaskRecord(fpTask.id)
      setConfirmClearFp(false)
      store.toast(t('已清除该模型的指纹记录'), 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('清除失败'), 'danger')
    }
  }

  const handleStartConn = () => {
    if (connTask?.status === 'running') return
    if (protocol === 'images_edits' && !refImages.length) {
      store.toast(t('图片编辑需要至少选择 1 张参考图'), 'danger')
      return
    }
    const timeoutSecs = Math.max(10, Math.min(600, Number(timeoutText) || 180))
    const newId = startSingleTask({
      model,
      mode: 'connectivity',
      params: {
        protocol,
        accountId: accountId || undefined,
        apiKey: pickApiKeyFor(keys, provider, modelId, apiKeyId) || undefined,
        prompt: prompt.trim() || promptDefaultForProtocol(protocol),
        systemPrompt: systemPrompt.trim() || undefined,
        reasoning: reasoning.trim() || undefined,
        stream,
        timeoutSecs,
        imageSize: size || undefined,
        refImages,
      },
    })
    if (!newId) {
      store.toast(t('同时运行的模型测试已达上限（5 个），请先在顶部测试胶囊中止部分任务'), 'info')
      return
    }
    setConnTaskId(newId)
  }

  const handleStartFp = () => {
    if (fpTask?.status === 'running') return
    const newId = startSingleTask({
      model,
      mode: 'fingerprint',
      params: {
        rounds: roundsCount,
        referenceModel: refModel.trim() || null,
        accountId: accountId || undefined,
        apiKey: pickApiKeyFor(keys, provider, modelId, apiKeyId) || undefined,
      },
    })
    if (!newId) {
      store.toast(t('同时运行的模型测试已达上限（5 个），请先中止其他任务'), 'danger')
      return
    }
    setFpTaskId(newId)
  }

  const connBusy = connTask?.status === 'running'
  const connResult = connTask?.result || null
  const connStatus = Number(connResult?.status) || 0
  const connOk = Boolean(connResult && !connResult.error && connResult.success !== false && (connStatus === 0 || (connStatus >= 200 && connStatus < 300)))
  const durationMs = connResult?.duration_ms ?? connResult?.durationMs
  const ttfbMs = connResult?.ttfb_ms ?? connResult?.firstByteMs ?? connResult?.firstResponseMs
  const images = Array.isArray(connResult?.images) ? connResult.images : []
  const replyText = connResult?.reply || connResult?.content || ''
  const connErrorText = connTask?.error || connResult?.error || ''

  const fpBusy = fpTask?.status === 'running'
  const fpAnalysis = fpTask?.analysis || null
  const fpRounds = fpTask?.rounds || []
  const fpError = fpTask?.error || ''
  const displayRecord = fpTask?.record || savedRecord

  const bankModels = bankStatus?.models || []
  const refOptions = useMemo(() => [
    { value: '', label: t('盲测（自动比对参考库全部模型）') },
    ...bankModels.map(m => ({ value: m.id, label: m.display_name || m.id, subtitle: m.family_name || m.family || m.id })),
  ], [bankModels])

  return (
    <BottomSheet
      open
      title={t('模型测试')}
      onClose={onClose}
      fixedHeader={
        !nonChat ? (
          <SegmentedControl
            value={mode}
            onChange={setMode}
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
                  const prevDefault = promptDefaultForProtocol(protocol)
                  setProtocol(next)
                  if (!prompt.trim() || prompt.trim() === prevDefault) {
                    setPrompt(promptDefaultForProtocol(next))
                  }
                }}
                options={protocolOptions.map(o => ({ id: o.id, label: o.label }))}
              />
            </div>

            {protocol === 'images_generations' || protocol === 'images_edits' ? (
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

            {protocol !== 'images_generations' && protocol !== 'images_edits' && protocol !== 'embeddings' && protocol !== 'rerank' && protocol !== 'decisions' && protocol !== 'systemone' ? (
              <div className='mm-field-row'>
                <span className='mm-label'>{t('流式请求（SSE）')}</span>
                <CommonSwitch checked={stream} onChange={setStream} />
              </div>
            ) : null}

            <button type='button' className='mm-active-chip' style={{ alignSelf: 'flex-start' }} onClick={() => setShowAdvanced(v => !v)}>
              {showAdvanced ? t('收起高级参数 ▴') : t('高级参数（System / 思考等级 / 超时）▾')}
            </button>
            {showAdvanced ? (
              <>
                {protocol !== 'images_generations' && protocol !== 'images_edits' ? (
                  <div className='mm-field'>
                    <label className='mm-label'>System Prompt（可选）</label>
                    <input type='text' className='fc-input' value={systemPrompt} onChange={e => setSystemPrompt(e.target.value)} placeholder={t('留空不发送')} />
                  </div>
                ) : null}
                {protocol !== 'images_generations' && protocol !== 'images_edits' && protocol !== 'embeddings' && protocol !== 'rerank' ? (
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
              <>
                <div className='mm-fp-banner'>{connTask.progressLabel || t('测试运行中…')}{t('（关闭弹窗也会在后台继续，可从顶部胶囊找回）')}</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type='button' className='fc-btn is-tonal' style={{ flex: 1 }} onClick={() => { minimizeTask(connTask.id); onClose() }}>
                    {t('后台运行')}
                  </button>
                  <button type='button' className='fc-btn is-danger' style={{ flex: 1 }} onClick={() => abortTask(connTask.id)}>
                    <GlyphIcon name='stop' size={15} />
                    <span>{t('中止测试')}</span>
                  </button>
                </div>
              </>
            ) : (
              <button type='button' className='fc-btn is-primary' style={{ width: '100%' }} onClick={handleStartConn}>
                <GlyphIcon name='bolt' size={15} />
                <span>{connTask ? t('重新发送测试请求') : t('发送测试请求（真实消耗额度）')}</span>
              </button>
            )}
          </CommonCard>

          {connTask && (connResult || connTask.error) ? (
            <CommonCard>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                {connTask.cancelled || connTask.outcome === 'neutral' ? (
                  <TonalChip>{t('已中止')}</TonalChip>
                ) : (
                  <TonalChip tone={connOk ? 'success' : 'danger'}>
                    {connOk ? t('测试成功') : t('测试失败')}{connStatus ? ` · HTTP ${connStatus}` : ''}
                  </TonalChip>
                )}
                {durationMs ? <span className='mm-mini-tag'>{formatDuration(durationMs)}</span> : null}
                {ttfbMs ? <span className='mm-mini-tag'>{t('首字 {n}ms', { n: ttfbMs })}</span> : null}
                {connResult?.account_name || connResult?.account_id ? (
                  <span className='mm-mini-tag'>{connResult.account_name || connResult.account_id}</span>
                ) : null}
              </div>
              {connErrorText ? (
                <div className='mm-fp-banner fc-mono' style={{ background: 'var(--fc-danger-soft)', color: 'var(--fc-danger)', whiteSpace: 'pre-wrap' }}>
                  {connErrorText}
                </div>
              ) : null}
              {connResult?.reasoning ? (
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
              {connResult?.total_tokens ? (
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

          {recordLoaded && displayRecord ? (
            <CommonCard>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <FpBadge verdict={displayRecord.verdict} />
                  {typeof displayRecord.probability === 'number' ? <span className='mm-mini-tag is-blue'>{Math.round(displayRecord.probability * 100)}%</span> : null}
                </div>
                <button type='button' className='mm-active-chip' onClick={() => setConfirmClearFp(true)}>{t('清除记录')}</button>
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>{displayRecord.top_model || '—'}</div>
              {displayRecord.summary ? <div className='mm-hint' style={{ marginTop: 4 }}>{displayRecord.summary}</div> : null}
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
                <div className='mm-fp-banner'>{fpTask.progressLabel || t('正在探测…')}</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type='button' className='fc-btn is-tonal' style={{ flex: 1 }} onClick={() => { minimizeTask(fpTask.id); onClose() }}>
                    {t('后台运行')}
                  </button>
                  <button type='button' className='fc-btn is-danger' style={{ flex: 1 }} onClick={() => abortTask(fpTask.id)}>
                    {t('取消检测')}
                  </button>
                </div>
              </>
            ) : (
              <button type='button' className='fc-btn is-primary' style={{ width: '100%' }} onClick={handleStartFp}>
                <GlyphIcon name='activity' size={15} />
                <span>{displayRecord || fpAnalysis ? t('重新检测行为指纹') : t('开始行为指纹检测')}</span>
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
