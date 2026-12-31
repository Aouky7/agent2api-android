import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from '../../core/i18n'
import { BottomSheet } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import { PickerSheet, PickerTrigger, type PickerOption } from '../../ui/pickers'

export function AppModal({
  open = true,
  title,
  onClose,
  actions,
  fixedHeader,
  footer,
  children,
  blockClose = false,
}: {
  open?: boolean
  title: ReactNode
  onClose: () => void
  actions?: ReactNode
  fixedHeader?: ReactNode
  footer?: ReactNode
  children: ReactNode
  blockClose?: boolean
}) {
  return (
    <BottomSheet
      open={open}
      title={title}
      onClose={() => {
        if (!blockClose) onClose()
      }}
      actions={actions}
      fixedHeader={fixedHeader}
      footer={footer}
    >
      {children}
    </BottomSheet>
  )
}

export function CheckBox({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type='button'
      role='checkbox'
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className='mm-check'
      onClick={e => {
        e.stopPropagation()
        if (!disabled) onChange(!checked)
      }}
    >
      <span className={`mm-check-box ${checked ? 'is-on' : ''}`}>
        <GlyphIcon name='check' size={14} />
      </span>
    </button>
  )
}

export function InlinePicker<T extends string = string>({
  value,
  options,
  title,
  onSelect,
  placeholder,
  disabled = false,
  searchable = false,
  searchPlaceholder,
}: {
  value: T
  options: ReadonlyArray<PickerOption<T>>
  title: string
  onSelect: (next: T) => void
  placeholder?: string
  disabled?: boolean
  searchable?: boolean
  searchPlaceholder?: string
}) {
  const [open, setOpen] = useState(false)
  const current = options.find(o => o.value === value)
  return (
    <>
      <PickerTrigger
        valueLabel={current ? current.label : (value ? String(value) : '')}
        placeholder={placeholder}
        disabled={disabled}
        onClick={() => setOpen(true)}
        ariaLabel={title}
      />
      <PickerSheet
        open={open}
        title={title}
        options={options}
        value={value}
        searchable={searchable}
        searchPlaceholder={searchPlaceholder}
        onSelect={next => {
          setOpen(false)
          onSelect(next)
        }}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

export function ConfirmSheet({
  title,
  message,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  title: string
  message: ReactNode
  confirmLabel?: string
  danger?: boolean
  busy?: boolean
  onConfirm: () => void | Promise<void>
  onClose: () => void
}) {
  return (
    <AppModal
      title={title}
      onClose={onClose}
      blockClose={busy}
      footer={
        <>
          <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={busy} onClick={onClose}>
            {t('取消')}
          </button>
          <button
            type='button'
            className={`fc-btn ${danger ? 'is-danger' : 'is-primary'}`}
            style={{ flex: 1.4 }}
            disabled={busy}
            onClick={() => void onConfirm()}
          >
            {busy ? t('处理中…') : (confirmLabel || t('确认'))}
          </button>
        </>
      }
    >
      <div style={{ fontSize: 13.5, lineHeight: 1.6, color: 'var(--fc-text)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
        {message}
      </div>
    </AppModal>
  )
}

const CUSTOM_SENTINEL = '__custom__'

export function ReasoningLevelEditor({
  value,
  candidates,
  onChange,
  allowCustom = true,
  compact = false,
}: {
  value: string
  candidates: string[]
  onChange: (level: string) => void
  allowCustom?: boolean
  compact?: boolean
}) {
  const [customOpen, setCustomOpen] = useState(Boolean(value && !candidates.includes(value)))
  const [customText, setCustomText] = useState(value)
  const lastValueRef = useRef(value)
  useEffect(() => {
    if (lastValueRef.current === value) return
    lastValueRef.current = value
    setCustomText(value)
    setCustomOpen(Boolean(value && !candidates.includes(value)))
  }, [value, candidates])
  const selectValue = customOpen || (value && !candidates.includes(value)) ? CUSTOM_SENTINEL : value
  const options: PickerOption[] = [
    { value: '', label: t('不覆盖（跟随客户端）') },
    ...candidates.map(l => ({ value: l, label: l })),
    ...(allowCustom ? [{ value: CUSTOM_SENTINEL, label: t('自定义等级…') }] : []),
  ]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: compact ? undefined : 1, minWidth: 0 }}>
      <InlinePicker
        value={selectValue || ''}
        options={options}
        title={t('思考等级')}
        placeholder={t('不覆盖（跟随客户端）')}
        onSelect={next => {
          if (next === CUSTOM_SENTINEL) {
            setCustomOpen(true)
            setCustomText(value || '')
          } else {
            setCustomOpen(false)
            onChange(next)
          }
        }}
      />
      {customOpen && allowCustom ? (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input
            type='text'
            className='fc-input'
            style={{ flex: 1, minWidth: 0 }}
            maxLength={32}
            value={customText}
            placeholder={t('例如 high、max 或上游自定义档位')}
            onChange={e => setCustomText(e.target.value)}
          />
          <button
            type='button'
            className='fc-btn is-tonal is-sm'
            disabled={customText.trim().length > 32}
            onClick={() => onChange(customText.trim())}
          >
            {t('保存')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
