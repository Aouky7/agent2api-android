import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  PRIORITY_OPTIONS,
  STICKY_OPTIONS,
  STRATEGY_OPTIONS,
  fetchRoutingGroups,
  groupDraftError,
  matcherModeLabel,
  newRouteId,
  normalizeGroupForSave,
  normalizeRouteModel,
  routeGroupFieldsError,
  saveRoutingGroup,
  type RouteGroup,
  type RouteMember,
  type RouteMemberAccountScope,
  type RouteModelChoice,
  type RouteModelMatcher,
  type RouteGroups,
  type RouteWorkspaceAccount,
} from '../../core/api-routing-config'
import { providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { apiBase } from '../../core/servers'
import { store } from '../../core/store'
import {
  CommonCard,
  CommonSwitch,
  EmptyBlock,
  SearchField,
  SectionHeader,
  TonalChip,
} from '../../ui/components'
import { ProviderAvatar } from '../../ui/icons'
import { AppModal, CheckBox, ConfirmSheet, InlinePicker } from '../models/shared'
import { DraftSaveBar, MultiSelectModal, OrderButtons, QueuePreviewCard, copyText } from './shared'
import { profileAccountName } from './ProfileEditor'

export const groupTargetKey = (provider: string, model: string) => `${provider}\0${model.toLowerCase()}`
const GROUP_LIMIT = 256

export function createRouteMembers(choices: RouteModelChoice[]): RouteMember[] {
  return choices.map(choice => ({
    id: newRouteId(),
    provider: choice.provider,
    model: choice.model,
    included: true,
    accountScope: 'all',
    accountOrderMode: 'followGroup',
    accounts: [],
    excludedAccounts: [],
  }))
}

export function isMemberAccountJoined(member: Pick<RouteMember, 'accountScope' | 'accounts' | 'excludedAccounts'>, accountId: string): boolean {
  if (member.accountScope === 'all') return !(member.excludedAccounts || []).includes(accountId)
  return (member.accounts || []).includes(accountId)
}

export function effectiveMemberAccountIds(
  member: Pick<RouteMember, 'provider' | 'accountScope' | 'accounts' | 'excludedAccounts' | 'accountOrderMode'>,
  accounts: RouteWorkspaceAccount[],
  liveOrder?: string[],
): string[] {
  const providerAccountIds = accounts.filter(a => a.provider === member.provider).map(a => a.id)
  const scope: RouteMemberAccountScope = member.accountScope === 'all' ? 'all' : 'selected'
  if (scope !== 'all') {
    if (member.accountOrderMode !== 'manual' && liveOrder?.length) {
      const rank = new Map(liveOrder.map((id, i) => [id, i]))
      return [...(member.accounts || [])].sort(
        (a, b) => (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER),
      )
    }
    return [...(member.accounts || [])]
  }
  const excluded = new Set(member.excludedAccounts || [])
  const available = new Set(providerAccountIds)
  const orderedGroupIds = liveOrder?.length
    ? [...liveOrder.filter(id => available.has(id)), ...providerAccountIds.filter(id => !liveOrder.includes(id))]
    : providerAccountIds
  const allIncluded = orderedGroupIds.filter(id => !excluded.has(id))
  if (member.accountOrderMode === 'manual' && (member.accounts || []).length) {
    const includedSet = new Set(allIncluded)
    const explicit = (member.accounts || []).filter(id => includedSet.has(id))
    const explicitSet = new Set(explicit)
    return [...explicit, ...allIncluded.filter(id => !explicitSet.has(id))]
  }
  return allIncluded
}

function moveItem<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta
  if (target < 0 || target >= list.length) return list
  const next = [...list]
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  return next
}

function baseUrlOf(): string {
  try {
    const b = apiBase()
    if (b) return b.replace(/\/$/, '')
  } catch {
    // fallback below
  }
  if (typeof window !== 'undefined' && window.location?.origin?.startsWith('http')) return window.location.origin
  return 'http://127.0.0.1:3065'
}

type Props = {
  initialGroup: RouteGroup
  initialRevision: string
  isNew: boolean
  reserved: string[]
  catalog: RouteModelChoice[]
  accounts: RouteWorkspaceAccount[]
  sortingOrder?: Record<string, string[]>
  onGroupsChanged: (next: RouteGroups) => void
  onSaved?: () => void
  onDeleted?: () => void
  onDirtyChange?: (dirty: boolean) => void
}

