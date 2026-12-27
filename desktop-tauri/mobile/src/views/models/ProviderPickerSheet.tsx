import { useMemo, useState } from 'react'
import type { CustomProviderRecord, ManageView } from '../../core/api'
import { removeCustomProviderById } from '../../core/api'
import { providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import { EmptyBlock, SearchField, SegmentedControl, TonalChip } from '../../ui/components'
import { GlyphIcon, ProviderAvatar } from '../../ui/icons'
import { ALL_CUSTOM, isCustomProviderId } from './model-domain'
import { AddCustomProviderForm } from '../AddCustomProviderForm'
import { AppModal, ConfirmSheet } from './shared'

export function ProviderPickerSheet({
  currentProvider,
  manage,
  customProviders,
  onSelect,
  onReload,
  onCreatedCustom,
  onClose,
}: {
  currentProvider: string
  manage: ManageView | null
  customProviders: CustomProviderRecord[]
  onSelect: (providerId: string) => void
  onReload: () => Promise<void>
  onCreatedCustom: (previousIds: string[]) => Promise<void>
  onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [createMode, setCreateMode] = useState<'preset' | 'custom'>('preset')
  const [deleteTarget, setDeleteTarget] = useState<CustomProviderRecord | null>(null)
  const [deleting, setDeleting] = useState(false)

  const builtins = useMemo(() => {
    const map = new Map<string, { label: string; n: number }>()
    for (const p of manage?.providers || []) {
      if (!p.provider || isCustomProviderId(p.provider)) continue
      map.set(p.provider, { label: p.providerLabel || p.provider, n: 0 })
    }
    for (const m of manage?.models || []) {
      const key = m.provider || ''
      if (!key || isCustomProviderId(key)) continue
      const entry = map.get(key) || { label: m.providerLabel || key, n: 0 }
      entry.n++
      map.set(key, entry)
    }
    return [...map.entries()].map(([id, entry]) => ({ id, label: entry.label, n: entry.n }))
  }, [manage?.models, manage?.providers])

  const customs = useMemo(
    () => customProviders.filter(cp => isCustomProviderId(cp.id)),
    [customProviders],
  )

  const q = search.trim().toLowerCase()
  const match = (id: string, label: string) => !q || id.toLowerCase().includes(q) || label.toLowerCase().includes(q) || providerDisplayName(id, label).toLowerCase().includes(q)
  const shownBuiltins = builtins.filter(b => match(b.id, b.label))
  const shownCustoms = customs.filter(c => match(String(c.id || ''), String(c.name || c.id || '')))
  const builtinTotal = builtins.reduce((sum, b) => sum + b.n, 0)
  const customTotal = customs.reduce((sum, c) => sum + (c.models?.length || 0), 0)

  const handleDeleteCustom = async () => {
    if (!deleteTarget?.id || deleting) return
    const id = deleteTarget.id
    setDeleting(true)
    try {
      const res = await removeCustomProviderById(id)
      const notes: string[] = []
      if (res?.accountsRemoved) notes.push(t('已同时移除 {n} 个关联账号', { n: res.accountsRemoved }))
      if (res?.keysUnrestricted) notes.push(t('{n} 把原仅限该家的网关 Key 已变为不限提供商', { n: res.keysUnrestricted }))
      store.toast(`${t('已删除自定义提供商')}「${deleteTarget.name || id}」${notes.length ? `（${notes.join('；')}）` : ''}`, 'success')
      setDeleteTarget(null)
      if (currentProvider === id) onSelect('all')
      await onReload()
      void store.refresh(true)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('删除失败'), 'danger')
    } finally {
      setDeleting(false)
    }
  }

  const [createPrevIds, setCreatePrevIds] = useState<string[]>([])

  const handleCreated = async () => {
    await onCreatedCustom(createPrevIds)
    setCreating(false)
  }

  return (
    <>
      <AppModal
        title={t('选择提供商')}
        onClose={onClose}
        fixedHeader={<SearchField inSheet value={search} onChange={setSearch} placeholder={t('搜索提供商…')} />}
        footer={
          <button
            type='button'
            className='fc-btn is-primary'
            style={{ width: '100%' }}
            onClick={() => {
              setCreatePrevIds(customs.map(c => String(c.id || '')).filter(Boolean))
              setCreating(true)
            }}
          >
            <GlyphIcon name='plus' size={16} />
            <span>{t('新建自定义提供商')}</span>
          </button>
        }
      >
        {!q ? (
          <>
            <div className='mm-provider-group-title'>{t('全部内置')}</div>
            <button
              type='button'
              className={`mm-provider-item ${currentProvider === 'all' ? 'is-active' : ''}`}
              onClick={() => { onSelect('all'); onClose() }}
            >
              <span className='fc-icon-badge' style={{ width: 34, height: 34, borderRadius: 11 }}>
                <GlyphIcon name='cube' size={18} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--fc-text)' }}>
                  {t('全部（{n} 家）', { n: builtins.length })}
                </div>
                <div className='mm-provider-meta'>{t('内置与插件提供商目录')}</div>
              </div>
              <span className='mm-mini-tag'>{builtinTotal}</span>
              {currentProvider === 'all' ? <GlyphIcon name='check' size={16} /> : null}
            </button>
          </>
        ) : null}

        <div className='mm-provider-group-title'>{t('内置提供商')}</div>
        {shownBuiltins.length === 0 ? (
          <div className='mm-hint' style={{ padding: '4px 6px' }}>{q ? t('没有匹配的提供商') : t('暂无内置提供商模型，可点「获取模型」拉取目录')}</div>
        ) : (
          shownBuiltins.map(b => (
            <button
              key={b.id}
              type='button'
              className={`mm-provider-item ${currentProvider === b.id ? 'is-active' : ''}`}
              onClick={() => { onSelect(b.id); onClose() }}
            >
              <ProviderAvatar provider={b.id} label={b.label} size={34} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--fc-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {b.label}
                </div>
              </div>
              {b.n === 0 ? <TonalChip tone='warning'>{t('待获取')}</TonalChip> : <span className='mm-mini-tag'>{b.n}</span>}
              {currentProvider === b.id ? <GlyphIcon name='check' size={16} /> : null}
            </button>
          ))
        )}

        <div className='mm-provider-group-title' style={{ marginTop: 6 }}>{t('自定义提供商')}</div>
        {customs.length > 0 && !q ? (
          <button
            type='button'
            className={`mm-provider-item ${currentProvider === ALL_CUSTOM ? 'is-active' : ''}`}
            onClick={() => { onSelect(ALL_CUSTOM); onClose() }}
          >
            <ProviderAvatar provider='custom-all' label='自' size={34} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--fc-text)' }}>{t('自定义 · 全部')}</div>
            </div>
            <span className='mm-mini-tag'>{customTotal}</span>
            {currentProvider === ALL_CUSTOM ? <GlyphIcon name='check' size={16} /> : null}
          </button>
        ) : null}

        {shownCustoms.length === 0 && !q ? (
          <div className='mm-hint' style={{ padding: '6px 4px' }}>{t('还没有自定义提供商。点击下方「新建自定义提供商」，支持预设模板或自建 OpenAI / Claude / Gemini 端点。')}</div>
        ) : shownCustoms.length === 0 ? (
          <div className='mm-hint' style={{ padding: '4px' }}>{t('没有匹配的自定义提供商')}</div>
        ) : (
          shownCustoms.map(cp => {
            const id = String(cp.id || '')
            return (
              <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button
                  type='button'
                  className={`mm-provider-item ${currentProvider === id ? 'is-active' : ''}`}
                  style={{ flex: 1, minWidth: 0 }}
                  onClick={() => { onSelect(id); onClose() }}
                >
                  <ProviderAvatar provider={id} label={cp.name || id} size={34} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--fc-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {cp.name || id}
                    </div>
                    <div className='mm-provider-meta'>{cp.baseUrl || id}</div>
                  </div>
                  <span className='mm-mini-tag'>{cp.models?.length || 0}</span>
                  {currentProvider === id ? <GlyphIcon name='check' size={16} /> : null}
                </button>
                <button
                  type='button'
                  className='mm-check'
                  aria-label={t('删除自定义提供商')}
                  style={{ color: 'var(--fc-text-tertiary)', width: 34, height: 34 }}
                  onClick={() => setDeleteTarget(cp)}
                >
                  <GlyphIcon name='trash' size={16} />
                </button>
              </div>
            )
          })
        )}

        {q && shownBuiltins.length === 0 && shownCustoms.length === 0 ? (
          <EmptyBlock icon='search' title={t('未找到提供商')} description={t('换个关键词试试，或新建自定义提供商。')} />
        ) : null}
      </AppModal>

      {creating ? (
        <AppModal
          title={t('新建自定义提供商')}
          onClose={() => setCreating(false)}
          fixedHeader={
            <SegmentedControl
              value={createMode}
              onChange={setCreateMode}
              options={[
                { id: 'preset', label: t('API 预设模板') },
                { id: 'custom', label: t('自建 API 端点') },
              ]}
              inCard
            />
          }
        >
          <AddCustomProviderForm
            key={createMode}
            mode={createMode}
            onSuccess={() => void handleCreated()}
          />
        </AppModal>
      ) : null}

      {deleteTarget ? (
        <ConfirmSheet
          title={t('删除自定义提供商「{name}」？', { name: deleteTarget.name || String(deleteTarget.id || '') })}
          message={t('此操作会级联删除该提供商名下的全部账号、模型与别名映射，并更新网关 Key 的可用提供商白名单。此操作不可撤销。')}
          confirmLabel={t('删除提供商')}
          danger
          busy={deleting}
          onConfirm={handleDeleteCustom}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </>
  )
}
