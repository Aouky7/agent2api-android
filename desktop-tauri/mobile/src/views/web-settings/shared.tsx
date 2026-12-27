import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useStore } from '../../core/store'
import { BottomSheet } from '../../ui/components'

export function useSheetData<T>(load: (signal: AbortSignal) => Promise<T>) {
  const { server } = useStore()
  const serverBase = server?.base || ''
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const reload = useCallback(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    load(controller.signal)
      .then(res => setData(res))
      .catch(err => {
        if ((err as Error)?.name !== 'AbortError') {
          setError(err instanceof Error ? err.message : String(err))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [load, serverBase])

  useEffect(() => reload(), [reload])

  return { data, setData, loading, error, reload }
}

export function SheetLoadState({
  loading,
  error,
  onRetry,
}: {
  loading: boolean
  error: string
  onRetry: () => void
}) {
  if (loading) {
    return (
      <div style={{ padding: '32px 0', textAlign: 'center', fontSize: 13, color: 'var(--fc-text-secondary)' }}>
        正在读取网关设置…
      </div>
    )
  }
  if (error) {
    return (
      <div className='fc-card' style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 13, color: 'var(--fc-danger)', lineHeight: 1.5 }}>{error}</div>
        <button type='button' className='fc-btn is-tonal is-pill' onClick={onRetry}>
          重试
        </button>
      </div>
    )
  }
  return null
}

export function NumberInputField({
  label,
  unit,
  value,
  min,
  max,
  hint,
  onChange,
}: {
  label: string
  unit?: string
  value: string
  min?: number
  max?: number
  hint?: string
  onChange: (next: string) => void
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '4px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span style={{ fontSize: 13.5, fontWeight: 600 }}>{label}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: 136 }}>
          <input
            type='number'
            inputMode='numeric'
            className='fc-input'
            style={{ width: '100%', textAlign: 'right' }}
            value={value}
            min={min}
            max={max}
            onChange={e => onChange(e.target.value)}
          />
          {unit ? <span style={{ fontSize: 12, color: 'var(--fc-text-tertiary)', flexShrink: 0 }}>{unit}</span> : null}
        </div>
      </div>
      {min !== undefined && max !== undefined ? (
        <div style={{ fontSize: 11, color: 'var(--fc-text-tertiary)' }}>可填 {min}–{max}</div>
      ) : null}
      {hint ? (
        <div style={{ fontSize: 12, lineHeight: 1.55, color: 'var(--fc-text-secondary)' }}>{hint}</div>
      ) : null}
    </div>
  )
}

export function parseIntInRange(raw: string, min: number, max: number, label: string): number {
  const trimmed = raw.trim()
  const n = Number(trimmed)
  if (!trimmed || !Number.isInteger(n) || n < min || n > max) {
    throw new Error(`「${label}」需填写 ${min}–${max} 之间的整数`)
  }
  return n
}

export function SheetFooterButton({
  busy,
  disabled = false,
  label = '保存设置',
  busyLabel = '保存中…',
  onClick,
}: {
  busy: boolean
  disabled?: boolean
  label?: string
  busyLabel?: string
  onClick: () => void
}) {
  return (
    <button
      type='button'
      className='fc-btn is-primary'
      style={{ width: '100%' }}
      disabled={busy || disabled}
      onClick={onClick}
    >
      {busy ? busyLabel : label}
    </button>
  )
}

export function SheetShell({
  title,
  onClose,
  footer,
  embedded = false,
  children,
}: {
  title: string
  onClose: () => void
  footer?: ReactNode
  embedded?: boolean
  children: ReactNode
}) {
  if (embedded) {
    return (
      <>
        {children}
        {footer ? <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{footer}</div> : null}
      </>
    )
  }
  return (
    <BottomSheet open title={title} onClose={onClose} footer={footer}>
      {children}
    </BottomSheet>
  )
}
