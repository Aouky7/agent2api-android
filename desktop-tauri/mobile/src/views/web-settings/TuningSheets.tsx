import { useState } from 'react'
import {
  IMAGE_COMPRESS_FIELDS,
  QUEUE_FIELDS,
  RETENTION_FIELDS,
  fetchImageCompress,
  fetchQueue,
  fetchRetention,
  fetchStreamKeepalive,
  fetchWebTools,
  saveImageCompress,
  saveQueue,
  saveRetention,
  saveStreamKeepalive,
  saveWebTools,
  type StreamKeepaliveData,
  type WebToolSettings,
} from '../../core/api-web-settings'
import { store } from '../../core/store'
import { CommonCard, CommonSwitch, ListGroup, ListItem, SectionHeader, TonalChip } from '../../ui/components'
import {
  NumberInputField,
  SheetFooterButton,
  SheetLoadState,
  SheetShell,
  parseIntInRange,
  useSheetData,
} from './shared'

function loadErrorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/* ─── 1. 排队等待 ─────────────────────────────────────── */

export function QueueSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const { data, setData, loading, error, reload } = useSheetData(fetchQueue)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const currentStr = (key: string, fallback: number) => {
    if (key in inputs) return inputs[key]
    const v = data?.[key]
    return typeof v === 'number' ? String(v) : String(fallback)
  }

  const handleSave = async () => {
    if (busy || !data) return
    try {
      const patch: Record<string, number> = {}
      for (const f of QUEUE_FIELDS) {
        const n = parseIntInRange(currentStr(f.key, f.min), f.min, f.max, f.label)
        if (n !== data[f.key]) patch[f.key] = n
      }
      if (!Object.keys(patch).length) {
        store.toast('数值没有变化')
        return
      }
      setBusy(true)
      const saved = await saveQueue(patch)
      setData(saved)
      setInputs({})
      store.toast('排队等待设置已保存', 'success')
    } catch (e) {
      store.toast(loadErrorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SheetShell
      embedded={embedded}
      title='排队等待'
      onClose={onClose}
      footer={<SheetFooterButton busy={busy} disabled={!data} onClick={() => void handleSave()} label='保存排队设置' />}
    >
      {data ? (
        <>
          <CommonCard>
            <div style={{ fontSize: 12.5, lineHeight: 1.65, color: 'var(--fc-text-secondary)' }}>
              上游模型繁忙并提示稍后重试时，网关可以先替请求排队等待再重发，而不是立刻把失败抛给客户端。
            </div>
          </CommonCard>
          <SectionHeader title='等待策略' />
          <CommonCard>
            {QUEUE_FIELDS.map(f => (
              <NumberInputField
                key={f.key}
                label={f.label}
                unit={f.unit}
                min={f.min}
                max={f.max}
                hint={f.hint}
                value={currentStr(f.key, f.min)}
                onChange={v => setInputs(prev => ({ ...prev, [f.key]: v }))}
              />
            ))}
          </CommonCard>
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={reload} />
      )}
    </SheetShell>
  )
}

/* ─── 2. 流式心跳保活 ─────────────────────────────────── */

export function StreamKeepaliveSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const { data, setData, loading, error, reload } = useSheetData<StreamKeepaliveData>(fetchStreamKeepalive)
  const [secondsInput, setSecondsInput] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const toggleEnabled = async (next: boolean) => {
    if (!data || busy) return
    const prev = data
    setData({ ...data, enabled: next })
    setBusy(true)
    try {
      setData(await saveStreamKeepalive({ enabled: next }))
      store.toast(next ? '流式心跳保活已开启' : '流式心跳保活已关闭', 'success')
    } catch (e) {
      setData(prev)
      store.toast(loadErrorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleSaveSeconds = async () => {
    if (!data || busy) return
    try {
      const min = data.minSeconds || 1
      const max = data.maxSeconds || 300
      const seconds = parseIntInRange(secondsInput ?? String(data.seconds), min, max, '心跳间隔')
      if (seconds === data.seconds) {
        store.toast('心跳间隔没有变化')
        return
      }
      setBusy(true)
      setData(await saveStreamKeepalive({ seconds }))
      setSecondsInput(null)
      store.toast('心跳间隔已保存', 'success')
    } catch (e) {
      store.toast(loadErrorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SheetShell
      embedded={embedded}
      title='流式心跳保活'
      onClose={onClose}
      footer={
        <SheetFooterButton
          busy={busy}
          disabled={!data}
          onClick={() => void handleSaveSeconds()}
          label='保存心跳间隔'
        />
      }
    >
      {data ? (
        <>
          <ListGroup>
            <ListItem
              icon='activity'
              iconTone='blue'
              title='开启流式心跳保活'
              subtitle='流式响应空闲期间定期发送心跳，防止代理或移动网络提前断开连接'
              trailing={<CommonSwitch checked={data.enabled} disabled={busy} onChange={next => void toggleEnabled(next)} />}
            />
          </ListGroup>
          <SectionHeader title='心跳间隔' />
          <CommonCard>
            <NumberInputField
              label='心跳间隔秒数'
              unit='秒'
              min={data.minSeconds || 1}
              max={data.maxSeconds || 300}
              hint='两次心跳之间的间隔，范围由网关限制（当前为上述范围，默认 15 秒）。'
              value={secondsInput ?? String(data.seconds)}
              onChange={setSecondsInput}
            />
          </CommonCard>
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={reload} />
      )}
    </SheetShell>
  )
}

/* ─── 3. 会话图片压缩 ─────────────────────────────────── */

export function ImageCompressSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const { data, setData, loading, error, reload } = useSheetData(fetchImageCompress)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const enabled = data?.imageCompressEnabled === true
  const currentStr = (key: string, fallback: number) => {
    if (key in inputs) return inputs[key]
    const v = data?.[key]
    return typeof v === 'number' ? String(v) : String(fallback)
  }

  const toggleEnabled = async (next: boolean) => {
    if (!data || busy) return
    const prev = data
    setData({ ...data, imageCompressEnabled: next })
    setBusy(true)
    try {
      setData(await saveImageCompress({ imageCompressEnabled: next }))
      store.toast(next ? '会话图片压缩已开启' : '会话图片压缩已关闭', 'success')
    } catch (e) {
      setData(prev)
      store.toast(loadErrorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async () => {
    if (!data || busy) return
    try {
      const patch: Record<string, number> = {}
      for (const f of IMAGE_COMPRESS_FIELDS) {
        patch[f.key] = parseIntInRange(currentStr(f.key, f.min), f.min, f.max, f.label)
      }
      setBusy(true)
      setData(await saveImageCompress(patch))
      setInputs({})
      store.toast('图片压缩参数已保存', 'success')
    } catch (e) {
      store.toast(loadErrorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SheetShell
      embedded={embedded}
      title='会话图片压缩'
      onClose={onClose}
      footer={<SheetFooterButton busy={busy} disabled={!data} onClick={() => void handleSave()} label='保存压缩参数' />}
    >
      {data ? (
        <>
          <ListGroup>
            <ListItem
              icon='cube'
              iconTone='violet'
              title='开启会话图片压缩'
              subtitle='转发出站前压缩超大内嵌图片，节省带宽与视觉模型 Token'
              trailing={
                <CommonSwitch
                  checked={enabled}
                  disabled={busy}
                  onChange={next => void toggleEnabled(next)}
                />
              }
            />
          </ListGroup>
          <SectionHeader title='压缩参数' />
          <CommonCard>
            {IMAGE_COMPRESS_FIELDS.map(f => (
              <NumberInputField
                key={f.key}
                label={f.label}
                unit={f.unit}
                min={f.min}
                max={f.max}
                hint={f.hint}
                value={currentStr(f.key, f.min)}
                onChange={v => setInputs(prev => ({ ...prev, [f.key]: v }))}
              />
            ))}
          </CommonCard>
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={reload} />
      )}
    </SheetShell>
  )
}

/* ─── 4. 网页工具调用 ─────────────────────────────────── */

export function WebToolsSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const { data, setData, loading, error, reload } = useSheetData<WebToolSettings>(fetchWebTools)
  const [busy, setBusy] = useState(false)

  const toggle = async (next: boolean) => {
    if (!data || busy) return
    const prev = data
    setData({ ...data, enabled: next })
    setBusy(true)
    try {
      setData(await saveWebTools(next))
      store.toast('网页工具调用设置已保存', 'success')
    } catch (e) {
      setData(prev)
      store.toast(loadErrorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SheetShell title='网页工具调用' onClose={onClose} embedded={embedded}>
      {data ? (
        <>
          <ListGroup>
            <ListItem
              icon='globe'
              iconTone='blue'
              title='为网页模型启用工具模拟'
              subtitle='默认开启，仅作用于插件明确声明支持的模型'
              trailing={<CommonSwitch checked={data.enabled} disabled={busy} onChange={next => void toggle(next)} />}
            />
          </ListGroup>
          <CommonCard>
            <div style={{ fontSize: 12.5, lineHeight: 1.65, color: 'var(--fc-text-secondary)' }}>
              网关通过提示词与响应校验把模型输出的工具调用转换出来，实际操作仍由客户端执行；原生工具调用与普通聊天不受影响。
              工具模式下正文与工具参数在整轮正常结束并校验后下发，思考内容仍可流式返回。
            </div>
          </CommonCard>
          <SectionHeader title='支持此能力的插件模型' trailing={<TonalChip>{data.providers.length} 个来源</TonalChip>} />
          <CommonCard>
            {data.providers.length ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {data.providers.map(p => (
                  <span key={p.id} className='fc-chip' title={`${p.models.length} 个模型`}>
                    {p.label}（{p.models.length}）
                  </span>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                当前没有声明此能力的插件模型，可更新网页插件后刷新模型目录。
              </div>
            )}
          </CommonCard>
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={reload} />
      )}
    </SheetShell>
  )
}

/* ─── 5. 数据保留与日志记录 ───────────────────────────── */

export function RetentionSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const { data, setData, loading, error, reload } = useSheetData(fetchRetention)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [confirmShrink, setConfirmShrink] = useState(false)

  const enabled = data?.requestLogEnabled !== false
  const currentStr = (key: string) => {
    if (key in inputs) return inputs[key]
    const v = data?.[key]
    return typeof v === 'number' ? String(v) : ''
  }

  const toggleLog = async (next: boolean) => {
    if (!data || busy) return
    const prev = data
    setData({ ...data, requestLogEnabled: next })
    setBusy(true)
    try {
      setData(await saveRetention({ requestLogEnabled: next }))
      store.toast(next ? '已开启请求日志记录' : '已关闭请求日志记录（不再写入逐条明细）', 'success')
    } catch (e) {
      setData(prev)
      store.toast(loadErrorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async () => {
    if (!data || busy) return
    try {
      const patch: Record<string, number> = {}
      let shrinking = false
      for (const f of RETENTION_FIELDS) {
        const n = parseIntInRange(currentStr(f.key), f.min, f.max, f.label)
        const cur = typeof data[f.key] === 'number' ? (data[f.key] as number) : null
        if (cur !== n) patch[f.key] = n
        if (cur === null || n < cur) shrinking = true
      }
      if (!Object.keys(patch).length) {
        store.toast('保留设置没有变化')
        return
      }
      if (shrinking && !confirmShrink) {
        setConfirmShrink(true)
        store.toast('调小保留上限会立即清理超出的历史数据，请确认后再次点击保存')
        return
      }
      setBusy(true)
      let latest = data
      for (const [k, v] of Object.entries(patch)) {
        latest = await saveRetention({ [k]: v })
      }
      setData(latest)
      setInputs({})
      setConfirmShrink(false)
      store.toast(shrinking ? '保留上限已更新，超出部分已清理' : '数据保留设置已保存', 'success')
    } catch (e) {
      store.toast(loadErrorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SheetShell
      embedded={embedded}
      title='数据保留与日志记录'
      onClose={onClose}
      footer={
        <SheetFooterButton
          busy={busy}
          disabled={!data}
          onClick={() => void handleSave()}
          label={confirmShrink ? '确认清理超出数据并保存' : '保存数据保留设置'}
        />
      }
    >
      {data ? (
        <>
          <ListGroup>
            <ListItem
              icon='activity'
              iconTone='green'
              title='记录逐条请求日志'
              subtitle='关闭后不再写入每次调用的明细与正文（按天聚合统计不受影响，更省手机存储）'
              trailing={<CommonSwitch checked={enabled} disabled={busy} onChange={next => void toggleLog(next)} />}
            />
          </ListGroup>
          {confirmShrink ? (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 14,
                background: 'rgba(220, 38, 38, 0.08)',
                border: '1px solid rgba(220, 38, 38, 0.28)',
              }}
            >
              <div style={{ fontSize: 12.5, lineHeight: 1.6, color: 'var(--fc-danger)' }}>
                有保留天数或数量上限被调小：保存后会立即删除超出部分的历史记录（不可恢复）。再次点击底部按钮确认执行。
              </div>
            </div>
          ) : null}
          <SectionHeader title='自动清理上限' />
          <CommonCard>
            {RETENTION_FIELDS.map(f => (
              <NumberInputField
                key={f.key}
                label={f.label}
                unit={f.unit}
                min={f.min}
                max={f.max}
                hint={f.hint}
                value={currentStr(f.key)}
                onChange={v => {
                  setConfirmShrink(false)
                  setInputs(prev => ({ ...prev, [f.key]: v }))
                }}
              />
            ))}
          </CommonCard>
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={reload} />
      )}
    </SheetShell>
  )
}
