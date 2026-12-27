import { useEffect, useState } from 'react'
import {
  createProxyPoolItem,
  fetchProxyPool,
  fetchProxySettings,
  proxyDraftToPayload,
  removeProxyPoolItem,
  saveProxySettings,
  setProxyPoolItemEnabled,
  testProxyDraft,
  testProxyPoolItem,
  updateProxyPoolItem,
  type ProxyDraftInput,
  type ProxyPoolItem,
} from '../../core/api-proxy-backup-cloud'
import { store } from '../../core/store'
import { CommonCard, CommonSwitch, SectionHeader, TonalChip } from '../../ui/components'
import { SheetFooterButton, SheetLoadState, SheetShell } from '../web-settings/shared'

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function emptyDraft(): ProxyDraftInput {
  return {
    name: '',
    protocol: 'http',
    host: '',
    port: 7890,
    username: '',
    password: '',
    enabled: true,
    nonDirect: false,
  }
}

/**
 * 「代理」分类详情面板：代理池节点管理 + 连通性测试网址设置。
 * 用 SheetShell embedded 包装，独立打开或嵌在分类详情里都可。
 */
export function ProxyPoolPanel({
  embedded = true,
  onClose = () => {},
}: {
  embedded?: boolean
  onClose?: () => void
}) {
  const [items, setItems] = useState<ProxyPoolItem[] | null>(null)
  const [testUrl, setTestUrl] = useState('')
  const [defaultTestUrl, setDefaultTestUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<ProxyDraftInput>(emptyDraft)
  const [useAuth, setUseAuth] = useState(false)
  const [draftStatus, setDraftStatus] = useState('')

  const applyItems = (nextItems?: ProxyPoolItem[]) => {
    if (Array.isArray(nextItems)) setItems(nextItems)
  }

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [pool, settings] = await Promise.all([
        fetchProxyPool(),
        fetchProxySettings().catch(() => ({}) as { testUrl?: string; defaults?: { testUrl?: string } }),
      ])
      setItems(Array.isArray(pool.items) ? pool.items : [])
      setTestUrl(settings.testUrl || settings.defaults?.testUrl || '')
      setDefaultTestUrl(settings.defaults?.testUrl || '')
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const openCreate = () => {
    setEditingId(null)
    setDraft(emptyDraft())
    setUseAuth(false)
    setDraftStatus('')
    setFormOpen(true)
  }

  const openEdit = (item: ProxyPoolItem) => {
    setEditingId(item.id)
    setDraft({
      name: item.name || '',
      protocol: item.protocol === 'socks5' ? 'socks5' : 'http',
      host: item.host || '',
      port: item.port || 7890,
      username: item.username || '',
      password: item.password || '',
      enabled: item.enabled !== false,
      nonDirect: item.nonDirect === true,
    })
    setUseAuth(Boolean(item.username || item.password))
    setDraftStatus('')
    setFormOpen(true)
  }

  const patchDraft = (patch: Partial<ProxyDraftInput>) => {
    setDraft(prev => ({ ...prev, ...patch }))
    setDraftStatus('')
  }

  const runTestDraft = async () => {
    if (busy) return
    try {
      const payload = proxyDraftToPayload({
        ...draft,
        username: useAuth ? draft.username : '',
        password: useAuth ? draft.password : '',
      })
      setBusy(true)
      setDraftStatus('正在通过该代理连接测试地址…')
      const res = await testProxyDraft({
        source: 'custom',
        protocol: payload.protocol,
        host: payload.host,
        port: payload.port,
        username: payload.username,
        password: payload.password,
        nonDirect: payload.nonDirect,
      })
      if (res?.success) {
        const dur = res.durationMs !== undefined ? ` · ${res.durationMs} ms` : ''
        setDraftStatus(`✅ 出口可用${res.ip ? ` · 出口 IP ${res.ip}` : ''}${dur}`)
      } else {
        setDraftStatus(`❌ 连接失败：${res?.error || '代理不可用'}`)
      }
    } catch (e) {
      setDraftStatus(`❌ ${errMsg(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const saveForm = async () => {
    if (busy) return
    try {
      const payload = proxyDraftToPayload({
        ...draft,
        username: useAuth ? draft.username : '',
        password: useAuth ? draft.password : '',
      })
      if (editingId) payload.id = editingId
      setBusy(true)
      const res = editingId ? await updateProxyPoolItem(payload) : await createProxyPoolItem(payload)
      if (!Array.isArray(res.items)) throw new Error('代理列表响应异常，请刷新后重试')
      applyItems(res.items)
      setFormOpen(false)
      store.toast(editingId ? '代理已更新' : '已添加代理', 'success')
    } catch (e) {
      store.toast(errMsg(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const toggleItem = async (item: ProxyPoolItem, next: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      const res = await setProxyPoolItemEnabled(item.id, next)
      applyItems(res.items)
    } catch (e) {
      store.toast(errMsg(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const testSavedItem = async (id: string) => {
    if (testingId || busy) return
    setTestingId(id)
    try {
      const res = await testProxyPoolItem(id)
      if (Array.isArray(res?.items)) applyItems(res.items)
      else await load()
      if (res?.success) {
        const dur = res.durationMs !== undefined ? ` · ${res.durationMs} ms` : ''
        store.toast(`出口可用${res.ip ? ` · ${res.ip}` : ''}${dur}`, 'success')
      } else {
        store.toast(res?.error || '测试失败，代理不可用', 'danger')
      }
    } catch (e) {
      store.toast(errMsg(e), 'danger')
    } finally {
      setTestingId(null)
    }
  }

  const deleteItem = async (item: ProxyPoolItem) => {
    if (busy) return
    if (confirmDeleteId !== item.id) {
      setConfirmDeleteId(item.id)
      return
    }
    setBusy(true)
    setConfirmDeleteId(null)
    try {
      const res = await removeProxyPoolItem(item.id)
      applyItems(res.items)
      store.toast(`已删除代理「${item.name}」`, 'success')
    } catch (e) {
      store.toast(errMsg(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const saveTestUrl = async () => {
    if (busy) return
    setBusy(true)
    try {
      const saved = await saveProxySettings(testUrl.trim())
      setTestUrl(saved.testUrl || testUrl.trim())
      store.toast('代理测试地址已保存', 'success')
    } catch (e) {
      store.toast(errMsg(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SheetShell
      title='代理池与代理设置'
      onClose={onClose}
      embedded={embedded}
      footer={
        <SheetFooterButton
          busy={busy}
          disabled={items === null}
          onClick={() => void saveTestUrl()}
          label='保存代理测试网址'
        />
      }
    >
      {items ? (
        <>
          <SectionHeader
            title={`代理池节点（${items.length}）`}
            trailing={
              <button type='button' className='fc-btn is-tonal is-sm is-pill' onClick={formOpen && !editingId ? () => setFormOpen(false) : openCreate}>
                {formOpen && !editingId ? '收起表单' : '+ 新建代理'}
              </button>
            }
          />

          {formOpen ? (
            <CommonCard>
              <div style={{ fontSize: 14, fontWeight: 700 }}>{editingId ? '编辑代理节点' : '新建代理节点'}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>代理名称</span>
                <input className='fc-input' placeholder='例如 香港节点 / 住宅代理' value={draft.name} onChange={e => patchDraft({ name: e.target.value })} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '96px 1fr', gap: 8 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>协议</span>
                  <select
                    className='fc-input'
                    value={draft.protocol}
                    onChange={e => patchDraft({ protocol: e.target.value === 'socks5' ? 'socks5' : 'http' })}
                  >
                    <option value='http'>HTTP</option>
                    <option value='socks5'>SOCKS5</option>
                  </select>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>端口</span>
                  <input
                    type='number'
                    className='fc-input'
                    value={String(draft.port)}
                    onChange={e => patchDraft({ port: Number(e.target.value) || 0 })}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>主机地址（也可粘贴 http://host:port 自动剥离前缀）</span>
                <input
                  className='fc-input'
                  placeholder='例如 127.0.0.1 或 proxy.example.com'
                  value={draft.host}
                  onChange={e => patchDraft({ host: e.target.value })}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>需要用户名密码认证</span>
                <CommonSwitch checked={useAuth} onChange={next => { setUseAuth(next); setDraftStatus('') }} />
              </div>
              {useAuth ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <input className='fc-input' placeholder='代理用户名' autoCapitalize='off' value={draft.username} onChange={e => patchDraft({ username: e.target.value })} />
                  <input type='password' className='fc-input' placeholder='代理密码' value={draft.password} onChange={e => patchDraft({ password: e.target.value })} />
                </div>
              ) : null}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>启用该代理</span>
                <CommonSwitch checked={draft.enabled} onChange={next => patchDraft({ enabled: next })} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>非直连代理</span>
                <CommonSwitch checked={draft.nonDirect} onChange={next => patchDraft({ nonDirect: next })} />
              </div>
              {draft.nonDirect ? (
                <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', lineHeight: 1.5 }}>
                  非直连会先经过网关所在设备的系统代理，再连接到此代理；系统代理不可用时不会改走直连。
                </div>
              ) : null}

              {draftStatus ? (
                <div style={{ fontSize: 12.5, lineHeight: 1.5, color: draftStatus.startsWith('✅') ? 'var(--fc-success, #16a34a)' : draftStatus.startsWith('❌') ? 'var(--fc-danger)' : 'var(--fc-text-secondary)' }}>
                  {draftStatus}
                </div>
              ) : null}

              <div style={{ display: 'flex', gap: 8 }}>
                <button type='button' className='fc-btn is-tonal is-pill' style={{ flex: 1 }} disabled={busy} onClick={() => void runTestDraft()}>
                  测试出口
                </button>
                <button type='button' className='fc-btn is-primary is-pill' style={{ flex: 1 }} disabled={busy} onClick={() => void saveForm()}>
                  {editingId ? '保存修改' : '添加代理'}
                </button>
              </div>
              {editingId ? (
                <button type='button' className='fc-btn is-sm is-pill' onClick={() => setFormOpen(false)}>
                  取消编辑
                </button>
              ) : null}
            </CommonCard>
          ) : null}

          {items.map(item => {
            const last = item.lastTest
            const lastLabel = last
              ? last.success
                ? `上次测试通过${last.ip ? ` · ${last.ip}` : ''}${last.durationMs !== undefined ? ` · ${last.durationMs} ms` : ''}`
                : `上次失败：${last.error || '连接失败'}`
              : '尚未测试'
            const usedCount = (item.usedBy?.length || 0) + (item.usedByServices?.length || 0)
            return (
              <CommonCard key={item.id}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.name || item.host}
                    </div>
                    <div className='fc-mono' style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', marginTop: 2, wordBreak: 'break-all' }}>
                      {item.protocol}://{item.host}:{item.port ?? ''}{item.username ? ' · 有认证' : ''}
                    </div>
                  </div>
                  <CommonSwitch checked={item.enabled} disabled={busy} onChange={next => void toggleItem(item, next)} />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontSize: 12, color: last && !last.success ? 'var(--fc-danger)' : last?.success ? 'var(--fc-success, #16a34a)' : 'var(--fc-text-tertiary)' }}>
                    {lastLabel}
                  </span>
                  <TonalChip tone={usedCount ? 'primary' : 'neutral'}>
                    {usedCount ? `引用中（${usedCount}）` : item.source === 'manual' ? '手动添加' : item.source}
                  </TonalChip>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type='button'
                    className='fc-btn is-tonal is-sm is-pill'
                    style={{ flex: 1 }}
                    disabled={Boolean(testingId) || busy}
                    onClick={() => void testSavedItem(item.id)}
                  >
                    {testingId === item.id ? '测试中…' : '测试'}
                  </button>
                  <button type='button' className='fc-btn is-sm is-pill' style={{ flex: 1 }} disabled={busy} onClick={() => openEdit(item)}>
                    编辑
                  </button>
                  <button
                    type='button'
                    className='fc-btn is-sm is-pill'
                    style={{
                      flex: confirmDeleteId === item.id ? 1.5 : 1,
                      color: confirmDeleteId === item.id ? '#fff' : 'var(--fc-danger)',
                      background: confirmDeleteId === item.id ? 'var(--fc-danger)' : undefined,
                    }}
                    disabled={busy}
                    onClick={() => void deleteItem(item)}
                    onBlur={() => setTimeout(() => setConfirmDeleteId(cur => (cur === item.id ? null : cur)), 3000)}
                  >
                    {confirmDeleteId === item.id ? '确认删除' : '删除'}
                  </button>
                </div>
              </CommonCard>
            )
          })}

          {!items.length && !formOpen ? (
            <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)', padding: '4px 2px' }}>
              代理池还没有节点。点右上角「新建代理」添加 HTTP 或 SOCKS5 代理；添加后可在账号里选择作为出站代理。
            </div>
          ) : null}

          <SectionHeader title='连通性测试设置' />
          <CommonCard>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>测试目标网址</span>
              <input className='fc-input' placeholder={defaultTestUrl || 'https://api.ipify.org'} value={testUrl} onChange={e => setTestUrl(e.target.value)} />
              <span style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>
                测试代理是否可用时访问的地址{defaultTestUrl ? `，默认 ${defaultTestUrl}` : ''}。
              </span>
            </div>
          </CommonCard>
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={() => void load()} />
      )}
    </SheetShell>
  )
}
