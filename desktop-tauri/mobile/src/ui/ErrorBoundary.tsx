import { Component, type ErrorInfo, type ReactNode } from 'react'

type State = { error: Error | null }

/**
 * 全局渲染错误兜底：避免任何未预期的渲染异常把 React 根卸载成一片黑屏，
 * 而是给出可点击恢复的界面。
 */
type Props = { children: ReactNode; resetKey?: string | number; compact?: boolean; onGoHome?: () => void }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack)
  }

  componentDidUpdate(prevProps: Props): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  private handleRetry = (): void => {
    this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    if (this.props.compact) {
      return (
        <div
          style={{
            margin: 16,
            padding: '20px 18px',
            borderRadius: 18,
            background: 'var(--fc-surface, rgba(255,255,255,0.06))',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 700 }}>本页加载出现异常</div>
          <div style={{ fontSize: 13, opacity: 0.8, lineHeight: 1.5 }}>
            仅当前页面受到影响，其它页面与后台服务不受影响。可尝试直接重试本页（保留其它页面草稿），或返回总览。
          </div>
          <div className='fc-mono' style={{ fontSize: 12, opacity: 0.65, maxHeight: 80, overflow: 'auto' }}>
            {String(this.state.error.message || this.state.error)}
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type='button' className='fc-btn is-primary is-pill' onClick={this.handleRetry}>
              重试本页
            </button>
            {this.props.onGoHome ? (
              <button type='button' className='fc-btn is-tonal is-pill' onClick={this.props.onGoHome}>
                返回总览
              </button>
            ) : null}
          </div>
        </div>
      )
    }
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
