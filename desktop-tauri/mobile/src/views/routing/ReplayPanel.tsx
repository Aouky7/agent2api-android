import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import {
  fetchRoutingFlow,
  fetchRoutingTraceRequest,
  attemptDurationMs,
  attemptLabel,
  attemptState,
  errorText,
  execAccounts,
  execAttemptName,
  execCarrier,
  execScopeLabel,
  isTraceCancelled,
  isTraceRunning,
  isTraceSuccess,
  priorityText,
  requestKey,
  requestModel,
  requestRewrite,
  requestStateLabel,
  requestSummary,
  stickyText,
  strategyText,
  traceAttempts,
  tracePhase,
  type ReplayRow,
} from '../../core/api-routing-config'
import { ApiError } from '../../core/client'
import { useBackLayer } from '../../core/back-layers'
import { formatDateTime, formatDuration, providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import { CommonSwitch, EmptyBlock, SearchField, TonalChip, SegmentedControl } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import { InlinePicker } from '../models/shared'

const PAGE_SIZE = 20
const MINUTES_OPTIONS = ['5', '10', '30', '60'] as const
type WindowMinutes = 5 | 10 | 30 | 60

type ToneName = 'neutral' | 'primary' | 'success' | 'warning' | 'danger'

function statusTone(row: ReplayRow): ToneName {
  if (isTraceRunning(row)) return 'primary'
  if (isTraceSuccess(row)) return 'success'
  if (isTraceCancelled(row)) return 'neutral'
  return 'danger'
}

function attemptBarClass(row: ReplayRow, attempt: Parameters<typeof attemptState>[1]): string {
  const state = attemptState(row, attempt)
  if (state === 'success') return 'is-accent'
  if (state === 'failed') return 'is-fail'
  if (state === 'running') return 'is-wait'
  return 'is-muted'
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden)
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

function cardTitle(text: string, trailing?: string) {
  return (
    <div className='rt-rule-head' style={{ marginBottom: 4, alignItems: 'center' }}>
      <div style={{ fontSize: 14, fontWeight: 700 }}>{text}</div>
      {trailing ? <div className='rt-hint'>{trailing}</div> : null}
    </div>
  )
}

function KvCell({ label, value, mono = false, wide = false }: { label: string; value: string; mono?: boolean; wide?: boolean }) {
  return (
    <div className='rt-kv-cell' style={wide ? { gridColumn: '1 / -1' } : undefined}>
      <div className='rt-kv-k'>{label}</div>
      <div className={`rt-kv-v ${mono ? 'rt-mono' : ''}`} style={mono ? { fontSize: 12, fontWeight: 600 } : undefined}>
        {value}
      </div>
    </div>
  )
}

function AttemptDetailCard({ row, attempt, now }: { row: ReplayRow; attempt: ReturnType<typeof traceAttempts>[number]; now: number }) {
  const retries = Array.isArray(attempt.retries) ? attempt.retries : []
  const policy = attempt.errorPolicy
  const policyCooldown = policy && typeof policy.cooldownMs === 'number' ? policy.cooldownMs : null
  const policyReason = policy && typeof policy.reason === 'string' ? policy.reason : ''
  const policyScope = policy && typeof policy.cooldownScope === 'string' ? policy.cooldownScope : ''
  const state = attemptState(row, attempt)
  const responseMs =
    attempt.startedAt != null && attempt.responseAt != null ? Math.max(0, attempt.responseAt - attempt.startedAt) : null
  const duration = state === 'running' && attempt.startedAt != null ? Math.max(0, now - attempt.startedAt) : attemptDurationMs(attempt)
  const providerText =
    attempt.provider || attempt.providerLabel ? providerDisplayName(attempt.provider, attempt.providerLabel) : ''

  return (
    <div
      style={{
        marginTop: 8,
        padding: '10px 12px',
        borderRadius: 'var(--fc-r-md)',
        background: 'var(--fc-inset)',
        borderLeft: `3px solid ${state === 'failed' ? 'var(--fc-danger)' : state === 'success' ? 'var(--fc-primary)' : 'var(--fc-border)'}`,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div className='rt-mono' style={{ fontSize: 13, fontWeight: 700, minWidth: 0 }}>
          #{attempt.index + 1} · {execAttemptName(attempt)}
        </div>
        <TonalChip tone={state === 'success' ? 'success' : state === 'failed' ? 'danger' : state === 'running' ? 'primary' : 'neutral'}>
          {attemptLabel(row, attempt)}
        </TonalChip>
      </div>
      <div className='rt-chip-row'>
        {attempt.stickyHit ? <TonalChip tone='primary'>{t('命中粘性')}</TonalChip> : null}
        {attempt.status != null && attempt.status > 0 ? (
          <TonalChip tone={attempt.status >= 200 && attempt.status < 300 ? 'success' : 'danger'}>HTTP {attempt.status}</TonalChip>
        ) : null}
        {attempt.parallelBatch ? <TonalChip tone='neutral'>{t('并发批次 {id}', { id: attempt.parallelBatch })}</TonalChip> : null}
        {attempt.parallelOutcome ? (
          <TonalChip tone='neutral'>
            {attempt.parallelOutcome === 'winner'
              ? t('并发胜出')
              : attempt.parallelOutcome === 'cancelled'
                ? t('并发取消')
                : t('并发失败')}
          </TonalChip>
        ) : null}
      </div>
      <div className='rt-rule-meta' style={{ marginTop: 6 }}>
        {[
          providerText || null,
          attempt.model ? `模型 ${attempt.model}` : null,
          `${state === 'running' ? t('已用时') : t('本次用时')} ${formatDuration(duration)}`,
          responseMs != null ? `${t('响应到达')} +${formatDuration(responseMs)}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </div>
      {attempt.reason ? <div className='rt-hint' style={{ marginTop: 4 }}>{errorText(attempt.reason)}</div> : null}
      {attempt.error ? <div className='rt-hint-danger' style={{ marginTop: 4 }}>{errorText(attempt.error)}</div> : null}
      {attempt.notice ? <div className='rt-hint' style={{ marginTop: 4, color: 'var(--fc-warning)' }}>{errorText(attempt.notice)}</div> : null}

      {retries.length > 0 ? (
        <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--fc-divider)' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--fc-text-secondary)' }}>
            {t('同账号内部重试 {n} 次', { n: retries.length })}
          </div>
          {retries.map((retry, index) => (
            <div key={index} className='rt-hint' style={{ marginTop: 4 }}>
              {`#${index + 1} · ${retry.status ? `HTTP ${retry.status}` : '—'}`}
              {retry.delayMs != null ? ` · ${t('延迟')} ${formatDuration(retry.delayMs)}` : ''}
              {retry.error ? ` · ${errorText(retry.error, 160)}` : retry.reason ? ` · ${errorText(retry.reason, 120)}` : ''}
            </div>
          ))}
        </div>
      ) : null}

      {policy ? (
        <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--fc-divider)' }} className='rt-hint'>
          <div style={{ fontWeight: 700, color: 'var(--fc-text-secondary)' }}>{t('错误策略命中')}</div>
          <div style={{ marginTop: 2 }}>
            {[
              policy.ruleName || policy.ruleId || policy.kind || null,
              policy.action ? `${t('动作')}：${t(String(policy.action))}` : null,
              policyCooldown != null
                ? `${t('冷却')} ${formatDuration(policyCooldown)}${policyScope ? `（${policyScope}）` : ''}`
                : null,
              policyReason || null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function ReplayDetailView({
  row,
  now,
  notice,
  onOpenModelConfig,
}: {
  row: ReplayRow
  now: number
  notice: string
  onOpenModelConfig?: (scope: { model?: string; groupId?: string }) => void
}) {
  const [candidatesExpanded, setCandidatesExpanded] = useState(false)
  const [membersOpen, setMembersOpen] = useState(false)

  const carrier = execCarrier(row)
  const rewrite = requestRewrite(row)
  const attempts = traceAttempts(row)
  const accounts = execAccounts(row)
  const routeFailed = !isTraceRunning(row) && !isTraceSuccess(row) && !isTraceCancelled(row)
  const totalMs = isTraceRunning(row) ? Math.max(0, now - row.ts) : row.durationMs
  const running = isTraceRunning(row)

  const snapshot = row.route?.configSnapshot
  const strategy = snapshot?.strategy || row.route?.strategy
  const sticky = snapshot?.sticky || row.route?.sticky
  const priority = snapshot?.priority || row.route?.priority
  const members = snapshot?.members || []
  const queueMs = row.route?.localQueueWaitMs

  const noCandidates = !(row.route?.ordered?.length || 0) && !(row.attemptDetails && row.attemptDetails.length)
  const visibleAccounts = candidatesExpanded ? accounts : accounts.slice(0, 6)

  const handleOpenConfig = () => {
    if (!onOpenModelConfig) return
    const scope = snapshot?.scope ?? row.route?.scope
    onOpenModelConfig({ model: scope || undefined, groupId: snapshot?.groupId })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className='rt-rule-card' style={{ marginBottom: 0 }}>
        <div className='rt-rule-head' style={{ marginBottom: 6 }}>
          <div className='rt-mono' style={{ fontSize: 16, fontWeight: 700, minWidth: 0, flex: 1 }}>
            {requestModel(row)}
          </div>
          <TonalChip tone={statusTone(row)}>{requestStateLabel(row)}</TonalChip>
        </div>
        <div className='rt-chip-row' style={{ marginTop: 0 }}>
          {row.status > 0 ? (
            <TonalChip tone={row.status >= 200 && row.status < 300 ? 'success' : 'danger'}>HTTP {row.status}</TonalChip>
          ) : (
            <TonalChip tone='primary'>{tracePhase(row.phase)}</TonalChip>
          )}
          {row.isTest ? <TonalChip tone='neutral'>{t('测试请求')}</TonalChip> : null}
        </div>
        <div className='rt-rule-meta'>
          {t('客户端')}：{row.clientLabel || row.client || '—'} · {formatDateTime(row.ts)}
          {row.apiKeyName ? ` · API Key：${row.apiKeyName}` : ''}
        </div>
        {row.error && !running ? <div className='rt-error-box'>{errorText(row.error)}</div> : null}
        {notice ? <div className='rt-error-box'>{notice}</div> : null}
        <div className='rt-rule-actions' style={{ flexWrap: 'wrap' }}>
          <button
            type='button'
            className='fc-btn is-tonal is-sm'
            onClick={() => store.openSheet({ kind: 'requests' })}
          >
            {t('完整请求记录')}
          </button>
          {onOpenModelConfig ? (
            <button type='button' className='fc-btn is-sm' onClick={handleOpenConfig}>
              {t('查看当前配置')}
            </button>
          ) : null}
        </div>
      </div>

      {rewrite ? (
        <div className='rt-rule-card' style={{ marginBottom: 0 }}>
          {cardTitle(t('模型改写'), rewrite.label)}
          <div className='rt-hint'>{rewrite.detail}</div>
          <div className='rt-kv-grid'>
            <div className='rt-kv-cell'>
              <div className='rt-kv-k'>{t('客户端模型')}</div>
              <div className='rt-kv-v rt-mono' style={{ fontSize: 12 }}>{rewrite.from}</div>
            </div>
            <div className='rt-kv-cell'>
              <div className='rt-kv-k'>{t('实际使用')}</div>
              <div className='rt-kv-v rt-mono' style={{ fontSize: 12, color: 'var(--fc-primary)' }}>{rewrite.to}</div>
            </div>
          </div>
        </div>
      ) : null}

      <div className='rt-rule-card' style={{ marginBottom: 0 }}>
        <div className='rt-hint' style={{ color: 'var(--fc-text-secondary)', fontWeight: 600 }}>{carrier.label}</div>
        <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4, wordBreak: 'break-word' }}>{carrier.name}</div>
        <div className={routeFailed || (!carrier.carrying && !running && !isTraceCancelled(row)) ? 'rt-hint-danger' : 'rt-rule-meta'}>
          {carrier.reason}
        </div>
      </div>

      <div className='rt-rule-card' style={{ marginBottom: 0 }}>
        {cardTitle(t('执行耗时'), running ? t('进行中') : undefined)}
        <div className='rt-kv-grid' style={{ marginTop: 6 }}>
          <KvCell label={running ? t('已用时') : t('总耗时')} value={formatDuration(totalMs)} />
          <KvCell label={t('首帧')} value={formatDuration(row.firstResponseMs)} />
          <KvCell label={t('输出 tokens')} value={row.completionTokens != null ? String(row.completionTokens) : '—'} />
          {row.cacheReadTokens != null ? (
            <KvCell label={t('缓存读取 tokens')} value={String(row.cacheReadTokens)} />
          ) : null}
        </div>
        {attempts.length ? (
          <>
            <div className='rt-step-bar' role='img' aria-label={t('各次尝试耗时占比')}>
              {attempts.map(attempt => {
                const dur = attemptDurationMs(attempt)
                return (
                  <span
                    key={`${attempt.index}-${attempt.accountId || ''}`}
                    className={`rt-step-seg ${attemptBarClass(row, attempt)}`}
                    style={{ flexGrow: dur != null && dur > 0 ? dur : 1, flexBasis: 0, flexShrink: 1 }}
                  />
                )
              })}
            </div>
            {attempts.map(attempt => {
              const st = attemptState(row, attempt)
              const dur = st === 'running' && attempt.startedAt != null
                ? Math.max(0, now - attempt.startedAt)
                : attemptDurationMs(attempt)
              const responseMs =
                attempt.startedAt != null && attempt.responseAt != null
                  ? Math.max(0, attempt.responseAt - attempt.startedAt)
                  : null
              return (
                <div key={attempt.index} style={{ padding: '8px 0', borderTop: '1px solid var(--fc-divider)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5 }}>
                    <span className='rt-ellipsis' style={{ fontWeight: 600, minWidth: 0 }}>
                      {`#${attempt.index + 1} · ${execAttemptName(attempt)}`}
                    </span>
                    <span style={{ color: 'var(--fc-text-secondary)', flexShrink: 0 }}>{attemptLabel(row, attempt)}</span>
                  </div>
                  {attempt.model ? (
                    <div className='rt-hint rt-mono' style={{ marginTop: 2 }}>{attempt.model}</div>
                  ) : null}
                  <div className='rt-hint' style={{ marginTop: 2 }}>
                    {st === 'running'
                      ? `${t('进行中')} · ${formatDuration(dur)}`
                      : `${t('本次用时')} ${formatDuration(dur)}`}
                    {responseMs != null ? ` · ${t('响应到达')} +${formatDuration(responseMs)}` : ''}
                  </div>
                </div>
              )
            })}
          </>
        ) : (
          <div className='rt-hint' style={{ marginTop: 8 }}>
            {t('响应到达')} {formatDuration(row.firstResponseMs)} · {t('没有保存调用明细')}
          </div>
        )}
      </div>

      {attempts.length > 0 ? (
        <div className='rt-rule-card' style={{ marginBottom: 0 }}>
          {cardTitle(t('尝试详情'), t('共 {n} 次', { n: row.attempts ?? attempts.length }))}
          {attempts.map(attempt => (
            <AttemptDetailCard key={`${attempt.index}-${attempt.accountId || ''}`} row={row} attempt={attempt} now={now} />
          ))}
        </div>
      ) : null}

      <div className='rt-rule-card' style={{ marginBottom: 0 }}>
        {cardTitle(t('选路情况'), accounts.length ? t('{n} 个候选', { n: accounts.length }) : undefined)}
        {noCandidates || accounts.length === 0 ? (
          <div style={{ margin: '8px -12px -12px' }}>
            <EmptyBlock icon='route' title={t('没有保存候选快照')} />
          </div>
        ) : (
          <>
            {visibleAccounts.map(item => (
              <div
                key={item.key}
                className='rt-account-row'
                style={{ alignItems: 'flex-start', borderTop: '1px solid var(--fc-divider)' }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, wordBreak: 'break-word' }}>{item.name}</div>
                  <div className='rt-hint' style={{ marginTop: 2 }}>
                    {[item.provider, item.model].filter(Boolean).join(' · ')}
                  </div>
                  <div className='rt-hint' style={{ marginTop: 4, color: 'var(--fc-text-secondary)' }}>{item.reason}</div>
                </div>
                <div style={{ flexShrink: 0 }}>
                  <TonalChip tone={item.tone === 'accent' ? 'primary' : item.tone === 'fail' ? 'danger' : 'neutral'}>
                    {item.label}
                  </TonalChip>
                </div>
              </div>
            ))}
            {accounts.length > 6 ? (
              <div style={{ marginTop: 8, display: 'flex', justifyContent: 'center' }}>
                <button type='button' className='rt-link-btn' onClick={() => setCandidatesExpanded(prev => !prev)}>
                  {candidatesExpanded ? t('收起候选') : t('展开其余 {n} 个候选', { n: accounts.length - 6 })}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>

      <div className='rt-rule-card' style={{ marginBottom: 0 }}>
        {cardTitle(t('当时配置'))}
        <div className='rt-kv-grid' style={{ marginTop: 6 }}>
          <KvCell label={t('配置范围')} value={execScopeLabel(row)} />
          <KvCell label={t('选路方式')} value={strategyText(strategy)} />
          {sticky ? <KvCell label={t('会话粘性')} value={stickyText(sticky)} /> : null}
          {priority ? <KvCell label={t('生效优先级')} value={priorityText(priority)} /> : null}
          {row.route?.parallel?.enabled ? (
            <KvCell
              label={t('并发请求')}
              value={t('{n} 路 · 补位 {m}', {
                n: row.route.parallel.concurrency ?? 2,
                m: row.route.parallel.refillAttempts ?? 0,
              })}
            />
          ) : null}
          {queueMs ? (
            <KvCell
              label={t('本地排队')}
              value={`${formatDuration(queueMs)}${row.route?.localQueueReason ? ` · ${row.route.localQueueReason}` : ''}`}
            />
          ) : null}
          {row.upstreamModel ? <KvCell label={t('上游模型')} value={row.upstreamModel} mono wide /> : null}
        </div>
        {members.length > 0 ? (
          <div style={{ marginTop: 10, borderTop: '1px solid var(--fc-divider)', paddingTop: 8 }}>
            <button
              type='button'
              className='rt-link-btn'
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '4px 0' }}
              onClick={() => setMembersOpen(prev => !prev)}
              aria-expanded={membersOpen}
            >
              <span>{t('成员模型（{n}）', { n: members.length })}</span>
              <GlyphIcon name={membersOpen ? 'chevron-down' : 'chevron-right'} size={16} />
            </button>
            {membersOpen
              ? members.map(member => (
                  <div
                    key={member.id}
                    style={{ padding: '8px 0', borderTop: '1px solid var(--fc-divider)', marginTop: 4 }}
                  >
                    <div className='rt-mono' style={{ fontSize: 12.5, fontWeight: 700 }}>{member.model}</div>
                    <div className='rt-hint' style={{ marginTop: 2 }}>
                      {[
                        providerDisplayName(member.provider),
                        member.included ? t('参与本路由') : t('未参与'),
                        t('{n} 个账号', { n: member.accountCount }),
                      ].join(' · ')}
                    </div>
                  </div>
                ))
              : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

export function ReplayPanel({
  active,
  initialModel,
  onOpenModelConfig,
}: {
  active: boolean
  initialModel?: string
  onOpenModelConfig?: (scope: { model?: string; groupId?: string }) => void
}) {
  const pageVisible = usePageVisible()
  const runningActive = active && pageVisible

  const [minutesStr, setMinutesStr] = useState<string>('30')
  const minutes = Number(minutesStr) as WindowMinutes
  const [runningOnly, setRunningOnly] = useState(false)
  const scope: 'window' | 'running' = runningOnly ? 'running' : 'window'
  const [model, setModel] = useState(initialModel || '')
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [offset, setOffset] = useState(0)

  const [entries, setEntries] = useState<ReplayRow[]>([])
  const [matched, setMatched] = useState(0)
  const [dbAvailable, setDbAvailable] = useState(true)
  const [listError, setListError] = useState('')
  const [loading, setLoading] = useState(false)
  const [models, setModels] = useState<string[]>([])

  const listSeq = useRef(0)
  const reloadListRef = useRef<() => void>(() => {})

  const [detailRow, setDetailRow] = useState<ReplayRow | null>(null)
  const [detailTarget, setDetailTarget] = useState<{ id: string; ts: number; key: string } | null>(null)
  const [detailNotice, setDetailNotice] = useState('')
  const [now, setNow] = useState(() => Date.now())

  useBackLayer(active && Boolean(detailRow), () => {
    setDetailRow(null)
    setDetailTarget(null)
    setDetailNotice('')
  })

  useEffect(() => {
    setModel(initialModel || '')
    setOffset(0)
  }, [initialModel])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
      setOffset(0)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  // 模型候选：只看时间窗与活动范围，每 5 秒静默刷新
  useEffect(() => {
    if (!runningActive) return undefined
    let alive = true
    const load = async () => {
      try {
        const next = await fetchRoutingFlow({ minutes, scope, detail: 'models' })
        if (!alive || next.available === false) return
        setModels(next.models || [])
      } catch {
        // 候选清单失败保留上一次结果
      }
    }
    void load()
    const timer = window.setInterval(() => void load(), 5000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [runningActive, minutes, scope])

  // 请求列表：每 3 秒静默刷新当前页，递增序号防乱序覆盖
  useEffect(() => {
    if (!runningActive) return undefined
    let alive = true
    let pending = false
    const load = async (silent: boolean) => {
      if (pending) return
      pending = true
      const seq = ++listSeq.current
      if (!silent) setLoading(true)
      try {
        const next = await fetchRoutingFlow({
          model: model || undefined,
          minutes,
          scope,
          search: debouncedSearch || undefined,
          detail: 'requests',
          offset,
          limit: PAGE_SIZE,
        })
        if (!alive || seq !== listSeq.current) return
        if (next.available === false) {
          setDbAvailable(false)
          setEntries([])
          setMatched(0)
          setListError('')
          return
        }
        setDbAvailable(true)
        const rows = (next.entries || []).filter((entry): entry is ReplayRow => !('latest' in entry))
        const nextMatched = next.matched ?? rows.length
        const lastOffset = Math.max(0, Math.ceil(nextMatched / PAGE_SIZE) - 1) * PAGE_SIZE
        if (offset > lastOffset) {
          setOffset(lastOffset)
          return
        }
        setEntries(rows)
        setMatched(nextMatched)
        setListError('')
      } catch (error) {
        if (!alive || seq !== listSeq.current) return
        setListError(error instanceof Error ? error.message : String(error))
      } finally {
        pending = false
        if (alive && seq === listSeq.current) setLoading(false)
      }
    }
    reloadListRef.current = () => {
      void load(true)
    }
    void load(entries.length === 0)
    const timer = window.setInterval(() => void load(true), 3000)
    return () => {
      alive = false
      listSeq.current += 1
      window.clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runningActive, minutes, scope, model, debouncedSearch, offset])

  const detailId = detailTarget?.id
  const detailTs = detailTarget?.ts
  const detailKey = detailTarget?.key

  // 详情：打开拉取完整单条 trace，在途每 2.5 秒轮询直到请求结束
  useEffect(() => {
    if (!runningActive || detailId == null || detailTs == null || !detailKey) return undefined
    let alive = true
    let pending = false
    let finished = false
    let timer = 0
    const load = async () => {
      if (pending || finished) return
      pending = true
      try {
        const full = await fetchRoutingTraceRequest({ id: detailId, ts: detailTs })
        if (!alive) return
        setDetailRow(full)
        setDetailNotice('')
        if (!isTraceRunning(full)) {
          finished = true
          window.clearInterval(timer)
        }
      } catch (error) {
        if (!alive) return
        const is404 =
          (error instanceof ApiError && error.status === 404) ||
          (error instanceof Error && /\b404\b/.test(error.message))
        if (is404) {
          setDetailNotice(t('请求记录已删除或超过留存范围'))
          finished = true
          window.clearInterval(timer)
        } else {
          setDetailNotice(error instanceof Error ? error.message : String(error))
        }
      } finally {
        pending = false
      }
    }
    void load()
    timer = window.setInterval(() => void load(), 2500)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [runningActive, detailId, detailTs, detailKey])

  // 在途耗时每秒跳动
  useEffect(() => {
    if (!runningActive || !detailRow) return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [runningActive, detailRow])

  const openDetail = useCallback((row: ReplayRow) => {
    setDetailRow(row)
    setDetailTarget({ id: row.id, ts: row.ts, key: requestKey(row) })
    setDetailNotice('')
    setNow(Date.now())
  }, [])

  const closeDetail = useCallback(() => {
    setDetailRow(null)
    setDetailTarget(null)
    setDetailNotice('')
  }, [])

  const modelOptions = (() => {
    const seen = new Set<string>()
    const list: Array<{ value: string; label: string }> = [{ value: '', label: t('全部模型') }]
    for (const item of [...(model ? [model] : []), ...models]) {
      if (!item || seen.has(item)) continue
      seen.add(item)
      list.push({ value: item, label: item })
    }
    return list
  })()

  if (detailRow) {
    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 8 }}>
          <button type='button' className='fc-btn is-tonal is-sm' onClick={closeDetail}>
            {`‹ ${t('返回列表')}`}
          </button>
          <span className='rt-hint'>{isTraceRunning(detailRow) ? t('在途实时追踪中') : undefined}</span>
        </div>
        <ReplayDetailView
          key={detailTarget?.key || `${detailRow.id}:${detailRow.ts}`}
          row={detailRow}
          now={now}
          notice={detailNotice}
          onOpenModelConfig={onOpenModelConfig}
        />
      </div>
    )
  }

  const totalPages = Math.max(1, Math.ceil(matched / PAGE_SIZE))
  const currentPage = Math.min(totalPages, Math.floor(offset / PAGE_SIZE) + 1)
  const cardCursor: CSSProperties = { cursor: 'pointer' }

  const onCardKey = (event: KeyboardEvent<HTMLDivElement>, row: ReplayRow) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openDetail(row)
    }
  }

  return (
    <div>
      <div className='rt-rule-card' style={{ marginBottom: 12 }}>
        <div className='rt-field-label' style={{ marginBottom: 6 }}>{t('时间窗')}</div>
        <SegmentedControl<string>
          options={MINUTES_OPTIONS.map(m => ({ id: m, label: t('{n} 分钟', { n: Number(m) }) }))}
          value={minutesStr}
          onChange={next => {
            setMinutesStr(next)
            setOffset(0)
          }}
        />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, marginBottom: 8 }}>
          <span style={{ fontSize: 13, color: 'var(--fc-text)' }}>{t('仅看在途')}</span>
          <CommonSwitch
            checked={runningOnly}
            onChange={on => {
              setRunningOnly(on)
              setOffset(0)
            }}
          />
        </div>
        <SearchField value={searchInput} onChange={setSearchInput} placeholder={t('搜索请求、模型或账号')} />
        <div style={{ marginTop: 8 }}>
          <div className='rt-field-label' style={{ marginBottom: 4 }}>{t('模型筛选')}</div>
          <InlinePicker
            value={model}
            options={modelOptions}
            title={t('模型筛选')}
            placeholder={t('全部模型')}
            searchable
            searchPlaceholder={t('搜索模型')}
            onSelect={next => {
              setModel(next)
              setOffset(0)
            }}
          />
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, padding: '0 2px' }}>
        <span className='rt-hint' style={{ color: 'var(--fc-text-secondary)' }}>
          {t('共 {matched} 条 · 每 3 秒自动刷新', { matched })}
        </span>
        <button
          type='button'
          className='fc-tonal-icon-btn'
          style={{ width: 32, height: 32, padding: 0, flexShrink: 0, opacity: loading ? 0.6 : 1 }}
          disabled={loading}
          aria-label={t('刷新')}
          title={t('刷新')}
          onClick={() => reloadListRef.current()}
        >
          <GlyphIcon name='refresh' size={16} />
        </button>
      </div>

      {!dbAvailable ? (
        <EmptyBlock icon='database' title={t('请求记录数据库不可用')} description={t('请稍后重试或检查网关存储状态')} />
      ) : (
        <>
          {listError ? <div className='rt-error-box' role='alert'>{listError}</div> : null}
          {entries.length === 0 && loading ? (
            <div className='rt-hint' style={{ padding: '24px 0', textAlign: 'center' }}>{t('加载中…')}</div>
          ) : entries.length === 0 && !listError ? (
            <EmptyBlock icon='history' title={runningOnly ? t('当前没有在途请求') : t('没有匹配的请求')} />
          ) : (
            entries.map(row => {
              const rewrite = requestRewrite(row)
              const clock = new Date(row.ts).toLocaleTimeString('zh-CN', { hour12: false })
              const statusText = row.status === 0 ? tracePhase(row.phase) : `HTTP ${row.status}`
              return (
                <div
                  key={requestKey(row)}
                  className='rt-rule-card'
                  role='button'
                  tabIndex={0}
                  style={cardCursor}
                  onClick={() => openDetail(row)}
                  onKeyDown={event => onCardKey(event, row)}
                >
                  <div className='rt-rule-head' style={{ alignItems: 'center', marginBottom: 6 }}>
                    <span className='rt-mono' style={{ fontSize: 14, fontWeight: 700, minWidth: 0, flex: 1 }}>
                      {requestModel(row)}
                    </span>
                    <div style={{ flexShrink: 0 }}>
                      <TonalChip tone={statusTone(row)}>{requestStateLabel(row)}</TonalChip>
                    </div>
                  </div>
                  <div className='rt-rule-meta' style={{ marginTop: 0 }}>
                    {`${clock} · ${providerDisplayName(row.provider, row.providerLabel)} · ${row.accountName || '—'} · ${statusText}`}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--fc-text-secondary)',
                      marginTop: 6,
                      lineHeight: 1.5,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      wordBreak: 'break-word',
                    }}
                  >
                    {requestSummary(row)}
                  </div>
                  {rewrite ? (
                    <div className='rt-chip-row'>
                      <TonalChip tone='neutral'>{t('改写：{label}', { label: rewrite.label })}</TonalChip>
                    </div>
                  ) : null}
                </div>
              )
            })
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4, marginBottom: 12 }}>
            <button
              type='button'
              className='fc-btn is-sm'
              disabled={offset === 0 || loading}
              onClick={() => setOffset(prev => Math.max(0, prev - PAGE_SIZE))}
            >
              {t('上一页')}
            </button>
            <span className='rt-hint' style={{ color: 'var(--fc-text-secondary)' }}>
              {t('第 {x} / {y} 页', { x: currentPage, y: totalPages })}
            </span>
            <button
              type='button'
              className='fc-btn is-sm'
              disabled={loading || offset + PAGE_SIZE >= matched}
              onClick={() => setOffset(prev => prev + PAGE_SIZE)}
            >
              {t('下一页')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
