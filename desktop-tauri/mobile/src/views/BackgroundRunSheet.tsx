import { useEffect, useRef, useState } from 'react'
import {
  configureKeepAlive,
  keepAliveStatus,
  requestIgnoreBatteryOptimization,
  requestKeepAliveNotificationPermission,
  requestOverlayPermission,
  openKeepAliveAppSettings,
  type FloatingStyle,
  type KeepAliveStatus,
} from '../core/keepalive'
import { store } from '../core/store'
import {
  BottomSheet,
  CommonCard,
  CommonSwitch,
  ListGroup,
  ListItem,
  SectionHeader,
  TonalChip,
} from '../ui/components'
import { PickerSheet, PickerTrigger, type PickerOption } from '../ui/pickers'

const STYLE_OPTIONS: ReadonlyArray<PickerOption<FloatingStyle>> = [
  {
    value: 'ball',
    label: '状态悬浮球',
    subtitle: '深色小球 + 状态点，可拖动，点一下打开 App',
  },
  {
    value: 'ghost',
    label: '隐藏窗口',
    subtitle: '贴边的 8dp 小点，几乎不可见，只用于保活',
  },
]

function styleLabel(style: FloatingStyle): string {
  return style === 'ghost' ? '隐藏窗口' : '状态悬浮球'
}

function styleHint(style: FloatingStyle): string {
  return style === 'ghost'
    ? '隐藏窗口几乎不可见，不会挡住你操作其它 App，但同样是「可见的悬浮窗」，用于保住后台进程。'
    : '服务运行时在屏幕边缘显示可拖动状态悬浮球，无操作 3 秒后自动贴边半隐藏；绿=运行中，橙=启动中，红=启动失败。'
}

/** 与原生悬浮球同款的外观预览（仅用于设置页展示）。 */
function BallPreview({ style, color }: { style: FloatingStyle; color: string }) {
  if (style === 'ghost') {
    return (
      <div
        style={{
          width: 52,
          height: 52,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 16,
          background: 'var(--fc-block)',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: 999,
            background: color,
            opacity: 0.5,
            display: 'block',
          }}
        />
      </div>
    )
  }
  return (
    <div
      style={{
        width: 52,
        height: 52,
        borderRadius: '50%',
        background: '#1c1c1e',
        border: '1.5px solid rgba(255,255,255,0.22)',
        boxShadow: '0 4px 12px rgba(0,0,0,0.28)',
        color: '#fff',
        fontSize: 13,
        fontWeight: 700,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        flexShrink: 0,
        letterSpacing: 0.2,
      }}
    >
      A2
      <span
        style={{
          position: 'absolute',
          right: 4,
          bottom: 4,
          width: 11,
          height: 11,
          borderRadius: '50%',
          background: color,
          border: '2.5px solid #1c1c1e',
          boxSizing: 'content-box',
        }}
      />
    </div>
  )
}

function phaseText(status: KeepAliveStatus | null): string {
  if (!status) return '读取中'
  if (status.gatewayReady) return '运行中'
  if (status.gatewayRunning) return status.gatewayPhase === 'starting' ? '启动中' : '运行中（未就绪）'
  if (status.gatewayPhase === 'restarting') return '重启中'
  if (status.gatewayPhase === 'failed') return '启动失败'
  return '已停止'
}

function phaseTone(status: KeepAliveStatus | null): 'neutral' | 'primary' | 'success' | 'danger' {
  if (!status) return 'neutral'
  if (status.gatewayReady) return 'success'
  if (status.gatewayRunning) return 'primary'
  if (status.gatewayPhase === 'failed') return 'danger'
  return 'neutral'
}

function statusColor(status: KeepAliveStatus | null): string {
  if (!status) return '#8E8E93'
  if (status.gatewayReady) return '#34C759'
  if (status.gatewayPhase === 'failed') return '#FF453A'
  if (status.gatewayRunning) return '#FF9F0A'
  return '#8E8E93'
}