export function RouteGroupEditor({
  initialGroup,
  initialRevision,
  isNew,
  reserved,
  catalog,
  accounts,
  sortingOrder = {},
  onGroupsChanged,
  onSaved,
  onDeleted,
  onDirtyChange,
}: Props) {
  const [group, setGroup] = useState<RouteGroup>(() => JSON.parse(JSON.stringify(initialGroup)) as RouteGroup)
  const [baseline, setBaseline] = useState<string>(() => JSON.stringify(normalizeGroupForSave(initialGroup)))
  const [originalModel, setOriginalModel] = useState(initialGroup.model)
  const [revision, setRevision] = useState(initialRevision)
  const [isNewDraft, setIsNewDraft] = useState(isNew)
  const [saving, setSaving] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [addMembersOpen, setAddMembersOpen] = useState(false)
  const [accountMemberId, setAccountMemberId] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'delete' | 'discard' | 'emptySave' | 'reload' | null>(null)
  const [showExample, setShowExample] = useState(false)

  const dirty = useMemo(() => JSON.stringify(normalizeGroupForSave(group)) !== baseline || isNewDraft, [group, baseline, isNewDraft])
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  const update = (mutate: (draft: RouteGroup) => RouteGroup) => {
    setGroup(current => mutate(structuredClone(current)))
    setError('')
  }

  const fieldsError = routeGroupFieldsError(group, reserved, originalModel)
  const fullError = groupDraftError(group, reserved, originalModel)

  const membersExistingKeys = useMemo(
    () => new Set(group.members.map(m => groupTargetKey(m.provider, m.model))),
    [group.members],
  )

  const candidateItems = useMemo(
    () =>
      catalog
        .filter(c => !membersExistingKeys.has(groupTargetKey(c.provider, c.model)))
        .map(c => ({
          key: groupTargetKey(c.provider, c.model),
          label: c.model,
          subtitle: `${providerDisplayName(c.provider, c.providerLabel)} · ${t('{n} 个账号', { n: c.accountCount })}`,
          groupLabel: providerDisplayName(c.provider, c.providerLabel),
          badge: c.isAlias ? t('别名') : c.enabled === false ? t('已停用') : undefined,
        })),
    [catalog, membersExistingKeys],
  )

  const handleSave = async (forceEmpty = false) => {
    if (saving) return
    if (fullError) {
      setError(fullError)
      return
    }
    const clean = normalizeGroupForSave(group)
    const hasActiveMember = clean.members.some(m => m.included && (m.accountScope === 'all' || m.accounts.length > 0))
    if (!hasActiveMember && !forceEmpty) {
      setConfirm('emptySave')
      return
    }
    setSaving(true)
    setError('')
    try {
      const next = await saveRoutingGroup({ id: clean.id, group: clean, revision })
      adoptGroups(next, clean.id)
      store.toast(t('路由组已保存，仅影响后续选路'), 'success')
      onSaved?.()
      setConfirm(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('保存路由组失败'))
    } finally {
      setSaving(false)
    }
  }

  const adoptGroups = (next: RouteGroups, focusId: string) => {
    onGroupsChanged(next)
    const row = next.groups.find(item => item.group.id === focusId)
    if (row) {
      setGroup(structuredClone(row.group))
      setBaseline(JSON.stringify(normalizeGroupForSave(row.group)))
      setOriginalModel(row.group.model)
      setRevision(row.revision)
      setIsNewDraft(false)
    }
  }

  const handleReload = async () => {
    if (reloading || saving) return
    setReloading(true)
    setError('')
    try {
      const next = await fetchRoutingGroups()
      onGroupsChanged(next)
      const row = next.groups.find(item => item.group.id === group.id)
      if (row) {
        setGroup(structuredClone(row.group))
        setBaseline(JSON.stringify(normalizeGroupForSave(row.group)))
        setOriginalModel(row.group.model)
        setRevision(row.revision)
        setIsNewDraft(false)
        store.toast(t('已重新读取服务端配置'), 'success')
      } else {
        store.toast(t('该路由组在服务端已被删除'), 'info')
        onDeleted?.()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('重新读取失败'))
    } finally {
      setReloading(false)
    }
  }

  const handleDelete = async () => {
    if (saving) return
    setSaving(true)
    try {
      if (!isNewDraft) {
        const next = await saveRoutingGroup({ id: group.id, group: null, revision })
        onGroupsChanged(next)
      }
      store.toast(t('已删除路由组'), 'success')
      setConfirm(null)
      onDeleted?.()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('删除失败'), 'danger')
    } finally {
      setSaving(false)
    }
  }

  const membersFiltered = group.members.filter(m => {
    if (!search.trim()) return true
    const q = search.trim().toLowerCase()
    return `${m.model} ${providerDisplayName(m.provider)} ${m.provider}`.toLowerCase().includes(q)
  })

  const snippet = `POST ${baseUrlOf()}/v1/chat/completions\nAuthorization: Bearer <YOUR_GATEWAY_KEY>\nContent-Type: application/json\n\n${JSON.stringify({ model: normalizeRouteModel(group.model) || 'my-group', messages: [{ role: 'user', content: 'Hello' }], stream: true }, null, 2)}`

  const activeAccountMember = group.members.find(m => m.id === accountMemberId) || null

  return (
    <div>
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{t('跨模型路由组')}</div>
          <TonalChip tone={isNewDraft ? 'warning' : 'primary'}>{isNewDraft ? t('未保存新组') : t('{n} 个成员', { n: group.members.length })}</TonalChip>
        </div>
        <div className='rt-hint' style={{ marginBottom: 12 }}>
          {t('用一个自定义模型 ID 聚合多个提供商或模型。客户端请求它（或匹配的别名）时，按下方成员顺序与策略选号。')}
        </div>
        <div className='rt-field'>
          <div className='rt-field-label'>{t('组名')} *</div>
          <input
            className='fc-input'
            maxLength={64}
            value={group.name}
            placeholder={t('例如：日常省钱、高质量编码')}
            onChange={e => update(g => ({ ...g, name: e.target.value }))}
          />
        </div>
        <div className='rt-field'>
          <div className='rt-field-label'>{t('对外模型 ID')} *</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              className='fc-input fc-mono'
              style={{ flex: 1, minWidth: 0 }}
              value={group.model}
              placeholder='my-daily-coding'
              onChange={e => update(g => ({ ...g, model: e.target.value.replace(/\s/g, '').toLowerCase() }))}
            />
            <button type='button' className='fc-btn is-tonal is-sm' disabled={!group.model} onClick={() => void copyText(normalizeRouteModel(group.model))}>
              {t('复制')}
            </button>
          </div>
          <div className='rt-hint'>{t('自动转为小写无空格；不能与现有上游模型同名，也不能与其他路由组重复。')}</div>
        </div>
        <div className='rt-field'>
          <div className='rt-field-label'>{t('归属厂商（owned_by，可选）')}</div>
          <input
            className='fc-input'
            maxLength={64}
            value={group.ownedBy || ''}
            placeholder={t('留空自动识别（如 openai、anthropic）')}
            onChange={e => update(g => ({ ...g, ownedBy: e.target.value }))}
          />
        </div>
        <div className='rt-field' style={{ marginBottom: 0 }}>
          <div className='rt-field-label'>{t('说明（可选）')}</div>
          <input
            className='fc-input'
            value={group.description || ''}
            placeholder={t('简单备注这个路由组的用途')}
            onChange={e => update(g => ({ ...g, description: e.target.value }))}
          />
        </div>
      </CommonCard>

      {error || (dirty && fieldsError) ? <div className='rt-error-box'>{error || fieldsError}</div> : null}

      <SectionHeader
        title={t('模型别名与重定向')}
        trailing={
          <button
            type='button'
            className='rt-link-btn'
            disabled={(group.matchers || []).length >= 64}
            onClick={() =>
              update(g => ({
                ...g,
                matchers: [...(g.matchers || []), { mode: 'exact', pattern: '' }],
              }))
            }
          >
            + {t('添加规则')}
          </button>
        }
      />
      <CommonCard>
        <div className='rt-hint' style={{ marginBottom: 8 }}>
          {t('把已有模型名的请求重定向到本组。支持精确、前缀、后缀、包含匹配；精确匹配优先，其次匹配文本更长的规则。最多 64 条。')}
        </div>
        {(group.matchers || []).length === 0 ? (
          <div className='rt-hint' style={{ color: 'var(--fc-text-secondary)' }}>{t('暂无匹配规则；客户端直接填写上方「对外模型 ID」即可使用本组。')}</div>
        ) : null}
        {(group.matchers || []).map((matcher, index) => (
          <div key={index} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
            <div style={{ width: 118, flexShrink: 0 }}>
              <InlinePicker
                value={matcher.mode}
                title={t('匹配方式')}
                options={(['exact', 'prefix', 'suffix', 'contains'] as const).map(mode => ({ value: mode, label: matcherModeLabel(mode) }))}
                onSelect={next =>
                  update(g => {
                    const matchers = [...(g.matchers || [])]
                    matchers[index] = { ...matchers[index], mode: next as RouteModelMatcher['mode'] }
                    return { ...g, matchers }
                  })
                }
              />
            </div>
            <input
              className='fc-input fc-mono'
              style={{ flex: 1, minWidth: 0, height: 38 }}
              placeholder={t('如 my-prefix 或 deepseek')}
              value={matcher.pattern}
              onChange={e =>
                update(g => {
                  const matchers = [...(g.matchers || [])]
                  matchers[index] = { ...matchers[index], pattern: normalizeRouteModel(e.target.value) }
                  return { ...g, matchers }
                })
              }
            />
            <button
              type='button'
              className='fc-btn is-sm'
              onClick={() =>
                update(g => ({ ...g, matchers: (g.matchers || []).filter((_, i) => i !== index) }))
              }
              aria-label={t('删除规则')}
            >
              ×
            </button>
          </div>
        ))}
      </CommonCard>

      <SectionHeader title={t('选路策略')} />
      <CommonCard>
        <div className='rt-field'>
          <div className='rt-field-label'>{t('路由策略')}</div>
          <InlinePicker
            value={group.strategy}
            title={t('选择路由策略')}
            options={STRATEGY_OPTIONS}
            onSelect={next => update(g => ({ ...g, strategy: next }))}
          />
        </div>
        <div className='rt-field'>
          <div className='rt-field-label'>{t('会话粘性')}</div>
          <InlinePicker
            value={group.sticky}
            title={t('选择会话粘性')}
            options={STICKY_OPTIONS}
            onSelect={next => update(g => ({ ...g, sticky: next }))}
          />
        </div>
        <div className='rt-field'>
          <div className='rt-field-label'>{t('生效优先级')}</div>
          <InlinePicker
            value={group.priority || ''}
            title={t('选择生效优先级')}
            options={[
              { value: '', label: t('跟随全局优先级') },
              ...PRIORITY_OPTIONS,
            ]}
            onSelect={next => update(g => ({ ...g, priority: next || undefined }))}
          />
        </div>
        <div className='rt-field' style={{ marginBottom: 0 }}>
          <div className='rt-field-label'>{t('主力满载策略')}</div>
          <InlinePicker
            value={group.busyPolicy || ''}
            title={t('选择主力满载策略')}
            options={[
              { value: '', label: t('跟随全局满载策略') },
              { value: 'switch', label: t('立即切换空闲') },
              { value: 'queue_primary', label: t('优先主力排队') },
            ]}
            onSelect={next => update(g => ({ ...g, busyPolicy: next || undefined }))}
          />
        </div>
      </CommonCard>

      <SectionHeader
        title={t('成员模型')}
        trailing={
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type='button'
              className='rt-link-btn'
              onClick={() => update(g => ({ ...g, members: g.members.map(m => ({ ...m, included: false })) }))}
            >
              {t('全停')}
            </button>
            <button
              type='button'
              className='rt-link-btn'
              onClick={() => update(g => ({ ...g, members: g.members.map(m => ({ ...m, included: true })) }))}
            >
              {t('全启')}
            </button>
          </div>
        }
      />

      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <SearchField value={search} onChange={setSearch} placeholder={t('搜索成员模型或提供商…')} />
        </div>
        <button
          type='button'
          className='fc-btn is-primary is-sm'
          style={{ height: 40, flexShrink: 0 }}
          disabled={group.members.length >= GROUP_LIMIT}
          onClick={() => setAddMembersOpen(true)}
        >
          + {t('添加模型')}
        </button>
      </div>

      {group.members.length === 0 ? (
        <EmptyBlock icon='cube' title={t('还没有成员模型')} description={t('点上方「添加模型」从提供商模型目录中选择')} />
      ) : null}

      {membersFiltered.map(member => {
        const idxInAll = group.members.findIndex(m => m.id === member.id)
        const providerLabel = providerDisplayName(member.provider)
        const effectiveIds = effectiveMemberAccountIds(member, accounts, sortingOrder[member.provider])
        const accountSummary =
          member.accountScope === 'all'
            ? t('全部账号 · 已排除 {n}', { n: member.excludedAccounts?.length || 0 })
            : t('指定 {n} 个账号', { n: member.accounts.length })
        return (
          <div key={member.id} className='rt-provider-block' style={{ opacity: member.included ? 1 : 0.7 }}>
            <div className='rt-provider-head'>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                <ProviderAvatar provider={member.provider} label={providerLabel} size={28} />
                <div style={{ minWidth: 0 }}>
                  <div className='rt-ellipsis fc-mono' style={{ fontSize: 13, fontWeight: 700 }}>{member.model}</div>
                  <div className='rt-hint'>{providerLabel}</div>
                </div>
              </div>
              <CommonSwitch
                checked={member.included}
                onChange={next =>
                  update(g => ({
                    ...g,
                    members: g.members.map(m => (m.id === member.id ? { ...m, included: next } : m)),
                  }))
                }
              />
            </div>
            <div className='rt-hint' style={{ marginTop: 6 }}>
              {accountSummary} · {member.accountOrderMode === 'manual' ? t('手动顺序') : t('跟随组内顺序')} · {t('生效账号 {n}', { n: effectiveIds.length })}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type='button' className='fc-btn is-tonal is-sm' onClick={() => setAccountMemberId(member.id)}>
                  {t('参与账号与顺序')}
                </button>
                <button
                  type='button'
                  className='fc-btn is-sm'
                  style={{ color: 'var(--fc-danger)' }}
                  disabled={group.members.length <= 1}
                  onClick={() => update(g => ({ ...g, members: g.members.filter(m => m.id !== member.id) }))}
                >
                  {t('移除')}
                </button>
              </div>
              <OrderButtons
                index={idxInAll}
                total={group.members.length}
                onMove={delta => update(g => ({ ...g, members: moveItem(g.members, idxInAll, delta) }))}
              />
            </div>
          </div>
        )
      })}

      {group.members.length < 256 ? null : <div className='rt-hint-warn'>{t('一个路由组最多 {n} 个成员', { n: GROUP_LIMIT })}</div>}

      <SectionHeader
        title={t('调用示例')}
        trailing={
          <button type='button' className='rt-link-btn' onClick={() => setShowExample(!showExample)}>
            {showExample ? t('收起') : t('展开')}
          </button>
        }
      />
      {showExample ? (
        <CommonCard>
          <div className='rt-hint' style={{ marginBottom: 8 }}>
            {t('保存路由后，在客户端把模型 ID 填为「{model}」，Base URL 填网关地址，密钥填你自己的网关 Key。', { model: normalizeRouteModel(group.model) || '…' })}
          </div>
          <div className='rt-code-box'>{snippet}</div>
          <button type='button' className='fc-btn is-tonal is-sm' style={{ width: '100%', marginTop: 8 }} onClick={() => void copyText(snippet, t('调用示例已复制'))}>
            {t('复制调用示例')}
          </button>
        </CommonCard>
      ) : null}

      <SectionHeader title={t('选路预演')} />
      <QueuePreviewCard
        disabled={Boolean(fullError)}
        invalidHint={fullError || undefined}
        buildInput={() => {
          const clean = normalizeGroupForSave(group)
          return { model: clean.model, group: clean }
        }}
      />

      <CommonCard>
        <button type='button' className='fc-btn is-danger is-sm' style={{ width: '100%' }} disabled={saving} onClick={() => setConfirm('delete')}>
          {isNewDraft ? t('放弃新建此路由组') : t('删除路由组')}
        </button>
      </CommonCard>

      <DraftSaveBar
        sticky
        dirty={dirty}
        saving={saving}
        saveLabel={isNewDraft ? t('创建路由组') : t('保存路由组')}
        onSave={() => void handleSave()}
        onDiscard={() => setConfirm('discard')}
        onReload={() => {
          if (dirty) setConfirm('reload')
          else void handleReload()
        }}
      />

      {addMembersOpen ? (
        <MultiSelectModal
          title={t('选择要加入的模型')}
          items={candidateItems}
          selected={[]}
          max={GROUP_LIMIT - group.members.length}
          confirmLabel={t('加入所选')}
          onConfirm={keys => {
            const set = new Set(keys)
            const picked = catalog.filter(c => set.has(groupTargetKey(c.provider, c.model)))
            update(g => ({ ...g, members: [...g.members, ...createRouteMembers(picked)] }))
            setAddMembersOpen(false)
          }}
          onClose={() => setAddMembersOpen(false)}
        />
      ) : null}

      {activeAccountMember ? (
        <MemberAccountsModal
          member={activeAccountMember}
          accounts={accounts}
          liveOrder={sortingOrder[activeAccountMember.provider]}
          onClose={() => setAccountMemberId(null)}
          onChange={nextMember =>
            update(g => ({ ...g, members: g.members.map(m => (m.id === nextMember.id ? nextMember : m)) }))
          }
        />
      ) : null}

      {confirm === 'emptySave' ? (
        <ConfirmSheet
          title={t('保存空路由')}
          message={t('此入口没有参与路由的账号。保存后请求将明确失败，不会回退全局或自动恢复参与名单。确定仍然保存吗？')}
          confirmLabel={t('仍然保存')}
          danger
          busy={saving}
          onConfirm={() => void handleSave(true)}
          onClose={() => setConfirm(null)}
        />
      ) : null}
      {confirm === 'delete' ? (
        <ConfirmSheet
          title={isNewDraft ? t('放弃新建路由组') : t('删除路由组')}
          message={isNewDraft ? t('确定放弃这份尚未保存的路由组草稿吗？') : t('删除后此入口（含别名匹配）将不再接受请求。不会删除成员模型、提供商或账号。')}
          confirmLabel={isNewDraft ? t('放弃草稿') : t('删除')}
          danger
          busy={saving}
          onConfirm={() => void handleDelete()}
          onClose={() => setConfirm(null)}
        />
      ) : null}
      {confirm === 'discard' ? (
        <ConfirmSheet
          title={t('撤销未保存修改')}
          message={t('将把当前草稿恢复到上次保存的状态，确定继续吗？')}
          confirmLabel={t('撤销修改')}
          onConfirm={() => {
            if (isNewDraft) {
              setConfirm(null)
              onDeleted?.()
              return
            }
            setGroup(JSON.parse(baseline) as RouteGroup)
            setConfirm(null)
            setError('')
          }}
          onClose={() => setConfirm(null)}
        />
      ) : null}
      {confirm === 'reload' ? (
        <ConfirmSheet
          title={t('重新读取配置')}
          message={t('重新读取会丢弃当前未保存的路由组修改，确定继续吗？')}
          confirmLabel={t('重新读取')}
          busy={reloading}
          onConfirm={() => {
            setConfirm(null)
            void handleReload()
          }}
          onClose={() => setConfirm(null)}
        />
      ) : null}
    </div>
  )
}

