import { useCallback, useEffect, useState } from 'react'
import { fetchDebugTraffic, type DebugTrafficEntry } from '../core/api-extras'
import { copyText } from '../core/format'
import { store } from '../core/store'
import { CommonCard, TonalChip } from '../ui/components'

type BlockProps = { title: string; value: unknown }

function asText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function TrafficBlock({ title, value }: BlockProps) {
  const text = asText(value)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fc-text-secondary)' }}>{title}</span>
        {text ? (
          <button
            type='button'
            className='rt-link-btn'
            style={{ fontSize: 11.5 }}
            onClick={async () => {
              await copyText(text)
              store.toast(`已复制${title}`, 'success')
            }}
          >
            复制
          </button>
        ) : null}
      </div>
      <pre
        className='fc-mono'
        style={{
          margin: 0,
          padding: '8px 10px',
          borderRadius: 8,
          background: 'var(--fc-block)',
          fontSize: 11,
          lineHeight: 1.5,
          maxHeight: 240,
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          color: text ? 'var(--fc-text)' : 'var(--fc-text-tertiary)',
        }}
      >
        {text ? (text.length > 80_000 ? `${text.slice(0, 80_000)}\n…（界面预览已截断，可点复制获取全文）` : text) : '（未保存这一段报文）'}
      </pre>
    </div>
  )
}

type SegmentShape = {
  url?: string
  status?: number | null
  requestHeaders?: unknown
  requestBody?: unknown
  responseHeaders?: unknown
  responseBody?: unknown
  category?: string
  reason?: string
  account?: string
}

export function RequestTrafficCard({ requestId }: { requestId: string }) {
  const [data, setData] = useState<DebugTrafficEntry | null>(null)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [viewKey, setViewKey] = useState<string>('final')

  const load = useCallback(async () => {
    if (!requestId) return
    setLoading(true)
    setMessage('')
    try {
      const res = await fetchDebugTraffic(requestId)
      setData(res)
      setViewKey(prev => prev)
    } catch (err) {
      setData(null)
      setMessage(err instanceof Error ? err.message : '未找到原始报文')
    } finally {
      setLoading(false)
    }
  }, [requestId])

  useEffect(() => { void load() }, [load])

  const attempts = data?.errorAttempts || []
  const selected: SegmentShape | undefined =
    viewKey === 'final' || !data
      ? data || undefined
      : (attempts[Number(viewKey)] as unknown as SegmentShape | undefined) || data

  return (
    <CommonCard>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 13.5, fontWeight: 700 }}>原始报文（上游请求与响应）</span>
        <button type='button' className='fc-btn is-sm is-tonal' disabled={loading} onClick={() => void load()}>
          {loading ? '读取中…' : '刷新'}
        </button>
      </div>

      {message && !data ? (
        <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)', marginTop: 8, lineHeight: 1.6 }}>
          {message}
          <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', marginTop: 4 }}>
            提示：调试报文需要在「设置 → 数据 → 运行日志」里把调试模式设为「仅错误」或「全部」后，新产生的请求才会留存原始报文（旧记录无法补存）。
          </div>
        </div>
      ) : null}

      {data ? (
        <>
          <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', marginTop: 6 }}>
            凭据类请求头已自动脱敏（[redacted]）{data.truncated ? ' · 原报文过长已截断' : ''}
          </div>
          {attempts.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {data.captureMode === 'errors_only' ? null : (
                <button
                  type='button'
                  className={`fc-filter-pill ${viewKey === 'final' ? 'is-active' : ''}`}
                  onClick={() => setViewKey('final')}
                >
                  最终响应
                </button>
              )}
              {attempts.map((a, i) => {
                const item = a as unknown as SegmentShape & { attempt?: number; status?: number | null }
                const label = `错误尝试 ${item.attempt || i + 1}${item.status !== null && item.status !== undefined ? ` (${item.status})` : ''}`
                return (
                  <button
                    key={`${item.attempt || i}`}
                    type='button'
                    className={`fc-filter-pill ${viewKey === String(i) ? 'is-active' : ''}`}
                    onClick={() => setViewKey(String(i))}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          ) : null}

          {viewKey !== 'final' && attempts[Number(viewKey)] ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              <TonalChip tone='warning'>失败尝试</TonalChip>
              {selected?.category ? <TonalChip tone='primary'>{selected.category}</TonalChip> : null}
              {selected?.reason ? (
                <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)', wordBreak: 'break-word' }}>{selected.reason}</span>
              ) : null}
            </div>
          ) : null}

          {selected ? (
            <>
              <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)', marginTop: 8, wordBreak: 'break-all', lineHeight: 1.5 }}>
                {selected.url ? <div className='fc-mono'>URL：{selected.url}</div> : null}
                <div>上游状态码：<span className='fc-mono'>{selected.status ?? '-'}</span></div>
              </div>
              <TrafficBlock title='上游请求头 (Request Headers)' value={selected.requestHeaders} />
              <TrafficBlock title='上游请求体 (Request Body)' value={selected.requestBody} />
              <TrafficBlock title='上游响应头 (Response Headers)' value={selected.responseHeaders} />
              <TrafficBlock title='上游响应体 (Response Body)' value={selected.responseBody} />
            </>
          ) : null}
        </>
      ) : null}
    </CommonCard>
  )
}
