import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { t } from '../../core/i18n'
import {
  previewRouting,
  stateLabel,
  type RoutePreview,
  type RoutePreviewInput,
} from '../../core/api-routing-config'
import { providerDisplayName } from '../../core/format'
import { store } from '../../core/store'
import {
  CommonCard,
  CommonSwitch,
  EmptyBlock,
  SearchField,
  TonalChip,
} from '../../ui/components'
import { GlyphIcon, ProviderAvatar } from '../../ui/icons'
import { InlinePicker, AppModal, CheckBox } from '../models/shared'

export function OptionField({
  label,
  value,
  options,
  onChange,
  title,
  disabled = false,
  subtitle,
}: {
  label?: ReactNode
  value: string
  options: ReadonlyArray<{ value: string; label: string; subtitle?: string; disabled?: boolean }>
  onChange: (next: string) => void
  title: string
  disabled?: boolean
  subtitle?: ReactNode
}) {
  return (
    <div className='rt-field'>
      {label ? <div className='rt-field-label'>{label}</div> : null}
      <InlinePicker value={value} options={options} title={title} onSelect={onChange} disabled={disabled} searchable={options.length >= 8} />
      {subtitle ? <div className='rt-hint'>{subtitle}</div> : null}
    </div>
  )
}

export type ChoiceItem = {
  key: string
  label: string
  subtitle?: string
  groupLabel?: string
  badge?: string
  disabled?: boolean
}

/** 通用可搜索多选弹窗：支持分组标题、全选当前筛选、清空。 */
export function MultiSelectModal({
  open = true,
  title,
  items,
  selected,
  max,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  open?: boolean
  title: string
  items: ChoiceItem[]
  selected: string[]
  max?: number
  confirmLabel?: string
  onConfirm: (next: string[]) => void
  onClose: () => void
}) {
  const [picked, setPicked] = useState<string[]>(() => [...selected])
  const [query, setQuery] = useState('')

  useEffect(() => {
    setPicked([...selected])
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const q = query.trim().toLowerCase()
  const visible = useMemo(
    () => items.filter(item => !q || `${item.label} ${item.subtitle || ''} ${item.groupLabel || ''}`.toLowerCase().includes(q)),
    [items, q],
  )
  const groups: Array<{ label: string; rows: ChoiceItem[] }> = []
  const indexByLabel = new Map<string, number>()
  for (const item of visible) {
    const label = item.groupLabel || ''
    let idx = indexByLabel.get(label)
    if (idx === undefined) {
      idx = groups.length
      groups.push({ label, rows: [] })
      indexByLabel.set(label, idx)
    }
    groups[idx].rows.push(item)
  }

  const toggle = (key: string, on: boolean) => {
    setPicked(current => {
      if (on) {
        if (current.includes(key)) return current
        if (max !== undefined && current.length >= max) {
          store.toast(t('最多只能选择 {n} 项', { n: max }), 'info')
          return current
        }
        return [...current, key]
      }
      return current.filter(id => id !== key)
    })
  }

  return (
    <AppModal
      open={open}
      title={title}
      onClose={onClose}
      fixedHeader={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <SearchField value={query} onChange={setQuery} placeholder={t('搜索名称、模型或提供商…')} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, color: 'var(--fc-text-secondary)' }}>
            <span>{t('已选 {n} 项', { n: picked.length })}{max !== undefined ? ` / ${max}` : ''}</span>
            <div style={{ display: 'flex', gap: 12 }}>
              <button
                type='button'
                className='rt-link-btn'
                onClick={() => {
                  const keys = visible.filter(i => !i.disabled).map(i => i.key)
                  if (max !== undefined && keys.length > max) {
                    store.toast(t('超出数量上限，已选前 {n} 项', { n: max }), 'info')
                  }
                  setPicked(current => {
                    const merged = new Set([...current, ...keys])
                    const arr = [...merged]
                    return max !== undefined ? arr.slice(0, max) : arr
                  })
                }}
              >
                {t('全选当前')}
              </button>
              <button type='button' className='rt-link-btn' onClick={() => setPicked([])}>
                {t('清空')}
              </button>
            </div>
          </div>
        </div>
      }
      footer={
        <div style={{ display: 'flex', gap: 10, width: '100%' }}>
          <button type='button' className='fc-btn' style={{ flex: 1 }} onClick={onClose}>
            {t('取消')}
          </button>
          <button type='button' className='fc-btn is-primary' style={{ flex: 1.5 }} onClick={() => onConfirm(picked)}>
            {confirmLabel || t('确定（{n}）', { n: picked.length })}
          </button>
        </div>
      }
    >
      {groups.length === 0 ? (
        <EmptyBlock icon='search' title={t('没有匹配的选项')} />
      ) : (
        groups.map(group => (
          <div key={group.label || '__all__'} style={{ marginBottom: 10 }}>
            {group.label ? <div className='rt-group-caption'>{group.label}</div> : null}
            <div className='fc-list-group' style={{ marginTop: 4 }}>
              {group.rows.map(item => {
                const checked = picked.includes(item.key)
                return (
                  <div
                    key={item.key}
                    className='fc-list-item'
                    style={{ opacity: item.disabled && !checked ? 0.55 : 1 }}
                    onClick={() => {
                      if (!item.disabled) toggle(item.key, !checked)
                    }}
                  >
                    <CheckBox checked={checked} onChange={next => toggle(item.key, next)} label={item.label} disabled={item.disabled && !checked} />
                    <div className='fc-list-body' style={{ marginLeft: 10 }}>
                      <div className='fc-list-title'>{item.label}</div>
                      {item.subtitle ? <div className='fc-list-subtitle'>{item.subtitle}</div> : null}
                    </div>
                    {item.badge ? <TonalChip>{item.badge}</TonalChip> : null}
                  </div>
                )
              })}
            </div>
          </div>
        ))
      )}
    </AppModal>
  )
}

