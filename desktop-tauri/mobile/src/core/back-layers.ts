import { useEffect, useRef } from 'react'

type BackLayer = { id: number; onClose: () => void }

const layers: BackLayer[] = []
let nextId = 1

/** 本地弹窗（BottomSheet 等）注册一层返回栈；栈顶优先响应 Android 硬件返回键。 */
let escapeListenerInstalled = false

function ensureEscapeListener(): void {
  if (escapeListenerInstalled || typeof window === 'undefined') return
  escapeListenerInstalled = true
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    if (handleOverlayBack()) e.preventDefault()
  })
}

export function pushBackLayer(onClose: () => void): () => void {
  ensureEscapeListener()
  const entry: BackLayer = { id: nextId++, onClose }
  layers.push(entry)
  return () => {
    const idx = layers.findIndex(item => item.id === entry.id)
    if (idx >= 0) layers.splice(idx, 1)
  }
}

export function handleOverlayBack(): boolean {
  const top = layers[layers.length - 1]
  if (!top) return false
  top.onClose()
  return true
}

/** active 为 true 时把当前弹窗压入返回栈顶；依赖组件卸载或 active 变 false 自动出栈。 */
export function useBackLayer(active: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!active) return undefined
    return pushBackLayer(() => closeRef.current())
  }, [active])
}
