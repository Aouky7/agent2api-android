import { Component, type ErrorInfo, type ReactNode } from 'react'

type State = { error: Error | null }

/**
 * 全局渲染错误兜底：避免任何未预期的渲染异常把 React 根卸载成一片黑屏，
 * 而是给出可点击恢复的界面。
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 16,
          padding: '32px 24px',
          background: 'var(--fc-bg, #0f1115)',
          color: 'var(--fc-text, #f3f4f6)',
        }}
      >
        <div style={{ fontSize: 20, fontWeight: 700 }}>界面出现异常</div>
        <div style={{ fontSize: 14, opacity: 0.8, lineHeight: 1.6, wordBreak: 'break-word' }}>
          本次渲染遇到了一个错误，网关数据与后台服务不受影响。点击下方按钮重新加载界面即可恢复。
        </div>
        <div
          className='fc-mono'
          style={{ fontSize: 12, opacity: 0.65, maxHeight: 140, overflow: 'auto' }}
        >
          {String(this.state.error.message || this.state.error)}
        </div>
        <button
          type='button'
          className='fc-btn is-primary is-pill'
          style={{ alignSelf: 'flex-start' }}
          onClick={() => window.location.reload()}
        >
          重新加载界面
        </button>
      </div>
    )
  }
}