export function OrderButtons({
  index,
  total,
  disabled = false,
  onMove,
}: {
  index: number
  total: number
  disabled?: boolean
  onMove: (delta: number) => void
}) {
  return (
    <span style={{ display: 'inline-flex', gap: 4 }} onClick={e => e.stopPropagation()}>
      <button
        type='button'
        className='rt-order-btn'
        disabled={disabled || index <= 0}
        aria-label={t('上移')}
        onClick={() => onMove(-1)}
      >
        <GlyphIcon name='arrow-up' size={15} />
      </button>
      <button
        type='button'
        className='rt-order-btn'
        disabled={disabled || index >= total - 1}
        aria-label={t('下移')}
        onClick={() => onMove(1)}
      >
        <GlyphIcon name='arrow-down' size={15} />
      </button>
    </span>
  )
}

export async function copyText(text: string, okMessage?: string) {
  try {
    await navigator.clipboard.writeText(text)
    store.toast(okMessage || t('已复制'), 'success')
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      document.body.removeChild(area)
      store.toast(okMessage || t('已复制'), 'success')
    } catch {
      store.toast(t('复制失败，请长按手动复制'), 'danger')
    }
  }
}

export function DraftSaveBar({
  dirty,
  saving,
  saveLabel,
  onSave,
  onDiscard,
  onReload,
  sticky = false,
}: {
  dirty: boolean
  saving: boolean
  saveLabel?: string
  onSave: () => void
  onDiscard?: () => void
  onReload?: () => void
  sticky?: boolean
}) {
  return (
    <div className={`rt-draft-bar${sticky ? ' is-sticky' : ''}`}>
      <span style={{ fontSize: 12, color: dirty ? 'var(--fc-warning)' : 'var(--fc-text-secondary)' }}>
        {saving ? t('保存中…') : dirty ? t('有未保存的修改') : t('已保存')}
      </span>
      <div style={{ display: 'flex', gap: 8 }}>
        {onReload ? (
          <button type='button' className='fc-btn is-sm' disabled={saving} onClick={onReload}>
            {t('重读')}
          </button>
        ) : null}
        {onDiscard && dirty ? (
          <button type='button' className='fc-btn is-sm' disabled={saving} onClick={onDiscard}>
            {t('撤销')}
          </button>
        ) : null}
        <button type='button' className='fc-btn is-primary is-sm' disabled={!dirty || saving} onClick={onSave}>
          {saving ? t('保存中…') : saveLabel || t('保存')}
        </button>
      </div>
    </div>
  )
}

