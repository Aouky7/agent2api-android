import { useState } from 'react'
import { openExternalUrl } from '../core/servers'
import { store } from '../core/store'
import { APP_VERSION, LOCAL_REPO } from '../core/updater'
import { BottomSheet, CommonCard, CommonSwitch } from '../ui/components'

export type FeedbackKind = 'bug' | 'feature'

const INITIAL_BODY: Record<FeedbackKind, string> = {
  bug: [
    '### 问题现象',
    '（请描述发生了什么、界面上看到什么报错）',
    '',
    '### 复现步骤',
    '1. ',
    '2. ',
    '',
    '### 期望结果',
    '（正常情况下应该是什么样）',
  ].join('\n'),
  feature: [
    '### 使用场景 / 想解决的问题',
    '（说说现在哪一步不方便、希望达到什么效果）',
    '',
    '### 期望的形态',
    '（按钮放哪、设置项叫什么、怎么交互都可以写）',
  ].join('\n'),
}

export function FeedbackSheet({ kind, onClose }: { kind: FeedbackKind; onClose: () => void }) {
  const isBug = kind === 'bug'
  const heading = isBug ? '问题反馈' : '功能建议'
  const prefix = isBug ? '[问题反馈] ' : '[功能建议] '
  const [title, setTitle] = useState('')
  const [body, setBody] = useState(INITIAL_BODY[kind])
  const [includeVersion, setIncludeVersion] = useState(true)

  const buildIssueContent = (): { title: string; body: string } => {
    const trimmedTitle = title.trim() || `${prefix.slice(0, -1)}（未填写标题）`
    const fullTitle = trimmedTitle.startsWith(prefix.trim()) ? trimmedTitle : `${prefix}${trimmedTitle}`
    let fullBody = body.trim()
    if (includeVersion) {
      fullBody += `\n\n---\n> 提交来源：App「${heading}」入口 · App 版本 v${APP_VERSION}`
    }
    return { title: fullTitle, body: fullBody }
  }

  const openIssue = async () => {
    const { title: tTitle, body: bBody } = buildIssueContent()
    const encoded = `title=${encodeURIComponent(tTitle)}&body=${encodeURIComponent(bBody)}`
    const url = `https://github.com/${LOCAL_REPO}/issues/new?${encoded}`
    if (url.length > 7800) {
      store.toast('正文过长，请精简后提交（或使用「复制内容」手动粘贴）', 'danger')
      return
    }
    const ok = await openExternalUrl(url)
    if (ok) {
      store.toast('已跳转 GitHub 新建 Issue，登录后确认提交即可', 'info')
    } else {
      store.toast('未能唤起外部浏览器，已尝试复制内容，请手动粘贴提交', 'info')
      await copyContent(true)
    }
  }

  const copyContent = async (silentFail = false) => {
    const { title: tTitle, body: bBody } = buildIssueContent()
    try {
      await navigator.clipboard.writeText(`${tTitle}\n\n${bBody}`)
      store.toast('标题和正文已复制，可粘贴到 GitHub Issue', 'success')
    } catch {
      if (!silentFail) store.toast('复制失败，请手动长按选择文本复制', 'danger')
    }
  }

  return (
    <BottomSheet open title={heading} onClose={onClose}>
      <CommonCard>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--fc-text-secondary)', marginBottom: 6 }}>标题</div>
            <input
              type='text'
              className='fc-input'
              value={title}
              maxLength={80}
              onChange={e => setTitle(e.target.value)}
              placeholder={isBug ? '例如：开启某功能后流式请求中断' : '例如：希望支持一键导出某类配置'}
            />
          </div>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--fc-text-secondary)', marginBottom: 6 }}>内容</div>
            <textarea
              className='fc-input'
              value={body}
              onChange={e => setBody(e.target.value)}
              rows={9}
              style={{ minHeight: 180, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.55, padding: '10px 12px' }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>附带 App 版本号便于排查</span>
            <CommonSwitch checked={includeVersion} onChange={next => setIncludeVersion(next)} />
          </div>
        </div>
      </CommonCard>

      <div style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--fc-text-tertiary)', padding: '0 4px' }}>
        跳转系统浏览器到 GitHub 新建 Issue 页（需登录 GitHub 提交）。
      </div>

      <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
        <button type='button' className='fc-btn is-tonal is-pill' style={{ flex: 1 }} onClick={() => void copyContent()}>
          复制内容
        </button>
        <button type='button' className='fc-btn is-primary is-pill' style={{ flex: 2 }} onClick={() => void openIssue()}>
          去 GitHub 提交
        </button>
      </div>
    </BottomSheet>
  )
}
