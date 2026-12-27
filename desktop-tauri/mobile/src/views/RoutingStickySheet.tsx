import { useCallback, useEffect, useState } from 'react'
import {
  fetchRoutingStickyCandidates,
  rebindRoutingSticky,
  type StickyCandidate,
  type StickyCandidatesResponse,
} from '../core/api-routing-config'
import { clearRoutingSticky, fetchRoutingSticky, type StickyEntry } from '../core/api-routing'
import { formatDateTime, formatDuration, providerDisplayName } from '../core/format'
import { t } from '../core/i18n'
import { store } from '../core/store'
import { CommonCard, EmptyBlock, SearchField, TonalChip } from '../ui/components'
import { AppModal } from './models/shared'

const STICKY_PAGE_SIZE = 50

const STICKY_NAMES: Record<string, string> = {
  auto: '自动识别',
  session: '整段会话固定',
  turn: '单轮工具链固定',
  off: '关闭粘性',
}

export function RoutingStickySheet({
  open,
  model,
  onClose,
  onChanged,
}: {
  open: boolean
  model?: string
  onClose: () => void
  onChanged?: () => void
}) {
  const [entries, setEntries] = useState<StickyEntry[]>([])
  const [mode, setMode] = useState('')
  const [now, setNow] = useState(Date.now())
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(STICKY_PAGE_SIZE)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [rebindTarget, setRebindTarget] = useState<StickyEntry | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchRoutingSticky(model || undefined)
      setEntries(res.entries || [])
      setMode(res.sticky || '')
      setOffset((res.now || Date.now()) - Date.now())
      setNow(res.now || Date.now())
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('读取粘性会话失败'), 'danger')
    } finally {
      setLoading(false)
    }
  }, [model])

  useEffect(() => {
    if (!open) return
    setShown(STICKY_PAGE_SIZE)
    void load()
  }, [open, load])

  useEffect(() => {
    setShown(STICKY_PAGE_SIZE)
  }, [search])

  useEffect(() => {
    if (!open) return
    const timer = window.setInterval(() => setNow(Date.now() + offset), 1000)
    return () => window.clearInterval(timer)
  }, [open, offset])

  const active = entries.filter(e => e.expiresAt > now)
  const q = search.trim().toLowerCase()
  const visible = q
    ? active.filter(e =>
        `${e.model} ${e.accountName} ${e.provider} ${e.providerLabel} ${e.source} ${e.keyPreview}`
          .toLowerCase()
          .includes(q),
      )
    : active
  const displayed = visible.slice(0, shown)

  const handleClear = async (entry?: StickyEntry) => {
    if (busy) return
    setBusy(true)
    try {
      const res = await clearRoutingSticky(
        entry ? { id: entry.id, model: entry.model } : model?.trim() ? { model: model.trim() } : { all: true },
      )
      store.toast(t('已解除 {n} 条会话绑定', { n: res.cleared ?? 0 }), 'success')
      await load()
      onChanged?.()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('解除失败'), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <AppModal
        open={open}
        title={t('活跃粘性会话')}
        onClose={onClose}
        actions={
          <button type='button' className='fc-btn is-sm is-pill' disabled={loading || busy} onClick={() => void load()}>
            {t('刷新')}
          </button>
        }
        fixedHeader={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <TonalChip tone='primary'>{t(STICKY_NAMES[mode] || mode || '自动识别')}</TonalChip>
              <span style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                {model ? t('范围：{model} · ', { model }) : ''}
                {t('{n} 条活跃绑定', { n: active.length })}
              </span>
            </div>
            <SearchField inSheet value={search} onChange={setSearch} placeholder={t('搜索模型、账号或来源…')} />
          </div>
        }
        footer={
          <div style={{ display: 'flex', gap: 10, width: '100%' }}>
            <button
              type='button'
              className='fc-btn is-danger'
              style={{ flex: 1 }}
              disabled={busy || !active.length}
              onClick={() => void handleClear()}
            >
              {t('解除全部绑定')}
            </button>
            <button type='button' className='fc-btn is-primary' style={{ flex: 1 }} onClick={onClose}>
              {t('完成')}
            </button>
          </div>
        }
      >
        {mode === 'off' || mode === 'turn' ? (
          <CommonCard>
            <div style={{ fontSize: 12.5, color: 'var(--fc-warning)' }}>
              {t('当前粘性档位不跨请求保留绑定，因此没有活跃记录。')}
            </div>
          </CommonCard>
        ) : null}

        {loading && !visible.length ? (
          <EmptyBlock icon='clock' title={t('正在加载粘性会话…')} />
        ) : !visible.length ? (
          <EmptyBlock
            icon='route'
            title={search ? t('没有匹配的绑定') : t('当前暂无活跃会话绑定')}
            description={t('解除绑定不会关闭会话或清理历史，仅让下一次请求重新选号')}
          />
        ) : (
          <>
            {displayed.map(entry => (
              <CommonCard key={entry.id}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 700 }}>{entry.accountName}</div>
                    <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)', marginTop: 2 }}>
                      {providerDisplayName(entry.provider, entry.providerLabel)} · <span className='fc-mono'>{entry.model}</span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type='button'
                      className='fc-btn is-sm is-primary'
                      disabled={busy}
                      onClick={() => setRebindTarget(entry)}
                    >
                      {t('改绑')}
                    </button>
                    <button
                      type='button'
                      className='fc-btn is-sm is-tonal'
                      disabled={busy}
                      onClick={() => void handleClear(entry)}
                    >
                      {t('解除')}
                    </button>
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8, alignItems: 'center' }}>
                  <TonalChip>{entry.source === 'content-hash' ? t('内容哈希') : entry.source}</TonalChip>
                  {entry.keyPreview ? <TonalChip>{entry.keyPreview}</TonalChip> : null}
                  <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>
                    {t('命中 {n} 次', { n: entry.hits })} · {t('剩余 {d}', { d: formatDuration(entry.expiresAt - now) })}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', marginTop: 4 }}>
                  {t('最近使用')}：{formatDateTime(entry.lastSeen)}
                </div>
              </CommonCard>
            ))}
            {visible.length > displayed.length ? (
              <button
                type='button'
                className='fc-btn is-tonal is-sm'
                style={{ width: '100%' }}
                onClick={() => setShown(count => count + STICKY_PAGE_SIZE)}
              >
                {t('加载更多（已显示 {shown} / {total}）', { shown: displayed.length, total: visible.length })}
              </button>
            ) : null}
          </>
        )}
      </AppModal>

      {rebindTarget && open ? (
        <StickyRebindModal
          entry={rebindTarget}
          onClose={() => setRebindTarget(null)}
          onRebound={async () => {
            setRebindTarget(null)
            await load()
            onChanged?.()
          }}
        />
      ) : null}
    </>
  )
}

