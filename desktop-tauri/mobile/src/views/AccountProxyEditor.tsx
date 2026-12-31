import { useEffect, useMemo, useState } from 'react'
import { fetchProxyPool, type ProxyPoolItem } from '../core/api'
import { apiCall } from '../core/client'
import { store } from '../core/store'
import { BottomSheet, CommonCard, CommonSwitch, SegmentedControl } from '../ui/components'
import { InlinePicker } from './models/shared'

type ProxyPayload =
  | null
  | { source: 'direct' }
  | { source: 'pool'; proxyId: string }
  | { source: 'rotate'; all: boolean; proxyIds?: string[] }
  | { source: 'clash'; listenerUid: string }
  | {
      source: 'custom'
      protocol: 'http' | 'socks5'
      host: string
      port: number
      username: string
      password: string
      nonDirect?: boolean
    }

type ProxyMode = 'system' | 'direct' | 'pool' | 'rotate' | 'custom' | 'clash'

type Draft = {
  mode: ProxyMode
  proxyId: string
  rotateAll: boolean
  rotateIds: string[]
  listenerUid: string
  protocol: 'http' | 'socks5'
  host: string
  port: string
  username: string
  password: string
  nonDirect: boolean
}

function draftFromProxy(proxy: unknown): Draft {
  const record = (proxy && typeof proxy === 'object' ? proxy : {}) as Record<string, any>
  const config = (record.config && typeof record.config === 'object' ? record.config : {}) as Record<string, any>
  const source = String(config.source || record.source || 'system')
  const mode: ProxyMode =
    source === 'direct'
      ? 'direct'
      : source === 'pool'
        ? 'pool'
        : source === 'rotate'
          ? 'rotate'
          : source === 'custom'
            ? 'custom'
            : source === 'clash'
              ? 'clash'
              : 'system'
  return {
    mode,
    proxyId: String(config.proxyId || record.id || ''),
    rotateAll: config.all !== false,
    rotateIds: Array.isArray(config.proxyIds) ? config.proxyIds.map(String) : [],
    listenerUid: String(config.listenerUid || ''),
    protocol: config.protocol === 'socks5' ? 'socks5' : 'http',
    host: config.host ? String(config.host) : '',
    port: config.port === undefined || config.port === null ? '' : String(config.port),
    username: config.username ? String(config.username) : '',
    password: config.password ? String(config.password) : '',
    nonDirect: config.nonDirect === true,
  }
}

function payloadFromDraft(draft: Draft): ProxyPayload {
  if (draft.mode === 'system') return null
  if (draft.mode === 'direct') return { source: 'direct' }
  if (draft.mode === 'pool') {
    if (!draft.proxyId) throw new Error('请先选择已保存的代理（也可选自定义地址）')
    return { source: 'pool', proxyId: draft.proxyId }
  }
  if (draft.mode === 'rotate') {
    if (draft.rotateAll) return { source: 'rotate', all: true }
    if (!draft.rotateIds.length) throw new Error('轮询至少要选择一条代理（或改选全部启用代理）')
    return { source: 'rotate', all: false, proxyIds: [...draft.rotateIds] }
  }
  if (draft.mode === 'clash') {
    if (!draft.listenerUid) throw new Error('EasyClash 出口无效，请改用其他代理方式')
    return { source: 'clash', listenerUid: draft.listenerUid }
  }
  const host = draft.host.trim()
  const port = Number(draft.port)
  if (!host) throw new Error('请填写代理主机地址（host 或 IP）')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('代理端口必须是 1–65535 的整数')
  return {
    source: 'custom',
    protocol: draft.protocol,
    host,
    port,
    username: draft.username.trim(),
    password: draft.password,
    nonDirect: draft.nonDirect,
  }
}

export function proxySummaryText(proxy: unknown, pool: ProxyPoolItem[]): string {
  const draft = draftFromProxy(proxy)
  switch (draft.mode) {
    case 'direct':
      return '直连'
    case 'pool': {
      const hit = pool.find(p => p.id === draft.proxyId)
      return hit ? `代理池：${hit.name || `${hit.protocol}://${hit.host}:${hit.port}`}` : '代理池条目'
    }
    case 'rotate':
      return draft.rotateAll ? '代理轮换：全部启用代理' : `代理轮换：${draft.rotateIds.length} 条`
    case 'custom':
      return `自定义：${draft.protocol}://${draft.host}:${draft.port}`
    case 'clash':
      return 'EasyClash 出口'
    default:
      return '系统代理'
  }
}

