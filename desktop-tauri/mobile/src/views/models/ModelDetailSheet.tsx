import { useEffect, useMemo, useState } from 'react'
import type { CustomProviderRecord, ManageModel, ManageMapping } from '../../core/api'
import { copyText, providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import { CommonCard, CommonSwitch, SectionHeader, SegmentedControl } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import {
  bindingsOf,
  isCustomProviderId,
  modelRowId,
  reasoningCandidates,
  type Binding,
} from './model-domain'
import type { useModelMutations } from './useModelMutations'
import { CapabilitiesTab, PricingInfoTab } from './ModelDetailTabs'
import { AppModal, ConfirmSheet, ReasoningLevelEditor } from './shared'

export type DetailTab = 'mapping' | 'caps' | 'pricing'

export function ModelDetailSheet({
  model,
  mappings,
  shownModels,
  customProviders,
  viewReasoningLevels,
  initialTab = 'mapping',
  mutations,
  onNavigate,
  onClose,
  onOpenTest,
}: {
  model: ManageModel
  mappings: ManageMapping[]
  shownModels: ManageModel[]
  customProviders: CustomProviderRecord[]
  viewReasoningLevels?: string[]
  initialTab?: DetailTab
  mutations: ReturnType<typeof useModelMutations>
  onNavigate: (next: ManageModel) => void
  onClose: () => void
  onOpenTest: (model: ManageModel) => void
}) {
  const [tab, setTab] = useState<DetailTab>(initialTab)
  const [alias, setAlias] = useState('')
  const [newReasoning, setNewReasoning] = useState('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<Binding | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [copied, setCopied] = useState(false)

  const providerId = model.provider || ''
  const modelId = modelRowId(model)
  const bindings = useMemo(() => bindingsOf(model, mappings), [model, mappings])
  const candidates = useMemo(() => reasoningCandidates(model, viewReasoningLevels), [model, viewReasoningLevels])
  const masterOn = bindings.some(b => b.enabled)
  const masterBusy = mutations.pendingKeys.has(`master:${providerId}:${modelId}`)

  useEffect(() => {
    setTab(initialTab)
    setAlias('')
    setNewReasoning('')
    setAddError('')
  }, [providerId, modelId, initialTab])

  const index = shownModels.findIndex(m => m.provider === providerId && modelRowId(m) === modelId)
  const total = shownModels.length
  const providerLabel = providerDisplayName(providerId, model.providerLabel)

  const handleCopy = async () => {
    const ok = await copyText(modelId)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    }
    store.toast(ok ? t('已复制模型 ID') : t('复制失败'), ok ? 'success' : 'danger')
  }

  const handleBindingToggle = async (b: Binding, next: boolean) => {
    try {
      await mutations.setBinding(model, b.alias, { enabled: next }, b.target)
      store.toast(next ? t('已启用映射 {alias}', { alias: b.alias }) : t('已关闭映射 {alias}', { alias: b.alias }), 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('切换失败'), 'danger')
    }
  }

  const handleReasoningSave = async (b: Binding, level: string) => {
    try {
      await mutations.setBinding(model, b.alias, { reasoning: level }, b.target)
      store.toast(t('已更新思考等级'), 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('保存思考等级失败'), 'danger')
    }
  }

  const handleAddAlias = async () => {
    const clean = alias.trim()
    setAddError('')
    if (!clean) return
    if (clean.length > 128 || /[\r\n]/.test(clean)) {
      setAddError(t('别名需不超过 128 个字符且不能包含换行'))
      return
    }
    if (newReasoning.length > 32) {
      setAddError(t('思考等级不能超过 32 个字符'))
      return
    }
    const dup = bindings.find(b => b.alias.toLowerCase() === clean.toLowerCase())
    if (dup) {
      setAddError(t('该名称已在此模型的绑定列表中，请直接修改现有绑定或换一个名称'))
      return
    }
    setAdding(true)
    try {
      await mutations.setBinding(model, clean, { create: true, enabled: true, reasoning: newReasoning }, modelId)
      setAlias('')
      setNewReasoning('')
      store.toast(t('已添加映射并同步到 /v1/models'), 'success')
    } catch (err) {
      setAddError(err instanceof Error ? err.message : t('添加映射失败'))
    } finally {
      setAdding(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return
    setDeleting(true)
    try {
      await mutations.removeBinding(model, confirmDelete.alias, confirmDelete.target)
      store.toast(t('已删除映射 {alias}', { alias: confirmDelete.alias }), 'success')
      setConfirmDelete(null)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('删除失败'), 'danger')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <AppModal
      title={
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className='mm-mini-tag is-blue' style={{ flex: 'none', maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {providerLabel}
            </span>
          </div>
          <div className='fc-mono' style={{ fontSize: 13.5, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {modelId}
          </div>
        </div>
      }
      onClose={onClose}
      blockClose={adding || masterBusy}
      actions={
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {index >= 0 && total > 1 ? (
            <>
              <button
                type='button'
                className='fc-tonal-icon-btn'
                style={{ width: 30, minWidth: 30, height: 30, padding: 0 }}
                disabled={index <= 0}
                title={t('上一个模型')}
                onClick={() => onNavigate(shownModels[index - 1])}
              >
                <GlyphIcon name='arrow-up' size={15} />
              </button>
              <button
                type='button'
                className='fc-tonal-icon-btn'
                style={{ width: 30, minWidth: 30, height: 30, padding: 0 }}
                disabled={index >= total - 1}
                title={t('下一个模型')}
                onClick={() => onNavigate(shownModels[index + 1])}
              >
                <GlyphIcon name='arrow-down' size={15} />
              </button>
            </>
          ) : null}
          <button
            type='button'
            className='fc-btn is-tonal is-sm is-pill'
            style={{ height: 30, padding: '0 10px' }}
            onClick={() => onOpenTest(model)}
          >
            <GlyphIcon name='bolt' size={13} />
            <span>{t('测试')}</span>
          </button>
        </div>
      }
      fixedHeader={
        <SegmentedControl
          options={[
            { id: 'mapping', label: t('映射与等级') },
            { id: 'caps', label: t('能力与规格') },
            { id: 'pricing', label: t('计价与信息') },
          ]}
          value={tab}
          onChange={setTab}
          inCard
        />
      }
    >
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
            <button type='button' className='fc-btn is-sm is-tonal is-pill' onClick={() => void handleCopy()} title={t('复制模型 ID')}>
              <GlyphIcon name='copy' size={13} />
              <span>{copied ? t('已复制') : t('复制模型 ID')}</span>
            </button>
            {model.name && model.name !== modelId ? (
              <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{model.name}</span>
            ) : null}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: masterOn ? 'var(--fc-primary)' : 'var(--fc-text-tertiary)' }}>
              {masterOn ? t('已启用') : t('已禁用')}
            </span>
            <CommonSwitch
              checked={masterOn}
              disabled={masterBusy}
              onChange={next => {
                void (async () => {
                  try {
                    await mutations.setMasterEnabled(model, next, mappings)
                    store.toast(next ? t('已启用 {id}', { id: modelId }) : t('已禁用 {id}', { id: modelId }), 'success')
                  } catch (err) {
                    store.toast(err instanceof Error ? err.message : t('修改状态失败'), 'danger')
                  }
                })()
              }}
            />
          </div>
        </div>
      </CommonCard>

      {tab === 'mapping' ? (
        <>
          <SectionHeader title={`${t('当前对外绑定')}（${bindings.length}）`} />
          {bindings.map(b => {
            const isFixed = typeof model.reasoningFixedLevel === 'string' && Boolean(model.reasoningFixedLevel)
            const bindingOff = model.reasoningBindingSupported === false
            return (
              <div key={`${b.alias}\u0001${b.isDefault ? 'd' : 'm'}`} className={`mm-bind-card ${b.enabled ? '' : 'is-off'}`}>
                <div className='mm-bind-top'>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, minWidth: 0, flex: 1 }}>
                    <span className='mm-bind-alias fc-mono'>{b.alias}</span>
                    {b.isDefault ? <span className='mm-mini-tag is-blue'>{t('默认')}</span> : null}
                    {b.ownedBy ? <span className='mm-mini-tag'>{b.ownedBy}</span> : null}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 'none' }}>
                    {!b.isDefault ? (
                      <button
                        type='button'
                        className='mm-check'
                        style={{ width: 26, height: 26, marginTop: 0, color: 'var(--fc-text-tertiary)' }}
                        aria-label={t('删除映射 {alias}', { alias: b.alias })}
                        onClick={() => setConfirmDelete(b)}
                      >
                        <GlyphIcon name='trash' size={15} />
                      </button>
                    ) : null}
                    <CommonSwitch checked={b.enabled} onChange={next => void handleBindingToggle(b, next)} />
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }} className='fc-mono'>
                  {b.alias === b.target ? t('下游请求名即上游模型 ID') : `→ ${b.target}`}
                </div>
                <div className='mm-field' style={{ paddingTop: 4, borderTop: '1px solid var(--fc-divider)' }}>
                  <span className='mm-label' style={{ fontSize: 12 }}>{t('思考等级')}</span>
                  {isFixed ? (
                    <div><TonalChipStatic text={`固定思考档位 ${String(model.reasoningFixedLevel)}`} /></div>
                  ) : bindingOff ? (
                    <div className='mm-hint'>{t('当前通道未声明可用档位')}</div>
                  ) : (
                    <ReasoningLevelEditor
                      value={b.reasoning}
                      candidates={candidates}
                      onChange={lvl => void handleReasoningSave(b, lvl)}
                      allowCustom={model.reasoningBindingSupported !== false}
                    />
                  )}
                </div>
              </div>
            )
          })}

          <SectionHeader title={t('新增对外别名')} />
          <CommonCard>
            <div className='mm-field'>
              <label className='mm-label'>{t('对外映射名（下游请求时用）')}</label>
              <input
                type='text'
                className='fc-input fc-mono'
                maxLength={128}
                value={alias}
                placeholder='例如 gpt-4o'
                onChange={e => {
                  setAlias(e.target.value)
                  setAddError('')
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void handleAddAlias()
                  }
                }}
              />
            </div>
            <div className='mm-field'>
              <span className='mm-label'>{t('思考等级')}</span>
              <ReasoningLevelEditor
                value={newReasoning}
                candidates={candidates}
                onChange={setNewReasoning}
                allowCustom
              />
            </div>
            {addError ? <div className='mm-error'>{addError}</div> : null}
            <div className='mm-hint'>
              {t('预览：下游请求 {alias} → 转发 {target}', { alias: alias.trim() || '…', target: modelId })}
              {newReasoning ? ` · ${newReasoning}` : ''}
            </div>
            <button
              type='button'
              className='fc-btn is-primary'
              style={{ width: '100%' }}
              disabled={!alias.trim() || adding}
              onClick={() => void handleAddAlias()}
            >
              <GlyphIcon name='plus' size={15} />
              <span>{adding ? t('添加中…') : t('添加映射')}</span>
            </button>
          </CommonCard>
          {isCustomProviderId(providerId) ? (
            <div className='mm-hint'>{t('启用同名别名会自动关闭该自定义提供商下其他同名绑定，与 Web 行为一致。')}</div>
          ) : null}
        </>
      ) : null}

      {tab === 'caps' ? (
        <CapabilitiesTab
          model={model}
          customProviders={customProviders}
          mutations={mutations}
        />
      ) : null}

      {tab === 'pricing' ? (
        <PricingInfoTab
          model={model}
          customProviders={customProviders}
          mutations={mutations}
          onRemoved={onClose}
        />
      ) : null}

      {confirmDelete ? (
        <ConfirmSheet
          title={t('删除映射 {alias}？', { alias: confirmDelete.alias })}
          message={`${confirmDelete.alias} → ${confirmDelete.target}\n\n${t('删除后下游再请求该别名将不再命中此模型。')}`}
          confirmLabel={t('删除')}
          danger
          busy={deleting}
          onConfirm={handleConfirmDelete}
          onClose={() => setConfirmDelete(null)}
        />
      ) : null}
    </AppModal>
  )
}

function TonalChipStatic({ text }: { text: string }) {
  return <span className='mm-mini-tag is-blue'>{text}</span>
}
