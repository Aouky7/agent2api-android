import { useEffect, useMemo, useState } from 'react'
import {
  fetchModelPricing,
  saveModelPricing,
  type ModelPrice,
  type ModelPricingSettingsData,
} from '../../core/api-features'
import { formatUnitPrice, isExplicitFreePrice, pricingSourceLabel, syncPricingDisplay, usePricingDisplay } from '../../core/pricing'
import { providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import type { CapabilityPatchValue, CustomProviderRecord, ManageModel } from '../../core/api'
import { CommonCard, ConnectedButtonGroup, SectionHeader, TonalChip } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import type { PickerOption } from '../../ui/pickers'
import {
  BOOLEAN_CAP_KEYS,
  CAPABILITY_LABELS,
  CUSTOM_MODEL_PROTOCOLS,
  customProtocolLabel,
  inferPresetModelProtocol,
  isCustomProviderId,
  overridesOf,
  previewCustomEndpointUrl,
  reasoningCandidates,
  STANDARD_REASONING_LEVELS,
} from './model-domain'
import type { useModelMutations } from './useModelMutations'
import { ConfirmSheet, InlinePicker } from './shared'

type Mutations = ReturnType<typeof useModelMutations>

function tokenText(v: unknown): string {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? String(v) : ''
}

function boolDraftOf(v: unknown): 'inherit' | 'on' | 'off' {
  if (v === true) return 'on'
  if (v === false) return 'off'
  return 'inherit'
}

function booleanDraftsOf(
  caps: Record<string, unknown>,
  overrideKeys: string[],
): Record<string, 'inherit' | 'on' | 'off'> {
  return {
    supportsToolCall: overrideKeys.includes('supportsToolCall') ? boolDraftOf(caps.supportsToolCall) : 'inherit',
    supportsImages: overrideKeys.includes('supportsImages') ? boolDraftOf(caps.supportsImages) : 'inherit',
    supportsVideo: overrideKeys.includes('supportsVideo') ? boolDraftOf(caps.supportsVideo) : 'inherit',
    supportsReasoning: overrideKeys.includes('supportsReasoning') ? boolDraftOf(caps.supportsReasoning) : 'inherit',
  }
}

function capSourceLabel(src: unknown): string {
  switch (String(src || '')) {
    case 'upstream': return '上游'
    case 'modelsdev': return 'models.dev'
    case 'user': return '手动'
    case 'gateway': return '网关'
    default: return ''
  }
}

function initialReasoningLevelsOverride(
  model: ManageModel,
  customProviders: CustomProviderRecord[],
): string[] | null {
  const id = model.id || ''
  if (isCustomProviderId(model.provider)) {
    const cp = customProviders.find(c => c.id === model.provider)
    const rawItem = (cp?.models || []).find(m => String(m.id || '').toLowerCase() === id.toLowerCase())
    const raw = rawItem?.capabilities?.reasoningLevels
    return Array.isArray(raw) ? raw.map(String).filter(Boolean) : null
  }
  if (overridesOf(model).includes('reasoningLevels')) {
    const caps = (model.capabilities || {}) as Record<string, unknown>
    if (Array.isArray(caps.reasoningLevels)) return caps.reasoningLevels.map(String).filter(Boolean)
    return []
  }
  return null
}

export function CapabilitiesTab({
  model,
  customProviders,
  mutations,
  onBusyChange,
}: {
  model: ManageModel
  customProviders: CustomProviderRecord[]
  mutations: Mutations
  onBusyChange?: (busy: boolean) => void
}) {
  const providerId = model.provider || ''
  const modelId = model.id || model.name || ''
  const isCustom = isCustomProviderId(providerId)
  const cp = customProviders.find(c => c.id === providerId)
  const caps = (model.capabilities && typeof model.capabilities === 'object' ? model.capabilities : {}) as Record<string, unknown>
  const overrideKeys = overridesOf(model)
  const candidates = reasoningCandidates(model)

  const [inputTokens, setInputTokens] = useState(() => overrideKeys.includes('maxInputTokens') ? tokenText(caps.maxInputTokens) : '')
  const [outputTokens, setOutputTokens] = useState(() => overrideKeys.includes('maxOutputTokens') ? tokenText(caps.maxOutputTokens) : '')
  const [booleans, setBooleans] = useState<Record<string, 'inherit' | 'on' | 'off'>>(() => booleanDraftsOf(caps, overrideKeys))
  const [levelsOverride, setLevelsOverride] = useState<string[] | null>(() => initialReasoningLevelsOverride(model, customProviders))
  const [newLevel, setNewLevel] = useState('')
  const [saving, setSaving] = useState(false)
  const [fieldBusy, setFieldBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setInputTokens(overrideKeys.includes('maxInputTokens') ? tokenText(caps.maxInputTokens) : '')
    setOutputTokens(overrideKeys.includes('maxOutputTokens') ? tokenText(caps.maxOutputTokens) : '')
    setBooleans(booleanDraftsOf(caps, overrideKeys))
    setLevelsOverride(initialReasoningLevelsOverride(model, customProviders))
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId, modelId])

  const providerDefaultProto = customProtocolLabel(cp?.protocol || 'chat_completions', true)
  const inferredProto = inferPresetModelProtocol(cp, modelId)
  const defaultProtoLabel = inferredProto && inferredProto !== cp?.protocol
    ? `自动匹配（${customProtocolLabel(inferredProto, true)}）`
    : `跟随提供商默认（${providerDefaultProto}）`
  const effectiveProto = String(model.effectiveProtocol || '')

  const protocolOptions: PickerOption<string>[] = [
    { value: '', label: defaultProtoLabel },
    ...CUSTOM_MODEL_PROTOCOLS.map(p => ({ value: p.value, label: p.label })),
  ]
  const styleOptions: PickerOption<string>[] = [
    { value: '', label: `跟随提供商默认（${model.providerImagesEditStyle === 'json' ? '纯 JSON' : '表单上传'}）` },
    { value: 'multipart', label: '表单上传（multipart/form-data）' },
    { value: 'json', label: '纯 JSON（images[].image_url）' },
  ]

  const handleFieldChange = async (fields: { protocol?: string | null; imagesEditStyle?: string | null }) => {
    if (fieldBusy) return
    setFieldBusy(true)
    try {
      await mutations.updateModelFields(providerId, modelId, fields)
      store.toast(t('已更新模型协议设置'), 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('保存失败'), 'danger')
    } finally {
      setFieldBusy(false)
    }
  }

  const handleSave = async () => {
    if (saving) return
    setError('')
    const parseToken = (text: string, label: string): number | null => {
      if (!text.trim()) return null
      const n = Number(text.trim())
      if (!Number.isInteger(n) || n < 1 || n > 100_000_000) {
        throw new Error(`${label}需为 1 ~ 100,000,000 的整数，留空表示继承`)
      }
      return n
    }
    try {
      const maxInputTokens = parseToken(inputTokens, t('上下文窗口'))
      const maxOutputTokens = parseToken(outputTokens, t('最大输出 Token'))
      const patch: Record<string, CapabilityPatchValue> = {
        maxInputTokens,
        maxOutputTokens,
      }
      for (const key of BOOLEAN_CAP_KEYS) {
        const d = booleans[key] || 'inherit'
        patch[key] = d === 'inherit' ? null : d === 'on'
      }
      if (booleans.supportsReasoning === 'off') patch.reasoningLevels = null
      else patch.reasoningLevels = levelsOverride !== null ? levelsOverride : null

      setSaving(true)
      onBusyChange?.(true)
      await mutations.saveCapabilities(model, patch)
      store.toast(t('已保存能力设置'), 'success')
    } catch (err) {
      setError(err instanceof Error ? err.message : t('保存失败'))
    } finally {
      setSaving(false)
      onBusyChange?.(false)
    }
  }

  const toggleStandardLevel = (level: string) => {
    if (booleans.supportsReasoning === 'off') return
    const base = levelsOverride ?? [...STANDARD_REASONING_LEVELS]
    if (base.includes(level)) {
      setLevelsOverride(base.filter(l => l !== level))
    } else {
      const next = [...base, level]
      next.sort((a, b) => {
        const ia = (STANDARD_REASONING_LEVELS as readonly string[]).indexOf(a)
        const ib = (STANDARD_REASONING_LEVELS as readonly string[]).indexOf(b)
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
      })
      setLevelsOverride(next)
    }
  }

  const addCustomLevel = () => {
    const text = newLevel.trim()
    if (!text) return
    if (/[\s\u0000-\u001f\u007f]/.test(text) || text.length > 32) {
      setError(t('思考档位不能包含空格或控制字符，且不超过 32 个字符'))
      return
    }
    const base = levelsOverride ?? []
    if (base.length >= 16) {
      setError(t('最多声明 16 个思考档位'))
      return
    }
    if (base.some(l => l.toLowerCase() === text.toLowerCase())) {
      setNewLevel('')
      return
    }
    setLevelsOverride([...base, text])
    setNewLevel('')
    setError('')
  }

  const activeLevels = levelsOverride !== null ? levelsOverride : (Array.isArray(caps.reasoningLevels) ? caps.reasoningLevels.map(String) : candidates)
  const customLevels = activeLevels.filter(l => !(STANDARD_REASONING_LEVELS as readonly string[]).includes(l))

  return (
    <>
      {isCustom ? (
        <>
          <SectionHeader title={t('请求协议（自定义提供商）')} />
          <CommonCard>
            <div className='mm-field'>
              <span className='mm-label'>{t('请求协议')}</span>
              <InlinePicker
                value={model.protocol || ''}
                options={protocolOptions}
                title={t('选择请求协议')}
                disabled={fieldBusy}
                onSelect={next => void handleFieldChange({ protocol: next || null })}
              />
            </div>
            <div className='mm-field'>
              <span className='mm-label'>{t('请求地址预览')}</span>
              <div className='fc-mono mm-fp-banner' style={{ fontSize: 11.5, wordBreak: 'break-all' }}>
                {previewCustomEndpointUrl(cp?.baseUrl, effectiveProto || model.protocol || cp?.protocol, cp?.urlSuffix) || '—'}
              </div>
            </div>
            {effectiveProto === 'images' ? (
              <div className='mm-field'>
                <span className='mm-label'>{t('图片编辑格式（/images/edits）')}</span>
                <InlinePicker
                  value={model.imagesEditStyle || ''}
                  options={styleOptions}
                  title={t('图片编辑格式')}
                  disabled={fieldBusy}
                  onSelect={next => void handleFieldChange({ imagesEditStyle: next || null })}
                />
              </div>
            ) : null}
          </CommonCard>
        </>
      ) : null}

      <SectionHeader title={t('上下文与输出上限')} />
      <CommonCard>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div className='mm-field'>
            <div className='mm-field-row'>
              <label className='mm-label'>{t('上下文窗口')}</label>
              {inputTokens && overrideKeys.includes('maxInputTokens') ? (
                <button type='button' className='mm-active-chip' onClick={() => setInputTokens('')}>{t('恢复继承')}</button>
              ) : null}
            </div>
            <input
              type='text'
              inputMode='numeric'
              className='fc-input fc-mono'
              value={inputTokens}
              placeholder={tokenText(caps.maxInputTokens) || t('未声明')}
              onChange={e => setInputTokens(e.target.value.replace(/[^0-9]/g, ''))}
            />
            <span className='mm-hint'>
              {overrideKeys.includes('maxInputTokens')
                ? t('已手动覆盖')
                : `${t('来源：上游 / 自动补齐')}${tokenText(caps.maxInputTokens) ? ` · ${t('当前')}：${tokenText(caps.maxInputTokens)}` : ''}`}
            </span>
          </div>
          <div className='mm-field'>
            <div className='mm-field-row'>
              <label className='mm-label'>{t('最大输出 Token')}</label>
              {outputTokens && overrideKeys.includes('maxOutputTokens') ? (
                <button type='button' className='mm-active-chip' onClick={() => setOutputTokens('')}>{t('恢复继承')}</button>
              ) : null}
            </div>
            <input
              type='text'
              inputMode='numeric'
              className='fc-input fc-mono'
              value={outputTokens}
              placeholder={tokenText(caps.maxOutputTokens) || t('未声明')}
              onChange={e => setOutputTokens(e.target.value.replace(/[^0-9]/g, ''))}
            />
            <span className='mm-hint'>
              {overrideKeys.includes('maxOutputTokens')
                ? t('已手动覆盖')
                : `${t('来源：上游 / 自动补齐')}${tokenText(caps.maxOutputTokens) ? ` · ${t('当前')}：${tokenText(caps.maxOutputTokens)}` : ''}`}
            </span>
          </div>
        </div>
      </CommonCard>

      <SectionHeader title={t('能力声明（通知下游客户端）')} />
      <CommonCard>
        <div className='mm-tri-grid'>
          {BOOLEAN_CAP_KEYS.map(key => {
            const srcLabel = capSourceLabel(model.capSources?.[key])
            return (
              <div key={key} className='mm-field' style={{ paddingBottom: 6, borderBottom: '1px solid var(--fc-divider)' }}>
                <div className='mm-field-row'>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{t(CAPABILITY_LABELS[key])}</span>
                  <span className='mm-hint'>
                    {srcLabel ? `${srcLabel} · ` : ''}{t('当前')}：{caps[key] === true ? t('支持') : caps[key] === false ? t('不支持') : t('未声明')}
                  </span>
                </div>
                <ConnectedButtonGroup
                  value={booleans[key] || 'inherit'}
                  onChange={v => setBooleans(prev => ({ ...prev, [key]: v as 'inherit' | 'on' | 'off' }))}
                  options={[
                    { id: 'inherit', label: isCustom ? '自动' : '继承' },
                    { id: 'on', label: '支持' },
                    { id: 'off', label: '不支持' },
                  ]}
                />
              </div>
            )
          })}
        </div>
        {model.toolCallingMode ? (
          <div className='mm-hint'>
            {model.toolCallingMode === 'emulated'
              ? t('当前通道使用网关模拟工具调用；这里的声明只影响 /v1/models 输出，不会开启或关闭实际适配。')
              : t('当前通道标记为不启用工具调用；这里的声明只影响对外目录。')}
          </div>
        ) : null}
      </CommonCard>

      <SectionHeader
        title={t('思考档位声明（/v1/models）')}
        trailing={
          levelsOverride !== null ? (
            <button type='button' className='mm-active-chip' onClick={() => setLevelsOverride(null)}>
              {isCustom ? t('恢复默认') : t('恢复继承')}
            </button>
          ) : undefined
        }
      />
      <CommonCard>
        <div className='mm-hint'>
          {t('控制网关通过 /v1/models 向客户端声明的可用思考档位；模型路由时实际用哪一档在「映射与等级」里配置。')}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, opacity: booleans.supportsReasoning === 'off' ? 0.5 : 1 }}>
          {STANDARD_REASONING_LEVELS.map(level => {
            const on = activeLevels.includes(level)
            return (
              <button
                key={level}
                type='button'
                className={`fc-btn is-sm is-pill ${on ? 'is-tonal' : ''}`}
                style={on ? { border: '1px solid var(--fc-primary)', color: 'var(--fc-primary)' } : undefined}
                disabled={booleans.supportsReasoning === 'off'}
                onClick={() => toggleStandardLevel(level)}
              >
                {on ? '✓ ' : '+ '}{level}
              </button>
            )
          })}
          {customLevels.map(level => (
            <button
              key={level}
              type='button'
              className='fc-btn is-sm is-pill is-tonal'
              style={{ border: '1px solid var(--fc-primary)', color: 'var(--fc-primary)' }}
              disabled={booleans.supportsReasoning === 'off'}
              onClick={() => setLevelsOverride(activeLevels.filter(l => l !== level))}
              title={t('点击移除')}
            >
              {level} ×
            </button>
          ))}
        </div>
        {levelsOverride !== null ? (
          <>
            <div className='mm-hint'>
              {t('当前为手动声明模式（{n} 项）；若上方一个档位都不选，将声明空列表。', { n: levelsOverride.length })}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type='text'
                className='fc-input'
                style={{ flex: 1, minWidth: 0 }}
                value={newLevel}
                placeholder={t('添加自定义档位，如 ultra')}
                onChange={e => setNewLevel(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addCustomLevel()
                  }
                }}
              />
              <button type='button' className='fc-btn is-tonal' disabled={!newLevel.trim()} onClick={addCustomLevel}>
                {t('添加')}
              </button>
            </div>
          </>
        ) : (
          <button type='button' className='fc-btn is-sm is-tonal' style={{ alignSelf: 'flex-start' }} onClick={() => setLevelsOverride(activeLevels)}>
            {t('自定义声明档位')}
          </button>
        )}
        {booleans.supportsReasoning === 'off' ? (
          <div className='mm-hint'>{t('当前「支持思考」设为不支持，保存时不会声明思考档位。')}</div>
        ) : null}
      </CommonCard>

      {error ? <div className='mm-error'>{error}</div> : null}
      <button type='button' className='fc-btn is-primary' style={{ width: '100%' }} disabled={saving} onClick={() => void handleSave()}>
        {saving ? t('保存中…') : t('保存能力设置')}
      </button>
    </>
  )
}

