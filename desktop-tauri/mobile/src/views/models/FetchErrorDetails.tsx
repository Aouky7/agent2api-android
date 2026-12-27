import { useMemo, useRef, useState } from 'react'
import { copyText } from '../../core/format'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import { TonalChip } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import { AppModal } from './shared'

const RESPONSE_MARKER = '\n\n[AGENT2API_MODEL_UPSTREAM_RESPONSE_V1]:'

type UpstreamEvidence = {
  status: number
  contentType?: string
  body: string
  bodyBytes?: number
  truncated?: boolean
  complete?: boolean
}

export type ModelFetchErrorDetails = {
  title: string
  message: string
  status?: string
  upstream?: UpstreamEvidence
  body: string
  bodyKind: 'upstream' | 'request' | 'summary'
}

/** 与上游 models-fetch-error.tsx 同一解析口径：剥离脱敏证据标记，提取状态码与可读正文。 */
export function parseModelFetchError(message: string): ModelFetchErrorDetails {
  const text = String(message || '')
  const markerAt = text.lastIndexOf(RESPONSE_MARKER)
  let summary = text
  let upstream: UpstreamEvidence | undefined
  if (markerAt >= 0) {
    try {
      const parsed: unknown = JSON.parse(text.slice(markerAt + RESPONSE_MARKER.length))
      if (parsed && typeof parsed === 'object' && typeof (parsed as UpstreamEvidence).body === 'string') {
        const record = parsed as UpstreamEvidence
        upstream = {
          status: Number(record.status) || 0,
          contentType: typeof record.contentType === 'string' ? record.contentType : '',
          body: record.body,
          bodyBytes: Number(record.bodyBytes) || 0,
          truncated: record.truncated === true,
          complete: record.complete !== false,
        }
        summary = text.slice(0, markerAt).trimEnd()
      }
    } catch { /* 非结构化时按纯文本展示 */ }
  }
  const upstreamSummary = /^上游返回\s+([1-5]\d{2})[:：]\s?/.exec(summary)
  const httpStatus = /HTTP\s+([1-5]\d{2})/i.exec(summary)?.[1]
  const status = upstream?.status ? String(upstream.status) : upstreamSummary?.[1] || httpStatus
  const bodyKind = upstream ? 'upstream' : /(?:请求失败|连接超时|timeout|timed out|network error|failed to fetch)/i.test(summary)
    ? 'request'
    : 'summary'
  const oldUpstream = upstreamSummary ? summary.slice(upstreamSummary[0].length).trim() : ''
  return {
    title: status ? `HTTP ${status}：模型获取失败` : '模型获取失败',
    message: summary,
    ...(status ? { status } : {}),
    ...(upstream ? { upstream } : {}),
    body: upstream?.body ?? (oldUpstream || summary),
    bodyKind,
  }
}

function prettyBody(body: string): string {
  const trimmed = body.trim()
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return body
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2)
  } catch {
    return body
  }
}

export function FetchErrorCard({ message, compact = false }: { message: string; compact?: boolean }) {
  const details = useMemo(() => parseModelFetchError(message), [message])
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)
  const bytes = useMemo(() => new TextEncoder().encode(details.body).length, [details.body])
  const label = details.bodyKind === 'upstream' ? t('上游原始响应')
    : details.bodyKind === 'request' ? t('请求错误（未收到上游响应）') : t('错误详情')
  const noResponse = details.bodyKind === 'upstream' && !details.body && details.upstream?.complete !== false
  const bodyText = details.body ? prettyBody(details.body) : (noResponse ? t('（上游返回空正文）') : t('（尚无可复制的上游响应正文）'))

  const handleCopy = async () => {
    if (!details.body) return
    const ok = await copyText(details.body)
    if (ok) {
      setCopied(true)
      if (timerRef.current) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1600)
    } else {
      store.toast(t('复制失败，请长按正文手动复制'), 'danger')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className='mm-fp-banner' style={{ background: 'var(--fc-danger-soft)', color: 'var(--fc-text)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--fc-danger)' }}>{t(details.title)}</span>
          {details.status ? <TonalChip tone='danger'>HTTP {details.status}</TonalChip> : null}
        </div>
        {details.message && details.message !== details.body ? (
          <div style={{ fontSize: 12, marginTop: 4, lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--fc-text-secondary)' }}>
            {details.message}
          </div>
        ) : null}
      </div>

      <section style={{ border: '1px solid var(--fc-border)', borderRadius: 'var(--fc-r-md)', overflow: 'hidden', background: 'var(--fc-card)' }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, padding: '7px 10px', borderBottom: '1px solid var(--fc-divider)', background: 'var(--fc-block)' }}>
          <span style={{ fontSize: 11.5, fontWeight: 600 }}>{label}</span>
          <span className='fc-mono' style={{ fontSize: 10.5, color: 'var(--fc-text-tertiary)' }}>{t('{n} 字节', { n: details.upstream?.bodyBytes || bytes })}</span>
          {details.upstream?.contentType ? <span className='mm-mini-tag' style={{ maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis' }}>{details.upstream.contentType}</span> : null}
          <button type='button' className='fc-btn is-sm is-tonal is-pill' style={{ marginLeft: 'auto', minHeight: 26, padding: '0 8px' }} disabled={!details.body} onClick={() => void handleCopy()}>
            <GlyphIcon name='copy' size={12} />
            <span>{copied ? t('已复制') : t('复制原文')}</span>
          </button>
        </div>
        <pre
          className='fc-mono'
          style={{
            margin: 0, padding: '9px 11px', maxHeight: compact ? 130 : 240, overflow: 'auto',
            fontSize: 11.5, lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-all', color: 'var(--fc-text)',
          }}
        >
          {bodyText}
        </pre>
        <div style={{ padding: '5px 10px', borderTop: '1px solid var(--fc-divider)', fontSize: 10.5, color: 'var(--fc-text-tertiary)' }}>
          {details.upstream?.truncated
            ? t('响应过长，显示前 {n} 字节', { n: bytes })
            : details.upstream?.complete === false
              ? t('响应传输中断，以下是已收到的部分内容')
              : noResponse
                ? t('上游未返回响应正文')
                : details.bodyKind === 'request'
                  ? t('请求未能到达上游服务')
                  : t('上游实际返回（已脱敏），可直接复制排查')}
        </div>
      </section>
    </div>
  )
}

export function FetchErrorSheet({ message, providerLabel, onClose }: { message: string; providerLabel?: string; onClose: () => void }) {
  return (
    <AppModal title={providerLabel ? `${t('获取失败诊断')} · ${providerLabel}` : t('获取模型失败诊断')} onClose={onClose}>
      <FetchErrorCard message={message} />
    </AppModal>
  )
}
