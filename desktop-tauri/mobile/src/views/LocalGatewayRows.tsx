import { useEffect, useState } from 'react'
import { gatewayStatus, type GatewayStatus } from '../core/local-gateway'
import { keepAliveStatus, keepAliveSummary, type KeepAliveStatus } from '../core/keepalive'
import { ListItem, TonalChip } from '../ui/components'

function phaseInfo(status: GatewayStatus | null): {
  label: string
  tone: 'success' | 'primary' | 'danger' | 'neutral'
} {
  if (!status) return { label: '读取中', tone: 'neutral' }
  if (status.ready) return { label: '运行中', tone: 'success' }
  if (status.running) return { label: status.phase === 'starting' ? '启动中' : '未就绪', tone: 'primary' }
  if (status.phase === 'restarting') return { label: '重启中', tone: 'primary' }
  if (status.phase === 'failed') return { label: '启动失败', tone: 'danger' }
  return { label: '已停止', tone: 'neutral' }
}

/**
 * 设置页「网关」分组里的本机网关摘要行：
 *   · 本机网关 —— 状态点 + 端口 / 局域网摘要，点开进入完整服务设置（端口、局域网、自启动、日志）
 *   · 后台运行 —— 电池优化 / 悬浮窗保活摘要
 * 完整控制项在 GatewaySheet 里，主设置页只留一眼能看懂的摘要。
 */
export function LocalGatewayRows({
  onOpenGateway,
  onOpenBackgroundRun,
}: {
  onOpenGateway: () => void
  onOpenBackgroundRun: () => void
}) {
  const [status, setStatus] = useState<GatewayStatus | null>(null)
  const [keepAlive, setKeepAlive] = useState<KeepAliveStatus | null>(null)

  useEffect(() => {
    let cancelled = false
    const tick = async () => {
      const [nextStatus, nextKeepAlive] = await Promise.all([gatewayStatus(), keepAliveStatus()])
      if (cancelled) return
      if (nextStatus) setStatus(nextStatus)
      if (nextKeepAlive) setKeepAlive(nextKeepAlive)
    }
    void tick()
    const timer = window.setInterval(tick, 2000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [])

  const phase = phaseInfo(status)
  const subtitle = status?.lastError
    ? `${status.base} · ${status.lastError}`
    : status?.lan
      ? `${status.base} · 局域网可访问`
      : (status?.base ?? '正在读取本机网关状态…')

  return (
    <>
      <ListItem
        icon='server'
        iconTone='blue'
        title='本机网关'
        subtitle={subtitle}
        trailing={<TonalChip tone={phase.tone}>{phase.label}</TonalChip>}
        chevron
        onClick={onOpenGateway}
      />
      <ListItem
        icon='shield'
        iconTone='green'
        title='后台运行'
        subtitle={keepAliveSummary(keepAlive)}
        chevron
        onClick={onOpenBackgroundRun}
      />
    </>
  )
}
