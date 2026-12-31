import { useEffect, useMemo, useRef, useState } from 'react'
import {
  createKey,
  fetchKeys,
  resetKeyUsage,
  updateKey,
  type GatewayKey,
  type ProviderSummary,
} from '../core/api'
import { KeyUsageLimitCard, mobileDraftFromLimit, parseMobileUsageDraft } from './KeyUsageLimitCard'
import { providerDisplayName } from '../core/format'
import { serverIdentity } from '../core/servers'
import { store } from '../core/store'
import {
  BottomSheet,
  CommonCard,
  SearchField,
  TonalChip,
} from '../ui/components'
import { GlyphIcon, ProviderAvatar } from '../ui/icons'

/* ─── 3. 网关 API Key 编辑 / 新建抽屉 ───────────────────── */

function toMobileDateTimeInput(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return ''
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

type KeyAccountOption = {
  id: string
  name?: string
  provider: string
  providerLabel?: string
  enabled?: boolean
}

function filterAccountsByProviders(
  list: KeyAccountOption[],
  allowedProviders: string[],
  allowedAccounts: string[],
  providerListMode: 'allow' | 'deny',
): KeyAccountOption[] {
  return list.filter(a => {
    if (allowedProviders.length === 0 || allowedAccounts.includes(a.id)) return true
    return providerListMode === 'deny'
      ? !allowedProviders.includes(a.provider)
      : allowedProviders.includes(a.provider)
  })
}

function computeInitialExpandedProviders(
  list: KeyAccountOption[],
  allowedProviders: string[],
  allowedAccounts: string[],
  providerListMode: 'allow' | 'deny',
): Set<string> {
  const initial = new Set<string>()
  const selectedSet = new Set(allowedAccounts)
  const filtered = filterAccountsByProviders(
    list,
    allowedProviders,
    allowedAccounts,
    providerListMode,
  )
  const distinctProviders = new Set<string>()
  for (const acc of filtered) {
    const providerKey = acc.provider || 'unknown'
    distinctProviders.add(providerKey)
    if (selectedSet.has(acc.id)) initial.add(providerKey)
  }
  if (distinctProviders.size === 1 || filtered.length <= 6) {
    for (const providerKey of distinctProviders) initial.add(providerKey)
  }
  return initial
}

export function KeyEditorSheet({
  item,
  onClose,
}: {
  item?: GatewayKey
  onClose: () => void
}) {
  const isEdit = Boolean(item?.id)
  const [currentItem, setCurrentItem] = useState<GatewayKey | undefined>(item)
  const [name, setName] = useState(item?.name || '')
  const [customKey, setCustomKey] = useState('')
  const [expiresAtInput, setExpiresAtInput] = useState<string>(() => toMobileDateTimeInput(item?.expiresAt))
  const [allowedProviders, setAllowedProviders] = useState<string[]>(
    () => item?.allowedProviders || [],
  )
  const [allowedAccounts, setAllowedAccounts] = useState<string[]>(
    () => item?.allowedAccounts || [],
  )
  const [allowedRoutingGroups, setAllowedRoutingGroups] = useState<string[]>(
    () => item?.allowedRoutingGroups || [],
  )
  const [providerListMode, setProviderListMode] = useState<'allow' | 'deny'>(
    () => (item?.providerListMode === 'deny' ? 'deny' : 'allow'),
  )
  const [accountListMode, setAccountListMode] = useState<'allow' | 'deny'>(
    () => (item?.accountListMode === 'deny' ? 'deny' : 'allow'),
  )
  const [routingGroupListMode, setRoutingGroupListMode] = useState<'allow' | 'deny'>(
    () => (item?.routingGroupListMode === 'deny' ? 'deny' : 'allow'),
  )
  const [maxConcurrentInput, setMaxConcurrentInput] = useState<string>(() =>
    item?.maxConcurrent && item.maxConcurrent > 0 ? String(item.maxConcurrent) : '',
  )
  const [usageDraft, setUsageDraft] = useState(() => mobileDraftFromLimit(item?.usageLimit))
  const cachedKeys = store.getState().keysData
  const [providers, setProviders] = useState<ProviderSummary[]>(() => cachedKeys?.providers || [])
  const [accounts, setAccounts] = useState<KeyAccountOption[]>(
    () => cachedKeys?.accounts || [],
  )
  const [routingGroups, setRoutingGroups] = useState<Array<{ id: string; name: string; model: string }>>(
    () => cachedKeys?.routingGroups || [],
  )
  const [optionsLoading, setOptionsLoading] = useState(() => !cachedKeys)
  const [accountKeyword, setAccountKeyword] = useState('')
  const [expandedProviders, setExpandedProviders] = useState<Set<string>>(() =>
    computeInitialExpandedProviders(
      cachedKeys?.accounts || [],
      item?.allowedProviders || [],
      item?.allowedAccounts || [],
      item?.providerListMode === 'deny' ? 'deny' : 'allow',
    ),
  )
  const [busy, setBusy] = useState(false)
  const [resetting, setResetting] = useState(false)
  const mountAbortRef = useRef<AbortController | null>(null)
  const mountSeqRef = useRef(0)
  const expandedInitializedRef = useRef(Boolean(cachedKeys?.accounts?.length))
  const userToggledExpandedRef = useRef(false)

  const invalidateMountFetch = () => {
    mountSeqRef.current += 1
    mountAbortRef.current?.abort()
    mountAbortRef.current = null
    setOptionsLoading(false)
  }

  useEffect(() => {
    const ac = new AbortController()
    mountAbortRef.current = ac
    const seq = ++mountSeqRef.current
    const startMutationSeq = store.getKeysMutationSeq()
    const identity = serverIdentity()
    fetchKeys(ac.signal)
      .then(res => {
        if (
          ac.signal.aborted
          || seq !== mountSeqRef.current
          || startMutationSeq !== store.getKeysMutationSeq()
          || serverIdentity() !== identity
        ) return
        const nextAccounts = res.accounts || []
        setProviders(res.providers || [])
        setAccounts(nextAccounts)
        setRoutingGroups(res.routingGroups || [])
        store.setKeysData(res, { expectedSeq: startMutationSeq })
        if (!userToggledExpandedRef.current) {
          if (!expandedInitializedRef.current) {
            setExpandedProviders(
              computeInitialExpandedProviders(
                nextAccounts,
                item?.allowedProviders || [],
                item?.allowedAccounts || [],
                item?.providerListMode === 'deny' ? 'deny' : 'allow',
              ),
            )
            if (nextAccounts.length > 0) expandedInitializedRef.current = true
          } else if (item?.allowedAccounts?.length) {
            const selectedSet = new Set(item.allowedAccounts)
            setExpandedProviders(prev => {
              let changed = false
              const next = new Set(prev)
              for (const acc of nextAccounts) {
                const providerKey = acc.provider || 'unknown'
                if (selectedSet.has(acc.id) && !next.has(providerKey)) {
                  next.add(providerKey)
                  changed = true
                }
              }
              return changed ? next : prev
            })
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mountAbortRef.current === ac) mountAbortRef.current = null
        if (seq === mountSeqRef.current && !ac.signal.aborted && serverIdentity() === identity) {
          setOptionsLoading(false)
        }
      })
    return () => {
      mountSeqRef.current += 1
      ac.abort()
      if (mountAbortRef.current === ac) mountAbortRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const providerFilteredAccounts = useMemo(
    () =>
      filterAccountsByProviders(
        accounts,
        allowedProviders,
        allowedAccounts,
        providerListMode,
      ),
    [accounts, allowedAccounts, allowedProviders, providerListMode],
  )

  const accountGroups = useMemo(() => {
    const q = accountKeyword.trim().toLowerCase()
    const map = new Map<
      string,
      {
        provider: string
        label: string
        items: KeyAccountOption[]
      }
    >()
    for (const acc of providerFilteredAccounts) {
      const providerKey = acc.provider || 'unknown'
      const label = providerDisplayName(providerKey, acc.providerLabel)
      if (q) {
        const hay = `${acc.name || ''} ${acc.id} ${label} ${providerKey}`.toLowerCase()
        if (!hay.includes(q)) continue
      }
      let group = map.get(providerKey)
      if (!group) {
        group = { provider: providerKey, label, items: [] }
        map.set(providerKey, group)
      }
      group.items.push(acc)
    }
    return [...map.values()]
  }, [providerFilteredAccounts, accountKeyword])

  const allGroupsExpanded =
    accountGroups.length > 0 && accountGroups.every(g => expandedProviders.has(g.provider))

  const toggleAccountGroup = (provider: string) => {
    userToggledExpandedRef.current = true
    setExpandedProviders(prev => {
      const next = new Set(prev)
      if (next.has(provider)) next.delete(provider)
      else next.add(provider)
      return next
    })
  }

  const toggleGroupAccounts = (groupAccountIds: string[]) => {
    const allSelected = groupAccountIds.every(id => allowedAccounts.includes(id))
    setAllowedAccounts(prev => {
      if (allSelected) {
        const drop = new Set(groupAccountIds)
        return prev.filter(id => !drop.has(id))
      }
      const next = new Set(prev)
      for (const id of groupAccountIds) next.add(id)
      return [...next]
    })
  }

  const toggleProvider = (id: string) => {
    setAllowedProviders(prev =>
      prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id],
    )
  }

  const toggleAccount = (id: string) => {
    setAllowedAccounts(prev =>
      prev.includes(id) ? prev.filter(a => a !== id) : [...prev, id],
    )
  }

  const toggleRoutingGroup = (id: string) => {
    setAllowedRoutingGroups(prev =>
      prev.includes(id) ? prev.filter(g => g !== id) : [...prev, id],
    )
  }

  const handleResetUsage = async () => {
    if (!item?.id || busy || resetting) return
    const identity = serverIdentity()
    setResetting(true)
    try {
      const updated = await resetKeyUsage(item.id)
      if (serverIdentity() !== identity) return
      invalidateMountFetch()
      if (updated.providers) setProviders(updated.providers)
      if (updated.accounts) {
        setAccounts(updated.accounts)
        if (!userToggledExpandedRef.current && !expandedInitializedRef.current && updated.accounts.length > 0) {
          setExpandedProviders(
            computeInitialExpandedProviders(
              updated.accounts,
              item.allowedProviders || [],
              item.allowedAccounts || [],
              item.providerListMode === 'deny' ? 'deny' : 'allow',
            ),
          )
          expandedInitializedRef.current = true
        }
      }
      if (updated.routingGroups) setRoutingGroups(updated.routingGroups)
      store.setKeysData(updated, { mutation: true })
      const latest = updated.keys?.find(k => k.id === item.id)
      if (latest) setCurrentItem(latest)
      store.toast('已清零 API Key 用量', 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '清零失败', 'danger')
    } finally {
      setResetting(false)
    }
  }

  const handleSave = async () => {
    if (!name.trim() || busy) return
    const concTrimmed = maxConcurrentInput.trim()
    let parsedConcurrent: number | null = null
    if (concTrimmed) {
      const n = Number(concTrimmed)
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
        store.toast('最大并发必须是非负整数（0 或留空表示不限制）', 'danger')
        return
      }
      if (n > 10_000) {
        store.toast('最大并发不能超过 10,000', 'danger')
        return
      }
      parsedConcurrent = n === 0 ? null : n
    }
    let parsedExpiresAt: number | null = null
    if (expiresAtInput.trim()) {
      const ms = new Date(expiresAtInput.trim()).getTime()
      if (!Number.isFinite(ms) || ms <= 0) {
        store.toast('请输入有效的到期时间', 'danger')
        return
      }
      parsedExpiresAt = Math.round(ms)
    }
    const parsedUsage = parseMobileUsageDraft(usageDraft)
    if (!parsedUsage.ok) {
      store.toast(parsedUsage.error, 'danger')
      return
    }
    const identity = serverIdentity()
    setBusy(true)
    try {
      if (isEdit && item?.id) {
        const updated = await updateKey(item.id, {
          name: name.trim(),
          allowedProviders,
          allowedAccounts,
          allowedRoutingGroups,
          providerListMode,
          accountListMode,
          routingGroupListMode,
          expiresAt: parsedExpiresAt,
          maxConcurrent: parsedConcurrent,
          usageLimit: parsedUsage.value,
        })
        if (serverIdentity() !== identity) return
        invalidateMountFetch()
        store.setKeysData(updated, { mutation: true })
        store.toast('已更新 API Key', 'success')
      } else {
        const created = await createKey({
          name: name.trim(),
          key: customKey.trim() || undefined,
          allowedProviders,
          allowedAccounts,
          allowedRoutingGroups,
          allowedModels: [],
          providerListMode,
          accountListMode,
          routingGroupListMode,
          expiresAt: parsedExpiresAt,
          maxConcurrent: parsedConcurrent,
          usageLimit: parsedUsage.value,
        })
        if (serverIdentity() !== identity) return
        invalidateMountFetch()
        store.setKeysData(created, { mutation: true })
        store.toast('已创建 API Key', 'success')
      }
      onClose()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '保存失败', 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet
      open
      title={isEdit ? '编辑 API Key' : '新建 API Key'}
      onClose={onClose}
      footer={
        <button
          type='button'
          className='fc-btn is-primary'
          style={{ width: '100%' }}
          disabled={!name.trim() || busy}
          onClick={handleSave}
        >
          {busy ? '保存中…' : isEdit ? '保存更改' : '立即创建'}
        </button>
      }
    >
      <CommonCard>
        <div style={{ fontSize: 13, fontWeight: 700 }}>基本信息</div>
        <input
          type='text'
          className='fc-input'
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder='名称（如 Cursor 专用、手机端调用）'
        />
        {!isEdit ? (
          <input
            type='text'
            className='fc-input fc-mono'
            value={customKey}
            onChange={e => setCustomKey(e.target.value)}
            placeholder='自定义密钥串（留空则自动随机生成）'
          />
        ) : null}
      </CommonCard>

      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>有效期</span>
          {!expiresAtInput.trim() ? <TonalChip tone='success'>永久有效</TonalChip> : null}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {([null, 1, 7, 30] as const).map(days => (
            <button
              key={days === null ? 'forever' : days}
              type='button'
              className={`fc-btn is-sm is-pill ${days === null && !expiresAtInput.trim() ? 'is-primary' : ''}`}
              onClick={() =>
                setExpiresAtInput(
                  days === null ? '' : toMobileDateTimeInput(Date.now() + days * 24 * 60 * 60 * 1000),
                )
              }
            >
              {days === null ? '永久' : `${days} 天`}
            </button>
          ))}
        </div>
        <input
          type='datetime-local'
          className='fc-input'
          value={expiresAtInput}
          onChange={e => setExpiresAtInput(e.target.value)}
        />
      </CommonCard>

      {providers.length > 0 ? (
        <CommonCard>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>提供商范围</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type='button'
                className={`fc-btn is-sm is-pill ${providerListMode === 'allow' ? 'is-primary' : ''}`}
                onClick={() => setProviderListMode('allow')}
              >
                白名单
              </button>
              <button
                type='button'
                className={`fc-btn is-sm is-pill ${providerListMode === 'deny' ? 'is-danger' : ''}`}
                onClick={() => setProviderListMode('deny')}
              >
                黑名单
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {providers.map(p => {
              const id = p.id || ''
              if (!id) return null
              const active = allowedProviders.includes(id)
              return (
                <button
                  key={id}
                  type='button'
                  className={`fc-btn is-sm is-pill ${active ? 'is-primary' : ''}`}
                  onClick={() => toggleProvider(id)}
                >
                  {providerDisplayName(id, p.label)}
                </button>
              )
            })}
          </div>
        </CommonCard>
      ) : null}

      {routingGroups.length > 0 || allowedRoutingGroups.length > 0 ? (
        <CommonCard>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>路由组</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type='button'
                className={`fc-btn is-sm is-pill ${routingGroupListMode === 'allow' ? 'is-primary' : ''}`}
                onClick={() => setRoutingGroupListMode('allow')}
              >
                白名单
              </button>
              <button
                type='button'
                className={`fc-btn is-sm is-pill ${routingGroupListMode === 'deny' ? 'is-danger' : ''}`}
                onClick={() => setRoutingGroupListMode('deny')}
              >
                黑名单
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {routingGroups.map(g => {
              const active = allowedRoutingGroups.includes(g.id)
              return (
                <button
                  key={g.id}
                  type='button'
                  className={`fc-btn is-sm is-pill ${active ? 'is-primary' : ''}`}
                  onClick={() => toggleRoutingGroup(g.id)}
                >
                  {`${g.name} (${g.model})`}
                </button>
              )
            })}
          </div>
        </CommonCard>
      ) : null}

      {optionsLoading && accounts.length === 0 ? (
        <CommonCard>
          <div className='fc-inline-loading' style={{ padding: '10px 0' }}>
            <span className='fc-inline-spinner' aria-hidden='true' />
            <span>正在加载账号与范围选项…</span>
          </div>
        </CommonCard>
      ) : accounts.length > 0 || allowedAccounts.length > 0 ? (
        <CommonCard>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 700 }}>账号</span>
              {allowedAccounts.length > 0 ? (
                <TonalChip tone={accountListMode === 'deny' ? 'danger' : 'primary'}>
                  已选 {allowedAccounts.length}
                </TonalChip>
              ) : null}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type='button'
                className={`fc-btn is-sm is-pill ${accountListMode === 'allow' ? 'is-primary' : ''}`}
                onClick={() => setAccountListMode('allow')}
              >
                白名单
              </button>
              <button
                type='button'
                className={`fc-btn is-sm is-pill ${accountListMode === 'deny' ? 'is-danger' : ''}`}
                onClick={() => setAccountListMode('deny')}
              >
                黑名单
              </button>
            </div>
          </div>

          {providerFilteredAccounts.length > 6 ? (
            <SearchField
              inSheet
              value={accountKeyword}
              onChange={setAccountKeyword}
              placeholder='搜索账号名称或提供商…'
            />
          ) : null}

          {accountGroups.length > 1 && !accountKeyword.trim() ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 12,
                color: 'var(--fc-text-secondary)',
              }}
            >
              <span>
                共 {accountGroups.length} 个提供商 · {providerFilteredAccounts.length} 个账号
              </span>
              <button
                type='button'
                className='fc-btn is-sm is-pill'
                onClick={() => {
                  userToggledExpandedRef.current = true
                  setExpandedProviders(
                    allGroupsExpanded ? new Set() : new Set(accountGroups.map(g => g.provider)),
                  )
                }}
              >
                {allGroupsExpanded ? '全部折叠' : '全部展开'}
              </button>
            </div>
          ) : null}

          {accountGroups.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '12px 0',
                fontSize: 12.5,
                color: 'var(--fc-text-secondary)',
              }}
            >
              没有匹配的账号
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {accountGroups.map(group => {
                const isSingleGroup = accountGroups.length === 1
                const isExpanded =
                  Boolean(accountKeyword.trim()) ||
                  isSingleGroup ||
                  expandedProviders.has(group.provider)
                const groupIds = group.items.map(a => a.id)
                const selectedInGroup = groupIds.filter(id => allowedAccounts.includes(id)).length
                const allInGroupSelected =
                  groupIds.length > 0 && selectedInGroup === groupIds.length

                return (
                  <div
                    key={group.provider}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      borderRadius: 12,
                      background: 'var(--fc-block)',
                      padding: 8,
                    }}
                  >
                    <button
                      type='button'
                      className='fc-group-header-btn'
                      style={{ background: 'transparent', padding: '4px 4px' }}
                      aria-expanded={isExpanded}
                      onClick={() => {
                        if (!isSingleGroup) toggleAccountGroup(group.provider)
                      }}
                    >
                      <span
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        <GlyphIcon
                          name={isExpanded ? 'chevron-down' : 'chevron-right'}
                          size={15}
                        />
                        <ProviderAvatar provider={group.provider} size={20} />
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            color: 'var(--fc-text)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {group.label}
                        </span>
                      </span>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          flexShrink: 0,
                        }}
                      >
                        {selectedInGroup > 0 ? (
                          <TonalChip tone={accountListMode === 'deny' ? 'danger' : 'primary'}>
                            已选 {selectedInGroup}
                          </TonalChip>
                        ) : null}
                        <span style={{ fontSize: 12, color: 'var(--fc-text-tertiary)' }}>
                          {group.items.length} 个
                        </span>
                      </span>
                    </button>

                    {isExpanded ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 2 }}>
                        {group.items.length >= 2 ? (
                          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                            <button
                              type='button'
                              className='fc-btn is-sm is-pill'
                              onClick={() => toggleGroupAccounts(groupIds)}
                            >
                              {allInGroupSelected ? '清空本组' : '全选本组'}
                            </button>
                          </div>
                        ) : null}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          {group.items.map(a => {
                            const active = allowedAccounts.includes(a.id)
                            const activeClass = active
                              ? accountListMode === 'deny'
                                ? 'is-danger'
                                : 'is-primary'
                              : ''
                            return (
                              <button
                                key={a.id}
                                type='button'
                                className={`fc-btn is-sm is-pill ${activeClass}`}
                                onClick={() => toggleAccount(a.id)}
                              >
                                {a.name || a.id}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
        </CommonCard>
      ) : null}

      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>最大并发</span>
          {isEdit && currentItem?.maxConcurrent ? (
            <TonalChip tone='primary'>
              {`当前 ${currentItem.enabled !== false ? Math.max(0, currentItem.inFlight ?? 0) : 0} / ${currentItem.maxConcurrent}`}
            </TonalChip>
          ) : null}
        </div>
        <input
          type='number'
          min={0}
          max={10000}
          step={1}
          inputMode='numeric'
          className='fc-input fc-mono'
          value={maxConcurrentInput}
          disabled={busy}
          onChange={e => setMaxConcurrentInput(e.target.value)}
          placeholder='留空或 0 表示不限制'
        />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {[null, 1, 3, 5, 10].map(preset => {
            const label = preset === null ? '不限' : String(preset)
            const active = preset === null
              ? (!maxConcurrentInput.trim() || maxConcurrentInput.trim() === '0')
              : maxConcurrentInput.trim() === String(preset)
            return (
              <button
                key={label}
                type='button'
                disabled={busy}
                className={`fc-btn is-sm is-pill ${active ? 'is-primary' : ''}`}
                onClick={() => setMaxConcurrentInput(preset === null ? '' : String(preset))}
              >
                {label}
              </button>
            )
          })}
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', lineHeight: 1.5 }}>
          同一时刻最多同时处理的请求数，超出直接返回 429 拦截。
        </div>
      </CommonCard>

      <KeyUsageLimitCard
        draft={usageDraft}
        onChange={setUsageDraft}
        usage={currentItem?.usage}
        isEdit={isEdit}
        busy={busy}
        resetting={resetting}
        onResetUsage={isEdit ? () => void handleResetUsage() : undefined}
      />
    </BottomSheet>
  )
}