/* ─── 计价与信息 Tab ───────────────────────────────────────── */

type CostMode = 'auto' | 'price' | 'credit'
type PriceMode = 'default' | 'custom' | 'same_as'

type TierDraft = { above: string; input: string; output: string }

function priceSourceTagLabel(p: ManageModel['pricing']): string {
  if (!p || !p.priced) return '未定价'
  return pricingSourceLabel(p.source)
}

export function PricingInfoTab({
  model,
  customProviders,
  mutations,
  onRemoved,
}: {
  model: ManageModel
  customProviders: CustomProviderRecord[]
  mutations: Mutations
  onRemoved: () => void
}) {
  const display = usePricingDisplay()
  const providerId = model.provider || ''
  const modelId = model.id || model.name || ''
  const isCustom = isCustomProviderId(providerId)
  const p = model.pricing
  const eff = p?.effective || p?.base
  const [settings, setSettings] = useState<ModelPricingSettingsData | null>(null)
  const [settingsErr, setSettingsErr] = useState('')
  const [targetKey, setTargetKey] = useState(`${providerId}/${modelId}`)
  const [costMode, setCostMode] = useState<CostMode>('auto')
  const [creditRateText, setCreditRateText] = useState('')
  const [priceMode, setPriceMode] = useState<PriceMode>('default')
  const [priceCurrency, setPriceCurrency] = useState<'usd' | 'cny'>('usd')
  const [inputPrice, setInputPrice] = useState('')
  const [outputPrice, setOutputPrice] = useState('')
  const [cacheRead, setCacheRead] = useState('')
  const [cacheWrite, setCacheWrite] = useState('')
  const [cacheWrite1h, setCacheWrite1h] = useState('')
  const [tiers, setTiers] = useState<TierDraft[]>([])
  const [sameAs, setSameAs] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)

  const exactKey = `${providerId}/${modelId}`
  const providerWildKey = `${providerId}/*`
  const modelWildKey = `*/${modelId}`

  const applyKeyDraft = (data: ModelPricingSettingsData, key: string) => {
    setTargetKey(key)
    const cm = data.modelCostModes?.[key]
    setCostMode(cm === 'price' || cm === 'credit' ? cm : 'auto')
    const cr = data.modelCreditRates?.[key]
    setCreditRateText(typeof cr === 'number' && Number.isFinite(cr) ? String(cr) : '')
    const custom = data.modelPrices?.[key]
    const ref = data.modelSameAs?.[key]
    if (custom) {
      setPriceMode('custom')
      setPriceCurrency(custom.currency === 'cny' ? 'cny' : 'usd')
      setInputPrice(String(custom.input ?? 0))
      setOutputPrice(String(custom.output ?? 0))
      setCacheRead(custom.cacheRead ? String(custom.cacheRead) : '')
      setCacheWrite(custom.cacheWrite ? String(custom.cacheWrite) : '')
      setCacheWrite1h(custom.cacheWrite1h ? String(custom.cacheWrite1h) : '')
      setTiers((custom.tiers || []).map(tier => ({
        above: String(tier.above),
        input: String(tier.input),
        output: String(tier.output),
      })))
    } else if (ref) {
      setPriceMode('same_as')
      setSameAs(ref)
      setTiers([])
    } else {
      setPriceMode('default')
      setPriceCurrency(data.currency || display.currency)
      setInputPrice('')
      setOutputPrice('')
      setCacheRead('')
      setCacheWrite('')
      setCacheWrite1h('')
      setTiers([])
    }
    setSameAs(ref || '')
  }

  useEffect(() => {
    let cancelled = false
    fetchModelPricing()
      .then(data => {
        if (cancelled) return
        setSettings(data)
        syncPricingDisplay({ currency: data.currency, exchangeRate: data.fx?.rate, fx: data.fx })
        const hasRule = (k: string) =>
          Boolean(data.modelPrices?.[k] || data.modelSameAs?.[k] || data.modelCreditRates?.[k] !== undefined || data.modelCostModes?.[k])
        const initialKey = hasRule(exactKey)
          ? exactKey
          : hasRule(providerWildKey)
            ? providerWildKey
            : hasRule(modelWildKey)
              ? modelWildKey
              : exactKey
        applyKeyDraft(data, initialKey)
      })
      .catch(err => {
        if (!cancelled) setSettingsErr(err instanceof Error ? err.message : t('加载计价设置失败'))
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId, modelId])

  const scopeOptions: PickerOption<string>[] = [
    { value: exactKey, label: `仅当前模型（${exactKey}）` },
    { value: providerWildKey, label: `当前提供商全部模型（${providerWildKey}）` },
    { value: modelWildKey, label: `全部提供商该模型（${modelWildKey}）` },
  ]

  const handleSavePricing = async () => {
    if (!settings || busy) return
    setError('')
    setBusy(true)
    try {
      const payload: Record<string, unknown> = {
        action: 'setModelPrice',
        key: targetKey.trim(),
        costMode: costMode === 'auto' ? null : costMode,
      }
      if (!targetKey.includes('/')) throw new Error('计价规则 key 格式不正确')
      if (costMode !== 'price') {
        const txt = creditRateText.trim()
        if (txt) {
          const n = Number(txt)
          if (!Number.isFinite(n) || n < 0 || n > 1000) throw new Error('积分倍率必须在 0 ~ 1000 之间（0 表示限免）')
          payload.creditRate = n
        } else payload.creditRate = null
      }
      if (costMode !== 'credit') {
        if (priceMode === 'default') {
          payload.price = null
          payload.sameAs = null
        } else if (priceMode === 'same_as') {
          if (!sameAs.trim()) throw new Error('请输入参考的官方模型 ID')
          payload.price = null
          payload.sameAs = sameAs.trim()
        } else {
          const nn = (v: string) => {
            if (!v.trim()) return 0
            const n = Number(v)
            if (!Number.isFinite(n) || n < 0) throw new Error('单价必须是非负数字')
            return n
          }
          const builtTiers: NonNullable<ModelPrice['tiers']> = []
          for (const row of tiers) {
            const above = Number(row.above)
            if (!row.above.trim() || !Number.isInteger(above) || above <= 0) throw new Error('阶梯价的超出 Token 阈值需为正整数')
            builtTiers.push({
              above,
              input: nn(row.input),
              output: nn(row.output),
              ...(cacheRead.trim() ? { cacheRead: nn(cacheRead) } : {}),
              ...(cacheWrite.trim() ? { cacheWrite: nn(cacheWrite) } : {}),
              ...(cacheWrite1h.trim() ? { cacheWrite1h: nn(cacheWrite1h) } : {}),
            })
          }
          const price: ModelPrice = {
            input: nn(inputPrice),
            output: nn(outputPrice),
            cacheRead: nn(cacheRead),
            cacheWrite: nn(cacheWrite),
            cacheWrite1h: nn(cacheWrite1h),
            currency: priceCurrency,
            ...(builtTiers.length ? { tiers: builtTiers } : {}),
          }
          payload.price = price
          payload.sameAs = null
        }
      }
      const next = await saveModelPricing(payload)
      setSettings(next)
      applyKeyDraft(next, targetKey)
      syncPricingDisplay({ currency: next.currency, exchangeRate: next.fx?.rate, fx: next.fx })
      await mutations.reload()
      store.toast(t('已更新模型计价设置'), 'success')
    } catch (err) {
      setError(err instanceof Error ? err.message : t('保存失败'))
    } finally {
      setBusy(false)
    }
  }

  const handleRemoveModel = async () => {
    setBusy(true)
    try {
      await mutations.removeModelsBulk(providerId, [modelId])
      store.toast(t('已移除模型 {id}', { id: modelId }), 'success')
      setConfirmRemove(false)
      onRemoved()
      void mutations.reload()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('移除失败'), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const pText = p?.priced && eff
    ? isExplicitFreePrice(p)
      ? t('免费')
      : `${formatUnitPrice(eff.input, display.currency, display.exchangeRate, eff.currency || p.currency || 'usd')} / ${formatUnitPrice(eff.output, display.currency, display.exchangeRate, eff.currency || p.currency || 'usd')}`
    : t('未定价')

  const visText = model.visibility === 'hidden'
    ? t('官方不展示（默认关闭）')
    : (model.visibility === 'shown' || model.visibility === 'visible')
      ? t('官方客户端可见')
      : model.visibility === 'undeclared'
        ? t('上游未声明')
        : t('该家未提供可见性判据')

  const fmtTime = (ms: unknown) => {
    const n = Number(ms)
    if (!Number.isFinite(n) || n <= 0) return ''
    const d = new Date(n < 1e11 ? n * 1000 : n)
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  }

  const srcLabel = model.source === 'remote'
    ? t('上游远程目录')
    : model.source === 'builtin'
      ? t('内置静态清单')
      : model.source === 'manual'
        ? t('手动登记')
        : isCustom ? t('自定义提供商') : '—'

  const canRemove = model.source === 'manual' || isCustom
  const cp = customProviders.find(c => c.id === providerId)
  const candidates = reasoningCandidates(model)

  return (
    <>
      <SectionHeader
        title={t('单价与计价方式')}
        trailing={<TonalChip tone={p?.priced ? 'primary' : 'neutral'}>{costMode === 'credit' ? `积分 ${p?.creditRate ?? ''}` : pText}</TonalChip>}
      />
      <CommonCard>
        {settingsErr ? <div className='mm-error'>{settingsErr}</div> : null}
        <div className='mm-field'>
          <span className='mm-label'>{t('生效范围')}</span>
          <InlinePicker
            value={targetKey}
            options={scopeOptions}
            title={t('选择计价生效范围')}
            disabled={!settings || busy}
            onSelect={key => settings && applyKeyDraft(settings, key)}
          />
          <span className='mm-hint'>{t('精确到单模型的规则优先于通配规则；切换范围只加载该范围已保存的规则草稿。')}</span>
        </div>

        <div className='mm-field'>
          <span className='mm-label'>{t('成本模式')}</span>
          <ConnectedButtonGroup
            value={costMode}
            onChange={v => setCostMode(v as CostMode)}
            options={[
              { id: 'auto', label: '自动' },
              { id: 'price', label: '按价格' },
              { id: 'credit', label: '按积分' },
            ]}
          />
        </div>

        {costMode !== 'price' ? (
          <div className='mm-field'>
            <label className='mm-label'>{t('自定义积分倍率')}</label>
            <input
              type='text'
              inputMode='decimal'
              className='fc-input fc-mono'
              value={creditRateText}
              placeholder={t('留空沿用上游倍率；0 表示限免（0×）')}
              onChange={e => setCreditRateText(e.target.value)}
            />
          </div>
        ) : null}

        {costMode !== 'credit' ? (
          <>
            <div className='mm-field'>
              <span className='mm-label'>{t('计价方式')}</span>
              <ConnectedButtonGroup
                value={priceMode}
                onChange={v => setPriceMode(v as PriceMode)}
                options={[
                  { id: 'default', label: '恢复默认' },
                  { id: 'custom', label: '自定义单价' },
                  { id: 'same_as', label: '参考同款' },
                ]}
              />
            </div>
            {priceMode === 'same_as' ? (
              <div className='mm-field'>
                <label className='mm-label'>{t('参考的官方模型 ID')}</label>
                <input
                  type='text'
                  className='fc-input fc-mono'
                  value={sameAs}
                  placeholder='claude-sonnet-4-5 或 gpt-5'
                  onChange={e => setSameAs(e.target.value)}
                />
              </div>
            ) : null}
            {priceMode === 'custom' ? (
              <>
                <ConnectedButtonGroup
                  value={priceCurrency}
                  onChange={v => setPriceCurrency(v as 'usd' | 'cny')}
                  options={[
                    { id: 'usd', label: '美元 $ / M tokens' },
                    { id: 'cny', label: '人民币 ¥ / M tokens' },
                  ]}
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {[
                    { label: t('输入'), val: inputPrice, set: setInputPrice },
                    { label: t('输出'), val: outputPrice, set: setOutputPrice },
                    { label: t('缓存读'), val: cacheRead, set: setCacheRead },
                    { label: t('缓存写'), val: cacheWrite, set: setCacheWrite },
                    { label: t('缓存写 1h'), val: cacheWrite1h, set: setCacheWrite1h },
                  ].map(item => (
                    <div key={item.label} className='mm-field'>
                      <span className='mm-label'>{item.label}</span>
                      <input
                        type='text'
                        inputMode='decimal'
                        className='fc-input fc-mono'
                        value={item.val}
                        placeholder='0'
                        onChange={e => item.set(e.target.value)}
                      />
                    </div>
                  ))}
                </div>
                <button
                  type='button'
                  className='fc-btn is-sm is-tonal'
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => setTiers(prev => [...prev, {
                    above: '200000',
                    input: inputPrice || '0',
                    output: outputPrice || '0',
                  }])}
                >
                  {t('＋ 阶梯价')}
                </button>
                {tiers.map((tier, idx) => (
                  <div key={idx} className='mm-bind-card' style={{ gap: 6 }}>
                    <div className='mm-bind-top'>
                      <span style={{ fontSize: 12, fontWeight: 700 }}>{t('阶梯 {n}', { n: idx + 1 })}</span>
                      <button type='button' className='mm-active-chip' onClick={() => setTiers(prev => prev.filter((_, i) => i !== idx))}>
                        {t('删除')}
                      </button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr', gap: 6 }}>
                      <input
                        type='text'
                        inputMode='numeric'
                        className='fc-input fc-mono'
                        placeholder={t('超出 Token')}
                        value={tier.above}
                        onChange={e => setTiers(prev => prev.map((r, i) => (i === idx ? { ...r, above: e.target.value } : r)))}
                      />
                      <input
                        type='text'
                        inputMode='decimal'
                        className='fc-input fc-mono'
                        placeholder={t('输入')}
                        value={tier.input}
                        onChange={e => setTiers(prev => prev.map((r, i) => (i === idx ? { ...r, input: e.target.value } : r)))}
                      />
                      <input
                        type='text'
                        inputMode='decimal'
                        className='fc-input fc-mono'
                        placeholder={t('输出')}
                        value={tier.output}
                        onChange={e => setTiers(prev => prev.map((r, i) => (i === idx ? { ...r, output: e.target.value } : r)))}
                      />
                    </div>
                  </div>
                ))}
                <div className='mm-hint'>{t('全填 0 表示明确设为免费模型；留空缓存字段按 0 处理。')}</div>
              </>
            ) : null}
          </>
        ) : null}

        {error ? <div className='mm-error'>{error}</div> : null}
        <button type='button' className='fc-btn is-primary' style={{ width: '100%' }} disabled={!settings || busy} onClick={() => void handleSavePricing()}>
          {busy ? t('保存中…') : t('保存计价设置')}
        </button>
        <button
          type='button'
          className='fc-btn is-sm'
          style={{ width: '100%' }}
          onClick={() => store.openSheet({ kind: 'pricing', tab: 'general' })}
        >
          <GlyphIcon name='dollar' size={14} />
          <span>{t('货币、汇率与全局单价规则表…')}</span>
        </button>
      </CommonCard>

      <SectionHeader title={t('模型元信息')} />
      <CommonCard>
        <div className='mm-kv-list'>
          <div className='mm-kv'><span className='mm-kv-k'>{t('模型 ID')}</span><span className='mm-kv-v fc-mono'>{modelId}</span></div>
          {model.name && model.name !== modelId ? (
            <div className='mm-kv'><span className='mm-kv-k'>{t('名称')}</span><span className='mm-kv-v'>{model.name}</span></div>
          ) : null}
          <div className='mm-kv'><span className='mm-kv-k'>{t('提供商')}</span><span className='mm-kv-v'>{providerDisplayName(providerId, model.providerLabel)}</span></div>
          <div className='mm-kv'><span className='mm-kv-k'>{t('计价来源')}</span><span className='mm-kv-v'>{t(priceSourceTagLabel(p))}</span></div>
          <div className='mm-kv'><span className='mm-kv-k'>{t('官方可见性')}</span><span className='mm-kv-v'>{visText}</span></div>
          <div className='mm-kv'><span className='mm-kv-k'>{t('清单来源')}</span><span className='mm-kv-v'>{srcLabel}</span></div>
          <div className='mm-kv'>
            <span className='mm-kv-k'>{t('上游支持思考档位')}</span>
            <span className='mm-kv-v'>{candidates.length ? candidates.join(' / ') : '—'}</span>
          </div>
          {model.reasoningDefaultLevel ? (
            <div className='mm-kv'><span className='mm-kv-k'>{t('默认思考档')}</span><span className='mm-kv-v'>{String(model.reasoningDefaultLevel)}</span></div>
          ) : null}
          {model.reasoningFixedLevel ? (
            <div className='mm-kv'><span className='mm-kv-k'>{t('固定思考档')}</span><span className='mm-kv-v'>{String(model.reasoningFixedLevel)}</span></div>
          ) : null}
          {cp?.baseUrl ? (
            <div className='mm-kv'><span className='mm-kv-k'>Base URL</span><span className='mm-kv-v fc-mono' style={{ fontSize: 11.5 }}>{cp.baseUrl}</span></div>
          ) : null}
          {model.upstreamStatus === 'undeployed' ? (
            <div className='mm-kv'><span className='mm-kv-k'>{t('上游状态')}</span><span className='mm-kv-v' style={{ color: 'var(--fc-danger)' }}>{t('上游未部署')}</span></div>
          ) : null}
          {fmtTime(model.refreshedAt) ? (
            <div className='mm-kv'><span className='mm-kv-k'>{t('最近同步')}</span><span className='mm-kv-v'>{fmtTime(model.refreshedAt)}</span></div>
          ) : null}
        </div>
      </CommonCard>

      {canRemove ? (
        <>
          <SectionHeader title={t('移除登记')} />
          <CommonCard>
            <div className='mm-hint'>
              {isCustom
                ? t('从该自定义提供商清单移除这个模型，并连带删除指向它的所有别名映射；操作不可撤销。')
                : t('仅移除手动登记的模型规则；从清单移除后 /v1/models 不再展示它，请求也不再路由到它。')}
            </div>
            <button type='button' className='fc-btn is-danger' style={{ width: '100%' }} onClick={() => setConfirmRemove(true)}>
              <GlyphIcon name='trash' size={14} />
              <span>{t('移除此模型登记')}</span>
            </button>
          </CommonCard>
        </>
      ) : null}

      {confirmRemove ? (
        <ConfirmSheet
          title={t('移除模型「{id}」？', { id: modelId })}
          message={isCustom
            ? t('移除后该模型及其名下别名映射都会从「{provider}」删除，不再出现在 /v1/models 与路由中。', { provider: model.providerLabel || providerId })
            : t('确定从「{provider}」移除手动登记的模型「{id}」？', { provider: model.providerLabel || providerId, id: modelId })}
          confirmLabel={t('移除')}
          danger
          busy={busy}
          onConfirm={handleRemoveModel}
          onClose={() => setConfirmRemove(false)}
        />
      ) : null}
    </>
  )
}