export function QueuePreviewCard({
  buildInput,
  disabled = false,
  invalidHint,
  defaultModel = '',
  showModelInput = false,
  refreshDeps,
}: {
  buildInput: (opts: { failFirst: boolean; needs: { tools?: boolean; images?: boolean; video?: boolean } }) => RoutePreviewInput | null
  disabled?: boolean
  invalidHint?: string
  defaultModel?: string
  showModelInput?: boolean
  refreshDeps?: unknown
}) {
  const [modelText, setModelText] = useState(defaultModel)
  const [failFirst, setFailFirst] = useState(false)
  const [needTools, setNeedTools] = useState(false)
  const [needImages, setNeedImages] = useState(false)
  const [needVideo, setNeedVideo] = useState(false)
  const [preview, setPreview] = useState<RoutePreview | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showBlocked, setShowBlocked] = useState(false)

  useEffect(() => {
    setModelText(defaultModel)
    setPreview(null)
    setError('')
  }, [defaultModel, refreshDeps])

  const run = async () => {
    if (disabled || loading) return
    setLoading(true)
    setError('')
    try {
      const input = buildInput({
        failFirst,
        needs: {
          ...(needTools ? { tools: true } : {}),
          ...(needImages ? { images: true } : {}),
          ...(needVideo ? { video: true } : {}),
        },
      })
      if (!input) {
        setError(invalidHint || t('当前配置无法预演'))
        return
      }
      const finalInput = showModelInput ? { ...input, model: modelText.trim() || input.model } : input
      const result = await previewRouting(finalInput)
      setPreview(result)
    } catch (err) {
      setPreview(null)
      setError(err instanceof Error ? err.message : t('预演失败'))
    } finally {
      setLoading(false)
    }
  }

  const ordered = preview?.queue?.ordered || []
  const blocked = preview?.queue?.blocked || []

  return (
    <CommonCard>
      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{t('候选队列预演（无副作用）')}</div>
      <div className='rt-hint' style={{ marginBottom: 10 }}>
        {t('按当前草稿模拟下一次请求的选号顺序，不会真实发送请求或改变账号状态。')}
      </div>
      {showModelInput ? (
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <input
            className='fc-input fc-mono'
            style={{ flex: 1, minWidth: 0, height: 38 }}
            value={modelText}
            onChange={e => setModelText(e.target.value)}
            placeholder={t('输入模型名测试，留空按全局')}
          />
        </div>
      ) : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        {[
          { label: t('工具调用'), on: needTools, set: setNeedTools },
          { label: t('图片输入'), on: needImages, set: setNeedImages },
          { label: t('视频输入'), on: needVideo, set: setNeedVideo },
        ].map(item => (
          <button
            key={item.label}
            type='button'
            className={`fc-btn is-sm ${item.on ? 'is-primary' : 'is-tonal'}`}
            onClick={() => item.set(!item.on)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, fontSize: 13 }}>
        <span>{t('模拟首选成员失败后切换')}</span>
        <CommonSwitch checked={failFirst} onChange={setFailFirst} />
      </div>
      <button
        type='button'
        className='fc-btn is-primary is-sm'
        style={{ width: '100%' }}
        disabled={disabled || loading}
        onClick={() => void run()}
      >
        {loading ? t('预演中…') : disabled ? invalidHint || t('修正配置后可预演') : t('开始预演候选队列')}
      </button>
      {error ? <div style={{ color: 'var(--fc-danger)', fontSize: 12.5, marginTop: 10, wordBreak: 'break-word' }}>{error}</div> : null}
      {preview ? (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)', marginBottom: 8 }}>
            {t('策略：{strategy} · 粘性：{sticky} · 可用 {a} / 跳过 {b}', {
              strategy: preview.queue?.strategy || '—',
              sticky: preview.queue?.sticky || '—',
              a: ordered.length,
              b: blocked.length,
            })}
          </div>
          {ordered.length === 0 ? (
            <div className='fc-inner-block' style={{ fontSize: 12.5, color: 'var(--fc-warning)' }}>
              {t('没有可用候选：保存后此入口的请求将明确失败。')}
            </div>
          ) : (
            ordered.slice(0, 30).map((entry, idx) => {
              const picked = entry.id === preview.queue?.pickedId || (entry.candidateId && entry.candidateId === preview.queue?.pickedId) || (!preview.queue?.pickedId && idx === 0)
              return (
                <div key={entry.candidateId || entry.id + idx} className='rt-queue-row'>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                    <ProviderAvatar provider={entry.provider} label={entry.providerLabel} size={26} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className='rt-ellipsis' style={{ fontSize: 12.5, fontWeight: 600 }}>{entry.name || entry.id}</div>
                      <div className='rt-ellipsis' style={{ fontSize: 11, color: 'var(--fc-text-secondary)' }}>
                        {providerDisplayName(entry.provider, entry.providerLabel)}
                        {entry.model ? ` · ${entry.model}` : ''}
                        {entry.reason ? ` · ${entry.reason}` : ''}
                      </div>
                    </div>
                  </div>
                  <TonalChip tone={picked ? 'primary' : 'neutral'}>{picked ? t('首选') : `#${idx + 1}`}</TonalChip>
                </div>
              )
            })
          )}
          {ordered.length > 30 ? <div className='rt-hint' style={{ marginTop: 4 }}>{t('仅展示前 30 个可用候选，共 {n} 个', { n: ordered.length })}</div> : null}
          {blocked.length > 0 ? (
            <div style={{ marginTop: 8 }}>
              <button type='button' className='rt-link-btn' onClick={() => setShowBlocked(!showBlocked)}>
                {showBlocked ? t('收起已跳过候选（{n}）', { n: blocked.length }) : t('查看已跳过候选（{n}）', { n: blocked.length })}
              </button>
              {showBlocked
                ? blocked.slice(0, 40).map((entry, idx) => (
                    <div key={entry.candidateId || entry.id + idx} className='rt-queue-row' style={{ opacity: 0.85 }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 12.5 }}>{entry.name || entry.id}</div>
                        <div className='rt-ellipsis' style={{ fontSize: 11, color: 'var(--fc-text-secondary)' }}>
                          {providerDisplayName(entry.provider, entry.providerLabel)}
                          {entry.model ? ` · ${entry.model}` : ''}
                        </div>
                      </div>
                      <span style={{ fontSize: 11.5, color: 'var(--fc-warning)', textAlign: 'right', maxWidth: '55%' }}>
                        {entry.reason || stateLabel(entry.state)}
                      </span>
                    </div>
                  ))
                : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </CommonCard>
  )
}