function MemberAccountsModal({
  member,
  accounts,
  liveOrder,
  onChange,
  onClose,
}: {
  member: RouteMember
  accounts: RouteWorkspaceAccount[]
  liveOrder?: string[]
  onChange: (next: RouteMember) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const providerAccounts = accounts.filter(a => a.provider === member.provider)
  const q = query.trim().toLowerCase()
  const visible = providerAccounts.filter(a => !q || `${profileAccountName(a)} ${a.email || ''}`.toLowerCase().includes(q))
  const effectiveIds = effectiveMemberAccountIds(member, accounts, liveOrder)
  const nameOf = (id: string) => profileAccountName(providerAccounts.find(a => a.id === id) || { id })

  const toggleAccount = (id: string) => {
    if (member.accountScope === 'all') {
      const excluded = member.excludedAccounts || []
      if (excluded.includes(id)) {
        onChange({ ...member, excludedAccounts: excluded.filter(key => key !== id) })
      } else {
        onChange({
          ...member,
          excludedAccounts: [...excluded, id],
          accounts: member.accounts.filter(key => key !== id),
        })
      }
      return
    }
    const list = member.accounts || []
    onChange({
      ...member,
      accounts: list.includes(id) ? list.filter(key => key !== id) : [...list, id],
    })
  }

  const orderedIds =
    member.accountOrderMode === 'manual'
      ? effectiveIds
      : member.accountScope === 'all'
        ? providerAccounts.filter(a => isMemberAccountJoined(member, a.id)).map(a => a.id)
        : member.accounts

  return (
    <AppModalWrapper
      title={`${member.model} · ${t('参与账号')}`}
      onClose={onClose}
      footer={
        <button type='button' className='fc-btn is-primary' style={{ width: '100%' }} onClick={onClose}>
          {t('完成')}
        </button>
      }
    >
      <div className='rt-field'>
        <div className='rt-field-label'>{t('账号参与范围')}</div>
        <InlinePicker
          value={member.accountScope === 'all' ? 'all' : 'selected'}
          title={t('账号参与范围')}
          options={[
            { value: 'all', label: t('全部账号自动参与（可单独排除）') },
            { value: 'selected', label: t('仅加入的账号参与') },
          ]}
          onSelect={next =>
            onChange({
              ...member,
              accountScope: next as RouteMemberAccountScope,
              accounts: next === 'all'
                ? []
                : (member.accounts?.length ? member.accounts : accounts.filter(a => a.provider === member.provider && a.enabled !== false).map(a => a.id)),
              excludedAccounts: next === 'all' ? member.excludedAccounts || [] : [],
            })
          }
        />
      </div>
      <div className='rt-field'>
        <div className='rt-field-label'>{t('账号顺序方式')}</div>
        <InlinePicker
          value={member.accountOrderMode === 'manual' ? 'manual' : 'followGroup'}
          title={t('账号顺序方式')}
          options={[
            { value: 'followGroup', label: t('跟随提供商组顺序（消耗规则）') },
            { value: 'manual', label: t('本成员手动顺序') },
          ]}
          onSelect={next =>
            onChange({
              ...member,
              accountOrderMode: next === 'manual' ? 'manual' : 'followGroup',
              accounts: effectiveMemberAccountIds(member, accounts, liveOrder),
            })
          }
        />
      </div>

      <div style={{ marginBottom: 8 }}>
        <SearchField value={query} onChange={setQuery} placeholder={t('搜索账号…')} />
      </div>

      {member.accountOrderMode === 'manual' && !q ? (
        <div style={{ marginBottom: 12 }}>
          <div className='rt-group-caption'>{t('当前生效顺序（用上/下移调整，调整后自动记为手动顺序）')}</div>
          {orderedIds.map((id, index) => {
            const account = providerAccounts.find(a => a.id === id)
            return (
              <div key={id} className='rt-account-row'>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className='rt-ellipsis' style={{ fontSize: 12.5, fontWeight: 600 }}>
                    #{index + 1} {account ? profileAccountName(account) : nameOf(id)}
                  </div>
                  {account?.enabled === false ? <div className='rt-hint'>{t('全局已停用（仍保留顺序位置）')}</div> : null}
                </div>
                <OrderButtons
                  index={index}
                  total={orderedIds.length}
                  onMove={delta =>
                    onChange({
                      ...member,
                      accounts: moveItem(orderedIds, index, delta),
                    })
                  }
                />
              </div>
            )
          })}
          <div className='rt-divider' style={{ height: 8 }} />
        </div>
      ) : null}

      <div className='rt-group-caption'>
        {member.accountScope === 'all'
          ? t('勾选表示该账号参与本成员模型（取消勾选即排除）')
          : t('勾选表示只让该账号参与本成员模型（已选 {n}）', { n: member.accounts.length })}
      </div>
      {visible.length === 0 ? <EmptyBlock icon='accounts' title={t('没有匹配账号')} /> : null}
      <div className='fc-list-group'>
        {visible.map(account => {
          const joined = isMemberAccountJoined(member, account.id)
          // scope=all 时以「参与」语义展示，更清晰
          return (
            <div key={account.id} className='fc-list-item' onClick={() => toggleAccount(account.id)}>
              <CheckBox checked={joined} onChange={() => toggleAccount(account.id)} label={profileAccountName(account)} />
              <div className='fc-list-body' style={{ marginLeft: 10 }}>
                <div className='fc-list-title'>
                  {profileAccountName(account)}
                  {account.enabled === false ? `（${t('全局停用')}）` : ''}
                </div>
                <div className='fc-list-subtitle'>{joined ? t('参与本路由组') : t('不参与本成员模型')}</div>
              </div>
            </div>
          )
        })}
      </div>
    </AppModalWrapper>
  )
}

function AppModalWrapper({ title, onClose, footer, children }: { title: string; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  return (
    <AppModal open title={title} onClose={onClose} footer={footer}>
      {children}
    </AppModal>
  )
}
