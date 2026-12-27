import { useMemo, useState } from 'react'
import type { CustomProviderRecord, ManageView } from '../../core/api'
import { providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import { CommonCard } from '../../ui/components'
import { GlyphIcon, ProviderAvatar } from '../../ui/icons'
import type { PickerOption } from '../../ui/pickers'
import {
  CUSTOM_MODEL_PROTOCOLS,
  customProtocolLabel,
  effectiveCustomModelProtocol,
  inferPresetModelProtocol,
  isCustomProviderId,
  previewCustomEndpointUrl,
  sameId,
} from './model-domain'
import type { useModelMutations } from './useModelMutations'
import { AppModal, InlinePicker } from './shared'

export function AddModelSheet({
  initialProvider,
  manage,
  customProviders,
  accountProviders,
  hasAvailableAccount,
  mutations,
  onClose,
  onAdded,
}: {
  initialProvider: string
  manage: ManageView | null
  customProviders: CustomProviderRecord[]
  accountProviders: Array<{ id?: string; label?: string }>
  hasAvailableAccount: (providerId: string) => boolean
  mutations: ReturnType<typeof useModelMutations>
  onClose: () => void
  onAdded?: () => void
}) {
  const initialCustomLocked = isCustomProviderId(initialProvider)
  const [providerId, setProviderId] = useState(() => {
    if (isCustomProviderId(initialProvider)) return initialProvider
    if (initialProvider && initialProvider !== 'all' && initialProvider !== 'custom-all') return initialProvider
    return ''
  })
  const [modelId, setModelId] = useState('')
  const [protocol, setProtocol] = useState('')
  const [editStyle, setEditStyle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const options = useMemo<PickerOption<string>[]>(() => {
    const map = new Map<string, string>()
    for (const p of manage?.providers || []) {
      if (p.provider && !isCustomProviderId(p.provider)) map.set(p.provider, p.providerLabel || p.provider)
    }
    for (const p of accountProviders) {
      if (p.id && !isCustomProviderId(p.id) && !map.has(p.id)) map.set(p.id, p.label || p.id)
    }
    for (const m of manage?.models || []) {
      if (m.provider && !isCustomProviderId(m.provider) && !map.has(m.provider)) map.set(m.provider, m.providerLabel || m.provider)
    }
    const builtinOpts = [...map.entries()].map(([id, label]) => ({
      value: id,
      label,
      subtitle: '内置 / 插件提供商',
    }))
    const customOpts = customProviders
      .filter(c => isCustomProviderId(c.id))
      .map(c => ({
        value: String(c.id || ''),
        label: c.name || String(c.id || ''),
        subtitle: `自定义提供商 · ${c.baseUrl || ''}`,
      }))
    return [...builtinOpts, ...customOpts]
  }, [manage?.providers, manage?.models, accountProviders, customProviders])

  const selectedOption = options.find(o => o.value === providerId)
  const isCustom = isCustomProviderId(providerId)
  const cp = customProviders.find(c => c.id === providerId)

  const effectiveProto = isCustom
    ? protocol || inferPresetModelProtocol(cp, modelId) || cp?.protocol || 'chat_completions'
    : 'chat_completions'

  const defaultProtoLabel = (() => {
    const providerProto = customProtocolLabel(cp?.protocol || 'chat_completions', true)
    const inferred = inferPresetModelProtocol(cp, modelId)
    return inferred && inferred !== cp?.protocol
      ? `自动匹配（${customProtocolLabel(inferred, true)}）`
      : `跟随提供商默认（${providerProto}）`
  })()

  const protoOptions: PickerOption<string>[] = [
    { value: '', label: defaultProtoLabel },
    ...CUSTOM_MODEL_PROTOCOLS.map(p => ({ value: p.value, label: p.label })),
  ]

  const validate = (): string => {
    const id = modelId.trim()
    if (!providerId) return '请选择要添加到的提供商'
    if (!id) return '请填写上游模型 ID'
    if (id.length > 128) return '模型 ID 不能超过 128 个字符'
    if (isCustom) {
      if (customProviders.find(c => c.id === providerId)) {
        // 重复检查由整表保存层判重，这里先给即时反馈
      }
    } else {
      if (!/^[A-Za-z0-9_.\/:-]+$/.test(id)) return '模型 ID 只能包含字母、数字与 - _ . / :'
      if (/^[0-9]+$/.test(id)) return '纯数字 ID 不支持在此手动登记，请用提供商自己的目录'
      const dup = (manage?.models || []).some(m => m.provider === providerId && sameId(m.id, id))
      if (dup) return '模型 ID 已存在于该提供商清单中'
    }
    return ''
  }

  const handleSave = async () => {
    const msg = validate()
    if (msg) {
      setError(t(msg))
      return
    }
    setBusy(true)
    setError('')
    try {
      await mutations.addModel(providerId, modelId.trim(), isCustom ? (protocol || undefined) : undefined, isCustom && effectiveProto === 'images' && editStyle ? editStyle : undefined)
      await mutations.reload()
      const accountOk = hasAvailableAccount(providerId)
      if (!isCustom && !accountOk) {
        store.toast(t('已登记 {id}；该提供商暂无可用账号，添加并启用账号后会出现在列表中', { id: modelId.trim() }), 'info')
      } else {
        store.toast(t('已添加模型 {id}', { id: modelId.trim() }), 'success')
      }
      onAdded?.()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('添加模型失败'))
    } finally {
      setBusy(false)
    }
  }

  const endpointPreview = isCustom && cp
    ? previewCustomEndpointUrl(cp.baseUrl, effectiveCustomModelProtocol(cp, modelId, protocol), cp.urlSuffix).replace('{model}', modelId.trim() || '{model}')
    : ''

  return (
    <AppModal
      title={t('添加模型')}
      onClose={onClose}
      blockClose={busy}
      footer={
        <>
          <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={busy} onClick={onClose}>{t('取消')}</button>
          <button type='button' className='fc-btn is-primary' style={{ flex: 2 }} disabled={busy || !modelId.trim() || !providerId} onClick={() => void handleSave()}>
            {busy ? t('添加中…') : t('添加模型')}
          </button>
        </>
      }
    >
      <CommonCard>
        <div className='mm-field'>
          <span className='mm-label'>{t('提供商')}</span>
          {initialCustomLocked ? (
            <div className='mm-field-row' style={{ justifyContent: 'flex-start', gap: 8 }}>
              <ProviderAvatar provider={providerId} label={selectedOption?.label} size={28} />
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>{selectedOption?.label || providerId}</span>
              <span className='mm-mini-tag'>{t('已锁定')}</span>
            </div>
          ) : (
            <InlinePicker
              value={providerId}
              options={options}
              title={t('选择提供商')}
              placeholder={t('请选择提供商')}
              searchable
              searchPlaceholder={t('搜索内置或自定义提供商…')}
              onSelect={next => {
                setProviderId(next)
                setProtocol('')
                setEditStyle('')
                setError('')
              }}
            />
          )}
        </div>

        <div className='mm-field'>
          <label className='mm-label'>{t('上游模型 ID')}</label>
          <input
            type='text'
            className='fc-input fc-mono'
            maxLength={128}
            value={modelId}
            placeholder={t('例如 gpt-5.5-preview')}
            autoCapitalize='none'
            autoCorrect='off'
            onChange={e => {
              setModelId(e.target.value)
              setError('')
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleSave()
              }
            }}
          />
          {!isCustom && providerId ? (
            <span className='mm-hint'>{t('内置提供商只接受字母数字与 - _ . / :（≤128 字符）；添加后默认开启。')}</span>
          ) : null}
        </div>

        {isCustom && providerId ? (
          <>
            <div className='mm-field'>
              <span className='mm-label'>{t('请求协议')}</span>
              <InlinePicker value={protocol} options={protoOptions} title={t('选择请求协议')} onSelect={setProtocol} />
            </div>
            {effectiveProto === 'images' ? (
              <div className='mm-field'>
                <span className='mm-label'>{t('图片编辑格式（/images/edits）')}</span>
                <InlinePicker
                  value={editStyle}
                  options={[
                    { value: '', label: t('跟随提供商默认') },
                    { value: 'multipart', label: '表单上传（multipart/form-data）' },
                    { value: 'json', label: '纯 JSON（images[].image_url）' },
                  ]}
                  title={t('图片编辑格式')}
                  onSelect={setEditStyle}
                />
              </div>
            ) : null}
            {endpointPreview ? (
              <div className='mm-field'>
                <span className='mm-label'>{t('转发地址预览')}</span>
                <div className='mm-fp-banner fc-mono' style={{ fontSize: 11, wordBreak: 'break-all' }}>{endpointPreview}</div>
              </div>
            ) : null}
          </>
        ) : null}

        {providerId ? (
          <div className='mm-hint'>
            {t('添加到：{label} · 模型名 {id}', { label: providerDisplayName(providerId, selectedOption?.label), id: modelId.trim() || '—' })}
          </div>
        ) : null}
        {error ? <div className='mm-error'>{error}</div> : null}
      </CommonCard>

      {!isCustom && providerId && !hasAvailableAccount(providerId) ? (
        <div className='mm-hint' style={{ color: 'var(--fc-warning)' }}>
          <GlyphIcon name='alert' size={13} /> {t('提示：该提供商当前没有可用账号，模型登记后需启用账号才会显示与参与路由。')}
        </div>
      ) : null}
    </AppModal>
  )
}
