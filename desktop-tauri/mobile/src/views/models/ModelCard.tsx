import { useState } from 'react'
import type { ManageModel, SavedFingerprintRecord } from '../../core/api'
import { providerDisplayName } from '../../core/format'
import { formatUnitPrice, isExplicitFreePrice, pricingSourceLabel, usePricingDisplay } from '../../core/pricing'
import { t } from '../../core/i18n'
import { CommonSwitch } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import {
  bindingsOf,
  capsOf,
  creditRateOf,
  formatTokens,
  isCustomProviderId,
  isNonChatModel,
  modelRowId,
  overridesOf,
  protocolShortLabel,
  rowEnabled,
  visibilityOf,
  type Binding,
} from './model-domain'
import { fingerprintVerdictMeta } from './fingerprint-runner'
import { useLastConnTest } from './model-test-utils'
import type { DetailTab } from './ModelDetailSheet'
import { CheckBox, ConfirmSheet } from './shared'

function capDotState(v: unknown): string {
  if (v === true) return 'is-on'
  if (v === false) return 'is-off'
  return ''
}

export function ModelCard({
  model,
  mappings,
  selected,
  fingerprint,
  showProvider = false,
  pending = false,
  onTogglePick,
  onOpenDetail,
  onMasterToggle,
  onBindingToggle,
  onRemoveBinding,
  onOpenTest,
  onOpenFingerprint,
}: {
  model: ManageModel
  mappings: Parameters<typeof bindingsOf>[1]
  selected: boolean
  fingerprint?: SavedFingerprintRecord
  showProvider?: boolean
  pending?: boolean
  onTogglePick: (next: boolean) => void
  onOpenDetail: (tab: DetailTab) => void
  onMasterToggle: (next: boolean) => void
  onBindingToggle: (b: Binding, next: boolean) => void
  onRemoveBinding: (b: Binding) => Promise<void>
  onOpenTest: () => void
  onOpenFingerprint: () => void
}) {
  const display = usePricingDisplay()
  const id = modelRowId(model)
  const providerId = model.provider || ''
  const isCustom = isCustomProviderId(providerId)
  const bindings = bindingsOf(model, mappings)
  const masterOn = rowEnabled(model, mappings)
  const p = model.pricing
  const eff = p?.effective || p?.base
  const srcCurrency = eff?.currency || p?.currency || 'usd'
  const credit = creditRateOf(model)
  const isCreditMode = (p as { costMode?: string } | null | undefined)?.costMode === 'credit'

  const priceText = p?.priced && eff
    ? isExplicitFreePrice(p)
      ? t('免费')
      : `${formatUnitPrice(eff.input, display.currency, display.exchangeRate, srcCurrency)} / ${formatUnitPrice(eff.output, display.currency, display.exchangeRate, srcCurrency)}`
    : null

  const caps = capsOf(model)
  const overrideKeys = overridesOf(model)
  const nonChat = isNonChatModel(model)
  const lastTest = useLastConnTest(providerId, id)
  const [confirmBinding, setConfirmBinding] = useState<Binding | null>(null)
  const [removing, setRemoving] = useState(false)

  const shownBindings = bindings.slice(0, 3)
  const extraBindings = Math.max(0, bindings.length - shownBindings.length)

  const vis = visibilityOf(model)
  const sourceLabel = model.source === 'manual'
    ? t('手动')
    : model.source === 'builtin'
      ? t('内置')
      : model.source === 'remote'
        ? t('远程')
        : isCustom ? t('自定义') : ''

  const fpMeta = fingerprint ? fingerprintVerdictMeta(fingerprint.verdict) : null
  const fpTagClass = fpMeta
    ? fpMeta.tone === 'success'
      ? 'is-green'
      : fpMeta.tone === 'danger'
        ? 'is-red'
        : fpMeta.tone === 'warning'
          ? 'is-amber'
          : 'is-blue'
    : ''

  return (
    <div className={`mm-card ${masterOn ? '' : 'is-off'} ${selected ? 'is-picked' : ''}`}>
      <div className='mm-card-top'>
        <CheckBox checked={selected} onChange={onTogglePick} label={t('选择模型 {id}', { id })} />
        <button type='button' className='mm-model-id-btn' onClick={() => onOpenDetail('mapping')}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            <span className='mm-model-id fc-mono' title={id}>{id}</span>
            {model.upstreamStatus === 'undeployed' ? <span className='mm-mini-tag is-red'>{t('上游未部署')}</span> : null}
            {vis === 'hidden' ? <span className='mm-mini-tag is-amber'>{t('不展示')}</span> : null}
          </div>
          <div className='mm-subline'>
            {showProvider ? <span>{providerDisplayName(providerId, model.providerLabel)}</span> : null}
            <span className='mm-mini-tag is-blue'>{protocolShortLabel(model)}</span>
            {sourceLabel ? <span className='mm-mini-tag'>{sourceLabel}</span> : null}
            {model.name && model.name !== id ? <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 150, whiteSpace: 'nowrap' }}>{model.name}</span> : null}
          </div>
        </button>
        <div style={{ flex: 'none', paddingTop: 2 }}>
          <CommonSwitch checked={masterOn} disabled={pending} onChange={onMasterToggle} />
        </div>
      </div>

      <div className='mm-metrics'>
        <button type='button' className='mm-metric' onClick={() => onOpenDetail('pricing')} title={t('点击查看 / 修改模型计价')}>
          <span className='mm-metric-k'>{isCreditMode ? t('积分 / 成本') : t('成本')}</span>
          <span className='mm-metric-v fc-mono'>
            {isCreditMode ? (credit.text || '—') : (priceText || (credit.text ? `倍率 ${credit.text}` : t('未定价')))}
          </span>
          <span className='mm-hint' style={{ fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {credit.text && !isCreditMode && priceText ? `倍率 ${credit.text}` : (p?.priced ? t(pricingSourceLabel(p.source)) : t('点击设置单价'))}
          </span>
        </button>

        <button type='button' className='mm-metric' onClick={() => onOpenDetail('caps')} title={t('点击查看 / 修改规格与能力')}>
          <span className='mm-metric-k'>{t('规格与能力')}{overrideKeys.length ? ' •' : ''}</span>
          <span className='mm-metric-v fc-mono'>
            {formatTokens(caps.maxInputTokens)} / {formatTokens(caps.maxOutputTokens)}
          </span>
          <span className='mm-cap-dots'>
            {nonChat ? (
              <span className='mm-cap-dot is-on'>{protocolShortLabel(model)}</span>
            ) : (
              <>
                <span className={`mm-cap-dot ${capDotState(caps.supportsToolCall)}`} title={t('工具调用')}>{t('工具')}</span>
                <span className={`mm-cap-dot ${capDotState(caps.supportsImages)}`} title={t('图片识别')}>{t('图')}</span>
                <span className={`mm-cap-dot ${capDotState(caps.supportsVideo)}`} title={t('视频识别')}>{t('视频')}</span>
                <span className={`mm-cap-dot ${capDotState(caps.supportsReasoning)}`} title={t('思考')}>{t('思考')}</span>
              </>
            )}
          </span>
        </button>

        <button
          type='button'
          className='mm-metric'
          disabled={nonChat}
          onClick={onOpenFingerprint}
          title={nonChat ? t('非对话模型暂不支持指纹检测') : t('点击发起或查看行为指纹检测')}
        >
          <span className='mm-metric-k'>{t('行为指纹')}</span>
          {fingerprint && fpMeta ? (
            <>
              <span className='mm-metric-v' style={{ color: 'var(--fc-text)' }}>
                <span className={`mm-mini-tag ${fpTagClass}`} style={{ fontSize: 10.5 }}>{t(fpMeta.label)}</span>
              </span>
              <span className='mm-hint' style={{ fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {typeof fingerprint.probability === 'number' ? `${Math.round(fingerprint.probability * 100)}% · ` : ''}{fingerprint.top_model || ''}
              </span>
            </>
          ) : (
            <>
              <span className='mm-metric-v' style={{ color: nonChat ? 'var(--fc-text-tertiary)' : 'var(--fc-text-secondary)' }}>
                {nonChat ? '—' : t('未探测')}
              </span>
              <span className='mm-hint' style={{ fontSize: 10 }}>{nonChat ? t('非对话模型') : t('点击探测')}</span>
            </>
          )}
        </button>
      </div>

      <div className='mm-bindings'>
        {shownBindings.map(b => (
          <div key={`${b.alias}\u0001${b.isDefault ? 'd' : 'm'}`} className={`mm-binding-chip ${b.enabled ? '' : 'is-off'}`}>
            <button
              type='button'
              role='switch'
              aria-checked={b.enabled}
              aria-label={`${b.enabled ? t('禁用') : t('启用')}映射 ${b.alias}`}
              className={`mm-mini-switch ${b.enabled ? 'is-on' : ''}`}
              onClick={() => onBindingToggle(b, !b.enabled)}
            />
            <button type='button' className='mm-binding-label fc-mono' title={t('编辑映射 {alias}', { alias: b.alias })} onClick={() => onOpenDetail('mapping')}>
              {b.alias}
            </button>
            {b.isDefault ? <span style={{ fontSize: 10, color: 'var(--fc-text-tertiary)' }}>{t('默认')}</span> : null}
            {b.reasoning ? <span className='mm-mini-tag is-blue' style={{ fontSize: 10, padding: '0 4px' }}>{b.reasoning}</span> : null}
            {!b.isDefault ? (
              <button
                type='button'
                className='mm-chip-x'
                aria-label={t('删除映射 {alias}', { alias: b.alias })}
                onClick={() => setConfirmBinding(b)}
              >
                <GlyphIcon name='close' size={12} />
              </button>
            ) : null}
          </div>
        ))}
        {extraBindings > 0 ? (
          <button type='button' className='fc-btn is-sm is-pill' onClick={() => onOpenDetail('mapping')}>
            {t('还有 {n} 条', { n: extraBindings })}
          </button>
        ) : null}
        <button type='button' className='fc-btn is-sm is-pill' style={{ borderStyle: 'dashed' }} onClick={() => onOpenDetail('mapping')}>
          <GlyphIcon name='plus' size={12} />
          <span>{t('映射')}</span>
        </button>
      </div>

      <div className='mm-card-foot'>
        <div className='mm-foot-tags'>
          {lastTest ? (
            <button
              type='button'
              onClick={onOpenTest}
              style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer' }}
            >
              <span className={`mm-mini-tag ${lastTest.state === 'ok' ? 'is-green' : lastTest.state === 'fail' ? 'is-red' : 'is-blue'}`}>
                {lastTest.state === 'testing'
                  ? t('测试中…')
                  : lastTest.state === 'ok'
                    ? `✓ ${lastTest.durationMs ? `${(lastTest.durationMs / 1000).toFixed(2)}s` : t('可用')}`
                    : `${t('失败')}${lastTest.status ? ` ${lastTest.status}` : ''}`}
              </span>
            </button>
          ) : (
            <span>{model.aliases?.length ? t('别名 {n} 个', { n: model.aliases.length }) : t('原始模型名对外')}</span>
          )}
        </div>
        <div className='mm-foot-actions'>
          <button type='button' className='fc-btn is-tonal is-sm is-pill' onClick={onOpenTest}>
            <GlyphIcon name='bolt' size={13} />
            <span>{t('测试')}</span>
          </button>
          <button type='button' className='fc-btn is-sm is-pill' onClick={() => onOpenDetail('mapping')}>
            <GlyphIcon name='sliders' size={13} />
            <span>{t('详情')}</span>
          </button>
        </div>
      </div>

      {confirmBinding ? (
        <ConfirmSheet
          title={t('删除映射 {alias}？', { alias: confirmBinding.alias })}
          message={`${confirmBinding.alias} → ${confirmBinding.target}`}
          confirmLabel={t('删除')}
          danger
          busy={removing}
          onConfirm={async () => {
            setRemoving(true)
            try {
              await onRemoveBinding(confirmBinding)
              setConfirmBinding(null)
            } finally {
              setRemoving(false)
            }
          }}
          onClose={() => setConfirmBinding(null)}
        />
      ) : null}
    </div>
  )
}