export function AccountProxyForm({
  initialProxy,
  onSubmit,
  busy = false,
  submitLabel = '保存代理设置',
}: {
  initialProxy?: unknown
  onSubmit: (payload: ProxyPayload) => Promise<void>
  busy?: boolean
  submitLabel?: string
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFromProxy(initialProxy))
  const [pool, setPool] = useState<ProxyPoolItem[] | null>(null)
  const [localBusy, setLocalBusy] = useState(false)
  const [testText, setTestText] = useState('')
  const [testOk, setTestOk] = useState<boolean | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchProxyPool()
      .then(res => { if (!cancelled) setPool((res.items || []).filter(p => p.enabled !== false)) })
      .catch(() => { if (!cancelled) setPool([]) })
    return () => { cancelled = true }
  }, [])
  const poolItems = useMemo(() => pool || [], [pool])
  const running = busy || localBusy

  const runTest = async () => {
    if (running) return
    let payload: ProxyPayload
    try {
      payload = payloadFromDraft(draft)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '代理参数不完整', 'danger')
      return
    }
    setLocalBusy(true)
    setTestText('正在通过该代理测试出口…')
    setTestOk(null)
    try {
      const res = await apiCall<{
        success?: boolean
        status?: number | string
        ip?: string
        durationMs?: number | string
        error?: string
      }>('/api/proxies/test', { method: 'POST', body: { proxy: payload } })
      if (res?.success) {
        setTestOk(true)
        setTestText(
          `✅ 出口可用${res.status ? ` · HTTP ${res.status}` : ''}${res.ip ? ` · 出口 IP ${res.ip}` : ''}${res.durationMs !== undefined ? ` · ${res.durationMs}ms` : ''}`,
        )
      } else {
        setTestOk(false)
        setTestText(`❌ ${res?.error || (res?.status ? `HTTP ${res.status}` : '连接失败')}`)
      }
    } catch (err) {
      setTestOk(false)
      setTestText(`❌ ${err instanceof Error ? err.message : '测试失败'}`)
    } finally {
      setLocalBusy(false)
    }
  }

  const runSubmit = async () => {
    if (running) return
    let payload: ProxyPayload
    try {
      payload = payloadFromDraft(draft)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '代理参数不完整', 'danger')
      return
    }
    setLocalBusy(true)
    try {
      await onSubmit(payload)
    } finally {
      setLocalBusy(false)
    }
  }

  const modeOptions: Array<{ value: ProxyMode; label: string }> = [
    { value: 'system', label: '系统代理' },
    { value: 'direct', label: '直连' },
    { value: 'pool', label: '代理池' },
    { value: 'rotate', label: '代理轮换' },
    { value: 'custom', label: '自定义' },
    ...(draft.mode === 'clash' ? [{ value: 'clash' as ProxyMode, label: 'EasyClash' }] : []),
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
      <InlinePicker
        value={draft.mode}
        options={modeOptions}
        title='选择出站代理方式'
        onSelect={next => setDraft(d => ({ ...d, mode: next as ProxyMode }))}
      />

      {draft.mode === 'pool' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <InlinePicker
            value={draft.proxyId}
            options={[
              { value: '', label: poolItems.length ? '请选择代理池条目…' : '（代理池暂无已启用条目）' },
              ...poolItems.map(p => ({
                value: p.id,
                label: p.name || `${p.protocol}://${p.host}:${p.port}`,
              })),
            ]}
            title='选择代理池条目'
            onSelect={next => setDraft(d => ({ ...d, proxyId: next }))}
          />
          {!poolItems.length ? (
            <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>
              代理池为空时可在「自定义」里直接填写代理地址。
            </div>
          ) : null}
        </div>
      ) : null}

      {draft.mode === 'rotate' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>全部启用的代理参与轮换</span>
            <CommonSwitch checked={draft.rotateAll} onChange={next => setDraft(d => ({ ...d, rotateAll: next }))} />
          </div>
          {!draft.rotateAll ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {poolItems.map(p => {
                const selected = draft.rotateIds.includes(p.id)
                const label = p.name || `${p.protocol}://${p.host}:${p.port}`
                return (
                  <button
                    key={p.id}
                    type='button'
                    className={`fc-filter-pill ${selected ? 'is-active' : ''}`}
                    onClick={() =>
                      setDraft(d => ({
                        ...d,
                        rotateIds: selected ? d.rotateIds.filter(id => id !== p.id) : [...d.rotateIds, p.id],
                      }))
                    }
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {draft.mode === 'custom' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <SegmentedControl
            value={draft.protocol}
            options={[
              { id: 'http', label: 'HTTP / HTTPS' },
              { id: 'socks5', label: 'SOCKS5' },
            ]}
            onChange={next => setDraft(d => ({ ...d, protocol: next }))}
            inCard
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type='text'
              className='fc-input'
              style={{ flex: 1, minWidth: 0 }}
              value={draft.host}
              onChange={e => setDraft(d => ({ ...d, host: e.target.value }))}
              placeholder='代理主机（IP 或域名）'
              autoCapitalize='off'
              autoCorrect='off'
            />
            <input
              type='number'
              className='fc-input'
              style={{ width: 96, flex: 'none' }}
              value={draft.port}
              onChange={e => setDraft(d => ({ ...d, port: e.target.value }))}
              placeholder='端口'
            />
          </div>
          <input
            type='text'
            className='fc-input'
            value={draft.username}
            onChange={e => setDraft(d => ({ ...d, username: e.target.value }))}
            placeholder='用户名（选填）'
            autoCapitalize='off'
            autoCorrect='off'
          />
          <input
            type='password'
            className='fc-input'
            value={draft.password}
            onChange={e => setDraft(d => ({ ...d, password: e.target.value }))}
            placeholder='密码（选填）'
          />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>强制走代理（连接失败时不回退直连）</span>
            <CommonSwitch checked={draft.nonDirect} onChange={next => setDraft(d => ({ ...d, nonDirect: next }))} />
          </div>
        </div>
      ) : null}

      {draft.mode === 'clash' ? (
        <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>
          当前使用 EasyClash 出口（listenerUid: <span className='fc-mono'>{draft.listenerUid}</span>）。在安卓本地网关通常不可用，建议改选系统代理、直连或自定义地址。
        </div>
      ) : null}

      {testText ? (
        <div
          style={{
            fontSize: 12,
            lineHeight: 1.5,
            color: testOk === true ? 'var(--fc-success)' : testOk === false ? 'var(--fc-danger)' : 'var(--fc-text-secondary)',
          }}
        >
          {testText}
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type='button'
          className='fc-btn is-tonal'
          style={{ flex: 1 }}
          disabled={running}
          onClick={() => void runTest()}
        >
          测试连通
        </button>
        <button
          type='button'
          className='fc-btn is-primary'
          style={{ flex: 2 }}
          disabled={running}
          onClick={() => void runSubmit()}
        >
          {localBusy ? '处理中…' : submitLabel}
        </button>
      </div>
    </div>
  )
}

export function AccountsBatchProxySheet({
  accounts,
  onClose,
}: {
  accounts: Array<{ id: string; provider?: string; name?: string; nickname?: string; proxy?: unknown }>
  onClose: () => void
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [pool, setPool] = useState<ProxyPoolItem[]>([])
  const [batchFailure, setBatchFailure] = useState<{ okCount: number; failCount: number; errors: string[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchProxyPool()
      .then(res => { if (!cancelled) setPool(res.items || []) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  const allSelected = accounts.length > 0 && selectedIds.length === accounts.length

  return (
    <BottomSheet open title='批量设置代理' onClose={onClose}>
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700 }}>1. 选择账号（已选 {selectedIds.length} / {accounts.length}）</div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type='button' className='rt-link-btn' onClick={() => setSelectedIds(accounts.map(a => a.id))}>
              {allSelected ? '已全选' : '全选'}
            </button>
            <button type='button' className='rt-link-btn' onClick={() => setSelectedIds([])}>
              清空
            </button>
          </div>
        </div>
        <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {accounts.map(acc => {
            const checked = selectedIds.includes(acc.id)
            return (
              <label
                key={acc.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: checked ? 'var(--fc-primary-soft, var(--fc-block))' : 'var(--fc-block)',
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                <input
                  type='checkbox'
                  checked={checked}
                  onChange={() =>
                    setSelectedIds(ids => (ids.includes(acc.id) ? ids.filter(id => id !== acc.id) : [...ids, acc.id]))
                  }
                />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {acc.nickname || acc.name || acc.id}
                  <span style={{ color: 'var(--fc-text-tertiary)', fontSize: 11.5 }}>
                    {' '}· {proxySummaryText(acc.proxy, pool)}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
      </CommonCard>

      <CommonCard>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>2. 选择目标代理</div>
        <AccountProxyForm
          initialProxy={null}
          submitLabel={`应用到所选账号（${selectedIds.length}）`}
          onSubmit={async proxyPayload => {
            if (!selectedIds.length) {
              store.toast('请先勾选要修改的账号', 'danger')
              return
            }
            const res = await apiCall<{ ok?: Array<unknown>; failed?: Array<{ id: string; error: string }> }>('/api/accounts/batch', {
              method: 'POST',
              body: { action: 'proxy', ids: selectedIds, proxy: proxyPayload },
            })
            const failedList = Array.isArray(res?.failed) ? res.failed : []
            const failCount = failedList.length
            const okCount = Array.isArray(res?.ok) ? res.ok.length : (failCount === 0 ? selectedIds.length : 0)
            if (failCount === 0) {
              setBatchFailure(null)
              store.toast(`批量代理已更新：成功 ${okCount}`, 'success')
              await store.refresh(true).catch(() => {})
              onClose()
            } else {
              const failedIds = failedList.map(item => item.id).filter(Boolean)
              if (failedIds.length) setSelectedIds(failedIds)
              const errors = failedList.map(item => item.error).filter(Boolean).slice(0, 3)
              setBatchFailure({ okCount, failCount, errors })
              store.toast(`批量代理部分失败：成功 ${okCount} · 失败 ${failCount}`, 'danger')
              await store.refresh(true).catch(() => {})
            }
          }}
        />
        {batchFailure ? (
          <div style={{ marginTop: 10, fontSize: 12.5, color: 'var(--fc-danger)', lineHeight: 1.5 }}>
            <div>部分账号设置失败：成功 {batchFailure.okCount} 个，失败 {batchFailure.failCount} 个（已为你勾选失败账号，可直接重试）</div>
            {batchFailure.errors.map((msg, idx) => (
              <div key={idx}>· {msg}</div>
            ))}
          </div>
        ) : null}
      </CommonCard>
    </BottomSheet>
  )
}