export function BackgroundRunSheet({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<KeepAliveStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [stylePickerOpen, setStylePickerOpen] = useState(false)
  const available = true
  const prevOverlayRef = useRef<boolean | null>(null)

  useEffect(() => {
    if (!available) return
    let cancelled = false
    const tick = async () => {
      const next = await keepAliveStatus()
      if (cancelled || !next) return
      // 用户去系统设置授权悬浮窗后回到 App：给一条轻提示
      if (prevOverlayRef.current === false && next.overlayGranted && next.floatingEnabled) {
        if (!cancelled) store.toast('悬浮窗保活已生效', 'success')
      }
      prevOverlayRef.current = next.overlayGranted
      setStatus(next)
    }
    void tick()
    const timer = window.setInterval(tick, 1500)
    const refresh = () => {
      if (document.visibilityState === 'visible') void tick()
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [available])

  const run = async (fn: () => Promise<KeepAliveStatus | null>) => {
    setBusy(true)
    try {
      const next = await fn()
      if (next) setStatus(next)
      return next
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '操作失败', 'danger')
      return null
    } finally {
      setBusy(false)
    }
  }

  const toggleFloating = async (next: boolean) => {
    if (!status || busy) return
    const saved = await run(() => configureKeepAlive({ floating: next }))
    if (!saved) return
    if (next && !saved.overlayGranted) {
      // 先把开关记住，再引导授权；授权后原生侧会立即把悬浮球显示出来
      try {
        await requestOverlayPermission()
        store.toast('请允许「显示在其他应用上层」，返回后自动生效')
      } catch (err) {
        store.toast(err instanceof Error ? err.message : '无法打开悬浮窗权限设置', 'danger')
      }
    } else if (next && saved.gatewayRunning) {
      store.toast('悬浮窗保活已开启', 'success')
    } else if (next) {
      store.toast('已开启；网关服务运行时会显示悬浮球')
    }
  }

  const changeStyle = async (next: FloatingStyle) => {
    setStylePickerOpen(false)
    if (!status || next === status.floatingStyle) return
    await run(() => configureKeepAlive({ style: next }))
  }

  const currentStyle: FloatingStyle = status?.floatingStyle === 'ghost' ? 'ghost' : 'ball'
  const floatingOn = Boolean(status?.floatingEnabled)
  const permissionMissing = floatingOn && !status?.overlayGranted

  return (
    <>
      <BottomSheet open title='后台运行' onClose={onClose}>
        <CommonCard>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>网关后台活跃状态</div>
              <div
                style={{
                  marginTop: 4,
                  fontSize: 12.5,
                  lineHeight: 1.5,
                  color: 'var(--fc-text-secondary)',
                }}
              >
                {status?.gatewayRunning
                  ? status.wakeLockHeld
                    ? '前台服务运行中 · 唤醒锁已持有'
                    : '前台服务运行中'
                  : '网关当前未运行'}
              </div>
            </div>
            <TonalChip tone={phaseTone(status)}>{phaseText(status)}</TonalChip>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
            <TonalChip tone={status?.batteryIgnoring ? 'success' : 'warning'}>
              电池优化 {status?.batteryIgnoring ? '已忽略' : '系统默认'}
            </TonalChip>
            <TonalChip tone={status?.overlayGranted ? 'success' : 'neutral'}>
              悬浮窗 {status?.overlayGranted ? '已授权' : '未授权'}
            </TonalChip>
            <TonalChip tone={status?.notificationGranted ? 'success' : 'warning'}>
              通知 {status?.notificationGranted ? '已授权' : '未授权'}
            </TonalChip>
          </div>
        </CommonCard>

        <SectionHeader title='电池优化' />
        <ListGroup>
          <ListItem
            title='电池优化'
            subtitle={
              status?.batteryIgnoring
                ? '已忽略电池优化，锁屏后网络与后台任务不易被系统限制。'
                : '系统默认。锁屏后若连接中断，可允许应用忽略电池优化。'
            }
            trailing={
              <TonalChip tone={status?.batteryIgnoring ? 'success' : 'neutral'}>
                {status?.batteryIgnoring ? '已忽略' : '系统默认'}
              </TonalChip>
            }
          />
          <ListItem
            title={status?.batteryIgnoring ? '管理电池优化' : '设置电池优化'}
            subtitle={
              status?.batteryIgnoring
                ? '点击可查看或改回系统的电池优化设置'
                : '会弹出系统确认框，选择「允许」即可'
            }
            chevron
            onClick={() => {
              if (busy) return
              void run(() => requestIgnoreBatteryOptimization())
            }}
          />
        </ListGroup>

        <SectionHeader title='悬浮窗保活' />
        <ListGroup>
          <ListItem
            title='悬浮窗保活'
            subtitle={
              permissionMissing
                ? '已开启，但还缺少「显示在其他应用上层」权限'
                : floatingOn
                  ? '已开启 · 网关服务运行时显示'
                  : '开启后显示悬浮球，降低后台被冻结、清理的概率'
            }
            trailing={
              <CommonSwitch
                checked={floatingOn}
                disabled={busy || !status}
                onChange={next => void toggleFloating(next)}
              />
            }
          />
          {permissionMissing ? (
            <ListItem
              title='悬浮窗权限'
              subtitle='需要授予「显示在其他应用上层」才能显示悬浮球'
              trailing={
                <button
                  type='button'
                  className='fc-btn is-sm is-pill is-primary'
                  disabled={busy}
                  onClick={() => {
                    void requestOverlayPermission().catch(err => {
                      store.toast(err instanceof Error ? err.message : '无法打开权限设置', 'danger')
                    })
                  }}
                >
                  去授权
                </button>
              }
            />
          ) : null}
          <ListItem
            title='悬浮窗样式'
            trailing={
              <PickerTrigger
                inList
                valueLabel={styleLabel(currentStyle)}
                onClick={() => setStylePickerOpen(true)}
              />
            }
          />
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '10px 16px 14px',
            }}
          >
            <BallPreview style={currentStyle} color={statusColor(status)} />
            <div
              style={{
                fontSize: 12.5,
                lineHeight: 1.55,
                color: 'var(--fc-text-secondary)',
              }}
            >
              {styleHint(currentStyle)}
            </div>
          </div>
        </ListGroup>

        <SectionHeader title='保活状态' />
        <ListGroup>
          <ListItem
            title='前台服务'
            subtitle={
              status?.gatewayRunning
                ? status.wakeLockHeld
                  ? '常驻通知 + 唤醒锁，锁屏后保持活跃'
                  : '常驻通知运行中'
                : status?.autostart === false
                  ? '「打开应用时自动启动」已关闭，需要手动启动网关'
                  : '启动网关后会常驻前台服务'
            }
            trailing={<TonalChip tone={phaseTone(status)}>{phaseText(status)}</TonalChip>}
          />
          <ListItem
            title='通知权限'
            subtitle='Android 13+ 需要允许通知，否则看不到常驻通知与更新提醒'
            trailing={
              status?.notificationGranted ? (
                <TonalChip tone='success'>已授权</TonalChip>
              ) : (
                <button
                  type='button'
                  className='fc-btn is-sm is-pill is-primary'
                  disabled={busy || !status}
                  onClick={() => void run(() => requestKeepAliveNotificationPermission())}
                >
                  去授权
                </button>
              )
            }
          />
        </ListGroup>

        <div
          style={{
            padding: '2px 4px 0',
            fontSize: 12.5,
            lineHeight: 1.6,
            color: 'var(--fc-text-tertiary)',
          }}
        >
          若锁屏或切后台后仍被系统清理，建议同时多任务界面锁定应用并开启自启动。
        </div>
        <button
          type='button'
          className='fc-btn is-tonal is-pill'
          style={{ width: '100%' }}
          disabled={busy}
          onClick={() => void run(() => openKeepAliveAppSettings())}
        >
          打开应用详情（自启动 / 省电设置）
        </button>
      </BottomSheet>

      <PickerSheet
        open={stylePickerOpen}
        title='悬浮窗样式'
        options={STYLE_OPTIONS}
        value={currentStyle}
        onSelect={next => void changeStyle(next as FloatingStyle)}
        onClose={() => setStylePickerOpen(false)}
      />
    </>
  )
}
