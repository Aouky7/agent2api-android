import { useEffect, useState } from 'react'
import { store } from '../core/store'
import { setLocalGatewayPort } from '../core/servers'
import {
  clearGatewayLogs,
  configureGateway,
  gatewayPlugin,
  gatewayStatus,
  startGateway,
  stopGateway,
  type GatewayStatus,
} from '../core/local-gateway'
import { keepAliveStatus, keepAliveSummary, type KeepAliveStatus } from '../core/keepalive'
import { CommonSwitch, ListGroup, ListItem, SectionHeader, TonalChip } from '../ui/components'

/**
 * 设置页里的「本机网关」区块：只在把服务端打进 APK 的完整版里出现。
 * 这里能看到网关状态、启停、局域网访问开关与最近日志。
 */
export function LocalGatewaySection() {
  const [status, setStatus] = useState<GatewayStatus | null>(null)
  const [keepAlive, setKeepAlive] = useState<KeepAliveStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [showLogs, setShowLogs] = useState(false)
  const [portText, setPortText] = useState('')
  const available = gatewayPlugin() !== null

  useEffect(() => {
    if (!available) return
    let cancelled = false
    const tick = async () => {
      const [next, keepAliveNext] = await Promise.all([gatewayStatus(), keepAliveStatus()])
      if (cancelled) return
      if (keepAliveNext) setKeepAlive(keepAliveNext)
      if (!next) return
      setStatus(next)
      setPortText(prev => (prev === '' ? String(next.port) : prev))
      if (next.port && next.port !== Number(localStorage.getItem('agent2api.localPort') || 0)) {
        setLocalGatewayPort(next.port)
        store.syncServers()
      }
    }
    void tick()
    const timer = setInterval(tick, 2000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [available])

  if (!available) return null

  const phaseText = !status
    ? '读取中'
    : status.ready
      ? '运行中'
      : status.running
        ? status.phase === 'starting'
          ? '启动中'
          : '运行中（未就绪）'
        : status.phase === 'restarting'
          ? '重启中'
          : status.phase === 'failed'
            ? '启动失败'
            : '已停止'

  const tone = !status
    ? 'neutral'
    : status.ready
      ? 'success'
      : status.running
        ? 'primary'
        : status.phase === 'failed'
          ? 'danger'
          : 'neutral'

  const act = async (fn: () => Promise<GatewayStatus | null>) => {
    setBusy(true)
    try {
      const next = await fn()
      if (next) setStatus(next)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '操作失败', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const logs = status?.logs ?? []

  return (
    <>
      <SectionHeader title='本机网关' />
      <ListGroup>
        <ListItem
          icon='shield'
          title='后台运行'
          subtitle={keepAliveSummary(keepAlive)}
          chevron
          onClick={() => store.openSheet({ kind: 'background-run' })}
        />
        <ListItem
          icon='server'
          title='本机网关服务'
          subtitle={
            status?.lastError
              ? `127.0.0.1:${status.port} · ${status.lastError}`
              : `127.0.0.1:${status?.port ?? 3066} · 数据保存在应用私有目录`
          }
          trailing={
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <TonalChip tone={tone}>{phaseText}</TonalChip>
              <button
                type='button'
                className='fc-btn is-sm is-pill'
                disabled={busy || !status}
                onClick={e => {
                  e.stopPropagation()
                  void act(() => (status?.running ? stopGateway() : startGateway()))
                }}
              >
                {busy ? '处理中' : status?.running ? '停止' : '启动'}
              </button>
            </div>
          }
        />
        <ListItem
          title='局域网访问'
          subtitle={status?.lan ? '已监听 0.0.0.0，同一 Wi-Fi 下的设备可连接' : '仅本机 127.0.0.1 可访问'}
          trailing={
            <CommonSwitch
              checked={Boolean(status?.lan)}
              disabled={busy}
              onChange={next => void act(() => configureGateway({ lan: next }))}
            />
          }
        />
        <ListItem
          title='网关端口'
          subtitle='默认 3066（避开桌面版常用的 3065）；被占用时在这里更换，应用后自动重启网关'
          trailing={
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                className='fc-input fc-mono'
                type='number'
                min={1024}
                max={65535}
                style={{ width: 88, textAlign: 'right' }}
                value={portText}
                onChange={e => setPortText(e.target.value)}
              />
              <button
                type='button'
                className='fc-btn is-sm is-pill'
                disabled={busy || !status || portText === String(status.port)}
                onClick={() => {
                  const next = Number(portText)
                  if (!Number.isInteger(next) || next < 1024 || next > 65535) {
                    store.toast('端口需为 1024–65535 之间的整数', 'danger')
                    return
                  }
                  void act(() => configureGateway({ port: next }))
                }}
              >
                应用
              </button>
            </div>
          }
        />
        <ListItem
          title='打开应用时自动启动'
          subtitle='关掉后需要手动在设置里启动网关'
          trailing={
            <CommonSwitch
              checked={status?.autostart !== false}
              disabled={busy}
              onChange={next => void act(() => configureGateway({ autostart: next }))}
            />
          }
        />
        <ListItem
          title='查看日志'
          subtitle={logs.length > 0 ? `最近 ${logs.length} 行` : '暂无输出'}
          chevron
          onClick={() => setShowLogs(v => !v)}
        />
        {showLogs ? (
          <div style={{ padding: '8px 16px 12px' }}>
            <pre
              style={{
                margin: 0,
                maxHeight: 240,
                overflow: 'auto',
                fontSize: 11,
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-all',
                color: 'var(--fc-text-secondary)',
              }}
            >
              {logs.length > 0 ? logs.join('\n') : '（还没有日志）'}
            </pre>
            <button
              type='button'
              className='fc-btn is-sm is-pill'
              style={{ marginTop: 8 }}
              disabled={busy || logs.length === 0}
              onClick={() => void act(() => clearGatewayLogs())}
            >
              清空日志
            </button>
          </div>
        ) : null}
      </ListGroup>
    </>
  )
}