const CANDIDATE_STATE_LABEL: Record<string, string> = {
  usable: '可用',
  cooldown: '限流冷却中',
  'limiter-deprioritized': '降级兜底中',
  'limiter-blocked': '限制器拦截',
  disabled: '已禁用',
  'no-credentials': '无凭证',
  'model-unavailable': '模型不可用',
}

function candidateTone(item: StickyCandidate): 'success' | 'warning' | 'danger' | 'neutral' {
  if (item.state === 'usable') return 'success'
  if (item.state === 'cooldown' || item.state === 'limiter-deprioritized') return 'warning'
  if (item.state === 'limiter-blocked') return 'neutral'
  return 'danger'
}

function StickyRebindModal({
  entry,
  onClose,
  onRebound,
}: {
  entry: StickyEntry
  onClose: () => void
  onRebound: () => void | Promise<void>
}) {
  const [data, setData] = useState<StickyCandidatesResponse | null>(null)
  const [selected, setSelected] = useState('')
  const [search, setSearch] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetchRoutingStickyCandidates(entry.id)
      setData(res)
      setSelected(current => (current && res.candidates.some(c => c.candidateId === current) ? current : res.currentCandidateId || ''))
    } catch (err) {
      setError(err instanceof Error ? err.message : t('读取可改绑账号失败'))
    } finally {
      setLoading(false)
    }
  }, [entry.id])

  useEffect(() => {
    void load()
  }, [load])

  const q = search.trim().toLowerCase()
  const filtered = (data?.candidates || []).filter(
    item =>
      !q ||
      `${item.accountName} ${item.provider} ${item.providerLabel} ${item.targetModel}`.toLowerCase().includes(q),
  )
  const groups: Array<{ provider: string; label: string; rows: StickyCandidate[] }> = []
  const groupIndex = new Map<string, number>()
  for (const item of filtered) {
    let idx = groupIndex.get(item.provider)
    if (idx === undefined) {
      idx = groups.length
      groups.push({ provider: item.provider, label: providerDisplayName(item.provider, item.providerLabel), rows: [] })
      groupIndex.set(item.provider, idx)
    }
    groups[idx].rows.push(item)
  }

  const submit = async () => {
    const target = data?.candidates.find(c => c.candidateId === selected)
    if (!target || !target.selectable || submitting) return
    setSubmitting(true)
    setError('')
    try {
      await rebindRoutingSticky({ id: entry.id, candidateId: target.candidateId })
      store.toast(t('已把会话改绑到 {account}', { account: target.accountName }), 'success')
      await onRebound()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('改绑失败'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppModal
      open
      title={t('强制改绑会话粘滞')}
      onClose={onClose}
      blockClose={submitting}
      actions={
        <button type='button' className='fc-btn is-sm is-tonal' disabled={loading || submitting} onClick={() => void load()}>
          {t('刷新')}
        </button>
      }
      fixedHeader={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className='rt-kv-grid' style={{ marginTop: 0 }}>
            <div className='rt-kv-cell'>
              <div className='rt-kv-k'>{t('原请求模型')}</div>
              <div className='rt-kv-v rt-mono' style={{ fontSize: 12 }}>{data?.model || entry.model}</div>
            </div>
            <div className='rt-kv-cell'>
              <div className='rt-kv-k'>{t('当前绑定')}</div>
              <div className='rt-kv-v rt-ellipsis'>{entry.accountName}</div>
            </div>
          </div>
          <div className='rt-hint'>
            {t('网关 Key：{key}', { key: data?.apiKeyName || entry.keyPreview || t('默认 Key') })}
            {data?.groupName ? ` · ${t('路由组')}：${data.groupName}` : ''}
            {data?.keyStatus === 'disabled' ? ` · ${t('Key 已禁用')}` : data?.keyStatus === 'missing' ? ` · ${t('Key 已删除')}` : ''}
          </div>
          {data?.notice ? <div className='rt-hint-warn'>{data.notice}</div> : null}
          <SearchField inSheet value={search} onChange={setSearch} placeholder={t('搜索提供商、账号或目标模型…')} />
        </div>
      }
      footer={
        <div style={{ display: 'flex', gap: 10, width: '100%' }}>
          <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={submitting} onClick={onClose}>
            {t('取消')}
          </button>
          <button
            type='button'
            className='fc-btn is-primary'
            style={{ flex: 1.6 }}
            disabled={submitting || !selected || !(data?.candidates || []).find(c => c.candidateId === selected)?.selectable}
            onClick={() => void submit()}
          >
            {submitting ? t('正在改绑…') : t('确认改绑')}
          </button>
        </div>
      }
    >
      {error ? (
        <div className='rt-error-box'>
          {error}
          <button type='button' className='rt-link-btn' style={{ marginLeft: 8 }} onClick={() => void load()}>
            {t('重试')}
          </button>
        </div>
      ) : null}
      {loading && !data ? <EmptyBlock icon='clock' title={t('正在加载可改绑账号…')} /> : null}
      {!loading && !error && groups.length === 0 ? (
        <EmptyBlock icon='accounts' title={search ? t('没有匹配的候选账号') : t('当前没有可供改绑的兼容账号')} />
      ) : null}
      {groups.map(group => {
        const isCollapsed = !q && collapsed[group.provider]
        return (
          <div key={group.provider} style={{ marginBottom: 10 }}>
            <div
              className='fc-list-item is-clickable'
              onClick={() => setCollapsed(c => ({ ...c, [group.provider]: !c[group.provider] }))}
              style={{ padding: '8px 4px' }}
            >
              <div className='fc-list-body'>
                <div className='fc-list-title'>{group.label}</div>
              </div>
              <TonalChip>{group.rows.length}</TonalChip>
            </div>
            {!isCollapsed
              ? group.rows.map(item => {
                  const active = selected === item.candidateId
                  return (
                    <div
                      key={item.candidateId}
                      className='rt-account-row'
                      style={{
                        padding: '10px',
                        borderRadius: 'var(--fc-r-md)',
                        background: active ? 'var(--fc-primary-soft)' : undefined,
                        opacity: item.selectable ? 1 : 0.55,
                        cursor: item.selectable ? 'pointer' : 'default',
                        marginBottom: 4,
                      }}
                      onClick={() => {
                        if (item.selectable) setSelected(item.candidateId)
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                          {active ? '● ' : '○ '}
                          {item.accountName}
                          {item.current ? `（${t('当前绑定')}）` : ''}
                        </div>
                        <div className='rt-hint rt-ellipsis'>
                          {t('目标模型：{model}', { model: item.targetModel })}
                          {item.viaMapping ? ` · ${t('经别名映射')}` : ''}
                        </div>
                        {item.reason && (!item.selectable || item.state === 'cooldown' || item.state === 'limiter-deprioritized') ? (
                          <div className='rt-hint' style={{ color: item.selectable ? 'var(--fc-warning)' : 'var(--fc-danger)', marginTop: 2 }}>
                            {item.reason}
                          </div>
                        ) : null}
                      </div>
                      <TonalChip tone={candidateTone(item)}>{t(CANDIDATE_STATE_LABEL[item.state] || item.state)}</TonalChip>
                    </div>
                  )
                })
              : null}
          </div>
        )
      })}
    </AppModal>
  )
}
