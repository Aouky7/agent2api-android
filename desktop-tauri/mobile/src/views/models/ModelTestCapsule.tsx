import { useEffect, useState } from 'react'
import { t } from '../../core/i18n'
import { store, useStore } from '../../core/store'
import { GlyphIcon } from '../../ui/icons'
import { AppModal, ConfirmSheet } from './shared'
import {
  abortTask,
  clearCompletedTasks,
  focusTask,
  formatElapsed,
  removeTask,
  taskStatusLabel,
  useTasksSnapshot,
  type TestTask,
} from './test-tasks-store'

function openTask(task: TestTask): void {
  focusTask(task.id)
  if (task.kind === 'single') {
    store.openSheet({
      kind: 'model-test',
      model: task.model,
      initialMode: task.mode,
      taskId: task.id,
    })
  } else {
    store.openSheet({
      kind: 'batch-test',
      taskId: task.id,
      models: task.models,
      mode: task.mode,
    })
  }
}

export function ModelTestCapsule() {
  const { tasks } = useTasksSnapshot()
  const { sheet } = useStore()
  const [listOpen, setListOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)

  const minimized = tasks.filter(item => item.minimized)
  const hasRunning = minimized.some(item => item.status === 'running')

  useEffect(() => {
    if (!hasRunning) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [hasRunning])

  if (sheet || minimized.length === 0) return null

  const first = minimized[0]
  const runningCount = minimized.filter(item => item.status === 'running').length
  const dotClass = hasRunning ? 'is-running' : minimized.some(t => t.outcome === 'fail') ? 'is-fail' : minimized.some(t => t.outcome === 'warn') ? 'is-warn' : 'is-ok'
  const title = minimized.length === 1
    ? taskStatusLabel(first)
    : runningCount > 0
      ? t('{r} 个测试进行中 · 共 {n} 个后台任务', { r: runningCount, n: minimized.length })
      : t('{n} 个已完成测试任务', { n: minimized.length })
  const elapsed = minimized.length === 1
    ? formatElapsed(first.startedAt, first.finishedAt || now)
    : ''

  return (
    <>
      <div className='mm-float-test-capsule' role='status'>
        <button type='button' className='mm-float-capsule-main' onClick={() => {
          if (minimized.length === 1) openTask(first)
          else setListOpen(true)
        }}>
          <span className={`mm-capsule-dot ${dotClass}`} />
          <span className='mm-capsule-title'>{title}</span>
          {elapsed ? <span className='mm-capsule-time'>{elapsed}</span> : null}
          <GlyphIcon name='chevron-right' size={14} />
        </button>
        {minimized.length === 1 && first.status === 'running' ? (
          <button type='button' className='mm-capsule-stop' aria-label={t('中止测试')} title={t('中止测试')} onClick={() => abortTask(first.id)}>
            <GlyphIcon name='stop' size={13} />
          </button>
        ) : null}
      </div>

      {listOpen ? (
        <AppModal
          title={t('后台测试任务（{n}）', { n: minimized.length })}
          onClose={() => setListOpen(false)}
          footer={
            minimized.some(item => item.status !== 'running') ? (
              <button type='button' className='fc-btn' style={{ width: '100%' }} onClick={() => { clearCompletedTasks(); setListOpen(false) }}>
                {t('清除全部已结束任务')}
              </button>
            ) : undefined
          }
        >
          {minimized.map(task => (
            <div key={task.id} className='mm-bind-card'>
              <div className='mm-bind-top'>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className='fc-mono' style={{ fontSize: 13, fontWeight: 700, wordBreak: 'break-all' }}>
                    {task.kind === 'batch' ? t('批量{mode}（{n} 个模型）', { mode: task.mode === 'fingerprint' ? t('指纹') : t('测试'), n: (task.models || []).length }) : (task.model.id || '')}
                  </div>
                  <div className='mm-hint'>
                    {taskStatusLabel(task)} · {formatElapsed(task.startedAt, task.finishedAt || now)}
                  </div>
                </div>
                <span className='mm-mini-tag'>{task.mode === 'fingerprint' ? t('指纹') : t('连通')}</span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type='button' className='fc-btn is-sm is-primary is-pill' onClick={() => { setListOpen(false); openTask(task) }}>
                  {task.status === 'running' ? t('查看进度') : t('查看结果')}
                </button>
                {task.status === 'running' ? (
                  <button type='button' className='fc-btn is-sm is-danger is-pill' onClick={() => abortTask(task.id)}>{t('中止')}</button>
                ) : null}
                <button type='button' className='fc-btn is-sm is-pill' onClick={() => setConfirmRemove(task.id)}>{t('移除')}</button>
              </div>
            </div>
          ))}
        </AppModal>
      ) : null}

      {confirmRemove ? (
        <ConfirmSheet
          title={t('移除该测试任务？')}
          message={t('若任务仍在运行会同时中止；已写入的指纹记录不受影响。')}
          confirmLabel={t('移除')}
          onConfirm={() => {
            removeTask(confirmRemove)
            setConfirmRemove(null)
            if (minimized.length <= 1) setListOpen(false)
          }}
          onClose={() => setConfirmRemove(null)}
        />
      ) : null}
    </>
  )
}

// 供外部手动判断是否有胶囊可见

