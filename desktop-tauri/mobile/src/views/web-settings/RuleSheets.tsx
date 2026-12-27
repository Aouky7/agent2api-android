import { useCallback, useEffect, useState } from 'react'
import {
  blankClientRule,
  clientConfigError,
  fetchClientIdentification,
  fetchPromptRules,
  isPromptModelField,
  promptBasicError,
  promptConfigPayload,
  promptModeHint,
  promptOperators,
  promptSourceLabel,
  randomToken,
  saveClientIdentification,
  savePromptRules,
  type ClientIdentificationView,
  type ClientRule,
  type ClientSettings,
  type PromptCondition,
  type PromptConfig,
  type PromptField,
  type PromptMode,
  type PromptOperator,
  type PromptRule,
  type PromptView,
} from '../../core/api-web-settings'
import { store } from '../../core/store'
import { CommonCard, CommonSwitch, SectionHeader, SegmentedControl, TonalChip } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import { SheetFooterButton, SheetLoadState, SheetShell } from './shared'

const FIELD_LABELS: Record<PromptField, string> = {
  provider: '提供商',
  client: '客户端',
  model: '请求模型',
  upstream_model: '上游模型',
}

const OP_LABELS: Record<PromptOperator, string> = {
  is: '等于',
  is_not: '不等于',
  contains: '包含',
  not_contains: '不包含',
  glob: '通配匹配',
  regex: '正则匹配',
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function moveItem<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta
  if (target < 0 || target >= list.length) return list
  const next = [...list]
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  return next
}

const selectStyle = { width: '100%', paddingLeft: 10, paddingRight: 6 } as const
const iconBtnStyle = { width: 30, minWidth: 30, height: 30, padding: 0 } as const

/* ─── 系统提示词规则 ─────────────────────────────────── */

export function PromptRulesSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const [view, setView] = useState<PromptView | null>(null)
  const [config, setConfig] = useState<PromptConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [busy, setBusy] = useState(false)

  const applyView = useCallback((next: PromptView) => {
    setView(next)
    setConfig(promptConfigPayload(next.config))
    setSaveError('')
  }, [])

  const load = useCallback(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    fetchPromptRules()
      .then(v => {
        if (!cancelled) applyView(v)
      })
      .catch(e => {
        if (!cancelled) setError(errMsg(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [applyView])

  useEffect(() => load(), [load])

  const patchFallback = (patch: Partial<PromptConfig['fallback']>) => {
    setConfig(prev => (prev ? { ...prev, fallback: { ...prev.fallback, ...patch } } : prev))
  }

  const patchRule = (id: string, patch: Partial<PromptRule>) => {
    setConfig(prev =>
      prev ? { ...prev, rules: prev.rules.map(r => (r.id === id ? { ...r, ...patch } : r)) } : prev,
    )
  }

  const addRule = () => {
    if (!view || !config) return
    if (config.rules.length >= view.maxRules) {
      store.toast(`规则数量已达上限（${view.maxRules}）`)
      return
    }
    const rule: PromptRule = {
      id: `prompt-${randomToken()}`,
      name: '新规则',
      enabled: true,
      logic: 'all',
      mode: 'custom',
      file: '',
      text: '',
      conditions: [{ id: `condition-${randomToken()}`, field: 'provider', op: 'is', values: [] }],
    }
    setConfig({ ...config, rules: [rule, ...config.rules] })
  }

  const handleSave = async () => {
    if (!view || !config || busy) return
    const clean = promptConfigPayload(config)
    const invalid = promptBasicError(clean, view)
    if (invalid) {
      setSaveError(invalid)
      store.toast(invalid, 'danger')
      return
    }
    setBusy(true)
    setSaveError('')
    try {
      const saved = await savePromptRules(clean, view.revision)
      applyView(saved)
      store.toast('系统提示词规则已保存', 'success')
    } catch (e) {
      setSaveError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const labelForValue = (field: PromptField, value: string, view: PromptView) => {
    if (field === 'provider') return view.providers.find(o => o.id === value)?.label || value
    if (field === 'client') return view.clients.find(o => o.id === value)?.label || value
    return value
  }

  const promptOptionsFor = (field: PromptField, view: PromptView) => {
    if (field === 'provider') return view.providers
    if (field === 'client') return view.clients
    const list = field === 'upstream_model' && view.upstreamModels?.length ? view.upstreamModels : view.models
    return list.map(id => ({ id, label: id }))
  }

  return (
    <SheetShell
      embedded={embedded}
      title='系统提示词规则'
      onClose={onClose}
      footer={
        <SheetFooterButton
          busy={busy}
          disabled={!config}
          onClick={() => void handleSave()}
          label='保存全部提示词设置'
        />
      }
    >
      {view && config ? (
        <>
          {view.configError ? (
            <div style={{ padding: '10px 12px', borderRadius: 12, background: 'rgba(220,38,38,0.1)', fontSize: 12.5, color: 'var(--fc-danger)' }}>
              服务端提示词配置告警：{view.configError}
            </div>
          ) : null}
          {saveError ? (
            <div style={{ padding: '10px 12px', borderRadius: 12, background: 'rgba(220,38,38,0.1)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12.5, color: 'var(--fc-danger)', lineHeight: 1.5 }}>{saveError}</div>
              <button type='button' className='fc-btn is-tonal is-sm is-pill' onClick={load}>
                放弃草稿并读取最新版本
              </button>
            </div>
          ) : null}

          <SectionHeader title='默认兜底提示词' />
          <CommonCard>
            <SegmentedControl<PromptMode>
              inCard
              options={[
                { id: 'passthrough', label: '透传' },
                { id: 'append', label: '追加' },
                { id: 'custom', label: '替换' },
              ]}
              value={config.fallback.mode}
              onChange={mode => patchFallback({ mode })}
            />
            <div style={{ fontSize: 12, lineHeight: 1.55, color: 'var(--fc-text-secondary)' }}>
              {promptModeHint(config.fallback.mode)}
            </div>
            {config.fallback.mode !== 'passthrough' ? (
              <>
                <textarea
                  className='fc-input'
                  rows={4}
                  style={{ width: '100%', resize: 'vertical', lineHeight: 1.5 }}
                  placeholder='输入系统提示词正文；留空则回落到提示词文件或内置默认'
                  value={config.fallback.text}
                  onChange={e => patchFallback({ text: e.target.value })}
                />
                <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>
                  当前生效来源：{promptSourceLabel(view.config.fallback)}
                </div>
              </>
            ) : null}
          </CommonCard>

          <SectionHeader
            title='规则列表（自上而下优先匹配）'
            trailing={
              <button
                type='button'
                className='fc-btn is-tonal is-sm is-pill'
                disabled={busy || config.rules.length >= view.maxRules}
                onClick={addRule}
              >
                + 新增规则
              </button>
            }
          />

          {config.rules.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)', padding: '2px 2px 4px' }}>
              暂无自定义规则，所有请求都使用上面的默认兜底提示词。
            </div>
          ) : null}

          {config.rules.map((rule, idx) => (
            <CommonCard key={rule.id}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  className='fc-input'
                  style={{ flex: 1, fontWeight: 600, minWidth: 0 }}
                  value={rule.name}
                  placeholder='规则名称'
                  onChange={e => patchRule(rule.id, { name: e.target.value })}
                />
                <CommonSwitch
                  checked={rule.enabled}
                  onChange={next => patchRule(rule.id, { enabled: next })}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>
                  第 {idx + 1} 条 · {rule.enabled ? '已启用' : '已停用'}
                </span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type='button'
                    className='fc-tonal-icon-btn'
                    style={iconBtnStyle}
                    aria-label='上移规则'
                    disabled={idx === 0}
                    onClick={() =>
                      setConfig(prev => prev && { ...prev, rules: moveItem(prev.rules, idx, -1) })
                    }
                  >
                    <GlyphIcon name='arrow-up' size={15} />
                  </button>
                  <button
                    type='button'
                    className='fc-tonal-icon-btn'
                    style={iconBtnStyle}
                    aria-label='下移规则'
                    disabled={idx === config.rules.length - 1}
                    onClick={() =>
                      setConfig(prev => prev && { ...prev, rules: moveItem(prev.rules, idx, 1) })
                    }
                  >
                    <GlyphIcon name='arrow-down' size={15} />
                  </button>
                  <button
                    type='button'
                    className='fc-tonal-icon-btn'
                    style={{ ...iconBtnStyle, color: 'var(--fc-danger)' }}
                    aria-label='删除规则'
                    onClick={() =>
                      setConfig(prev => prev && { ...prev, rules: prev.rules.filter(r => r.id !== rule.id) })
                    }
                  >
                    <GlyphIcon name='trash' size={15} />
                  </button>
                </div>
              </div>

              <SegmentedControl<PromptMode>
                options={[
                  { id: 'passthrough', label: '透传' },
                  { id: 'append', label: '追加' },
                  { id: 'custom', label: '替换' },
                ]}
                value={rule.mode}
                onChange={mode => patchRule(rule.id, { mode })}
              />
              {rule.mode !== 'passthrough' ? (
                <textarea
                  className='fc-input'
                  rows={3}
                  style={{ width: '100%', resize: 'vertical', lineHeight: 1.5 }}
                  placeholder='规则命中时使用的提示词正文（留空回落内置默认）'
                  value={rule.text}
                  onChange={e => patchRule(rule.id, { text: e.target.value })}
                />
              ) : null}

              {rule.conditions.length > 1 ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>多条件关系</span>
                  <div style={{ width: 190 }}>
                    <SegmentedControl
                      options={[
                        { id: 'all', label: '全部满足（且）' },
                        { id: 'any', label: '任一满足（或）' },
                      ]}
                      value={rule.logic}
                      onChange={logic => patchRule(rule.id, { logic })}
                    />
                  </div>
                </div>
              ) : null}

              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--fc-text-secondary)' }}>命中条件</div>
              {rule.conditions.map(cond => (
                <ConditionEditor
                  key={cond.id}
                  cond={cond}
                  view={view}
                  labelForValue={v => labelForValue(cond.field, v, view)}
                  options={promptOptionsFor(cond.field, view)}
                  canRemove={rule.conditions.length > 1}
                  onRemove={() =>
                    patchRule(rule.id, { conditions: rule.conditions.filter(c => c.id !== cond.id) })
                  }
                  onChange={patch =>
                    patchRule(rule.id, {
                      conditions: rule.conditions.map(c => (c.id === cond.id ? { ...c, ...patch } : c)),
                    })
                  }
                />
              ))}
              {rule.conditions.length < view.maxConditions ? (
                <button
                  type='button'
                  className='fc-btn is-tonal is-sm is-pill'
                  onClick={() =>
                    patchRule(rule.id, {
                      conditions: [
                        ...rule.conditions,
                        { id: `condition-${randomToken()}`, field: 'provider', op: 'is', values: [] },
                      ],
                    })
                  }
                >
                  + 添加条件
                </button>
              ) : null}
            </CommonCard>
          ))}
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={load} />
      )}
    </SheetShell>
  )
}

function ConditionEditor({
  cond,
  view,
  options,
  labelForValue,
  canRemove,
  onChange,
  onRemove,
}: {
  cond: PromptCondition
  view: PromptView
  options: Array<{ id: string; label: string }>
  labelForValue: (v: string) => string
  canRemove: boolean
  onChange: (patch: Partial<PromptCondition>) => void
  onRemove: () => void
}) {
  const [raw, setRaw] = useState('')

  const addValues = (incoming: string[]) => {
    const clean = incoming.map(s => s.trim()).filter(Boolean)
    if (!clean.length) return
    if (cond.values.length + clean.filter(v => !cond.values.includes(v)).length > view.maxValues) {
      store.toast(`每条条件最多 ${view.maxValues} 个匹配值`)
      return
    }
    const merged = [...cond.values]
    for (const v of clean) if (!merged.includes(v)) merged.push(v)
    onChange({ values: merged })
    setRaw('')
  }

  return (
    <div className='fc-inner-block' style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, alignItems: 'center' }}>
        <select
          className='fc-input'
          style={selectStyle}
          value={cond.field}
          onChange={e => {
            const field = e.target.value as PromptField
            const allowed = promptOperators(field)
            onChange({ field, op: allowed.includes(cond.op) ? cond.op : 'is' })
          }}
        >
          {(Object.keys(FIELD_LABELS) as PromptField[]).map(f => (
            <option key={f} value={f}>
              {FIELD_LABELS[f]}
            </option>
          ))}
        </select>
        <select
          className='fc-input'
          style={selectStyle}
          value={cond.op}
          onChange={e => onChange({ op: e.target.value as PromptOperator })}
        >
          {promptOperators(cond.field).map(op => (
            <option key={op} value={op}>
              {OP_LABELS[op]}
            </option>
          ))}
        </select>
        <button
          type='button'
          className='fc-tonal-icon-btn'
          style={{ ...iconBtnStyle, color: canRemove ? 'var(--fc-danger)' : undefined }}
          disabled={!canRemove}
          aria-label='删除条件'
          onClick={onRemove}
        >
          <GlyphIcon name='close' size={14} />
        </button>
      </div>

      {cond.values.length ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {cond.values.map(v => (
            <span key={v} className='fc-chip tone-primary' style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span>{labelForValue(v)}</span>
              <button
                type='button'
                aria-label={`移除 ${v}`}
                style={{ border: 'none', background: 'transparent', padding: 0, color: 'inherit', fontSize: 14, lineHeight: 1 }}
                onClick={() => onChange({ values: cond.values.filter(item => item !== v) })}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : (
        <div style={{ fontSize: 11.5, color: 'var(--fc-danger)' }}>尚未添加匹配值，保存前请先添加</div>
      )}

      <div style={{ display: 'flex', gap: 6 }}>
        <input
          className='fc-input'
          style={{ flex: 1, minWidth: 0, fontSize: 12.5 }}
          placeholder='输入匹配值（可逗号分隔多个）'
          value={raw}
          onChange={e => setRaw(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addValues(raw.split(/[,，、]/))
            }
          }}
        />
        <button
          type='button'
          className='fc-btn is-tonal is-sm is-pill'
          disabled={!raw.trim()}
          onClick={() => addValues(raw.split(/[,，、]/))}
        >
          添加
        </button>
      </div>

      {options.length > 0 && options.length <= 300 ? (
        <select
          className='fc-input'
          style={{ ...selectStyle, fontSize: 12.5 }}
          value=''
          onChange={e => {
            if (e.target.value) addValues([e.target.value])
          }}
        >
          <option value=''>从已发现的{cond.field === 'provider' ? '提供商' : cond.field === 'client' ? '客户端' : '模型'}列表选择添加…</option>
          {options
            .filter(o => !cond.values.includes(o.id))
            .map(o => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
        </select>
      ) : null}
    </div>
  )
}

/* ─── 客户端识别规则 ─────────────────────────────────── */

const MATCH_TYPE_LABELS: Record<ClientRule['matchType'], string> = {
  product: '产品名',
  prefix: '前缀',
  contains: '包含',
  exact: '完全相同',
}

export function ClientIdentificationSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const [view, setView] = useState<ClientIdentificationView | null>(null)
  const [config, setConfig] = useState<ClientSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [busy, setBusy] = useState(false)
  const [newClientName, setNewClientName] = useState('')

  const applyView = useCallback((next: ClientIdentificationView) => {
    setView(next)
    setConfig({
      acceptDeclarations: Boolean(next.config.acceptDeclarations),
      clients: next.config.clients.map(c => ({ ...c })),
      rules: next.config.rules.map(r => ({ ...r })),
    })
    setSaveError('')
  }, [])

  const load = useCallback(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    fetchClientIdentification()
      .then(v => {
        if (!cancelled) applyView(v)
      })
      .catch(e => {
        if (!cancelled) setError(errMsg(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [applyView])

  useEffect(() => load(), [load])

  const patchRule = (id: string, patch: Partial<ClientRule>) => {
    setConfig(prev =>
      prev ? { ...prev, rules: prev.rules.map(r => (r.id === id ? { ...r, ...patch } : r)) } : prev,
    )
  }

  const addCustomClient = () => {
    if (!config || !view) return
    const name = newClientName.trim()
    if (!name) {
      store.toast('请输入客户端名称', 'danger')
      return
    }
    const nextClients = [...config.clients, { id: `custom:${randomToken()}`, name }]
    const probe: ClientSettings = { ...config, clients: nextClients }
    const invalid = clientConfigError({ ...probe, rules: probe.rules.length ? probe.rules : [] }, view)
    if (invalid && invalid.includes('客户端名称')) {
      store.toast(invalid, 'danger')
      return
    }
    setConfig(probe)
    setNewClientName('')
  }

  const removeCustomClient = (id: string) => {
    if (!config) return
    if (config.rules.some(r => r.clientId === id)) {
      store.toast('仍有识别规则归属于该客户端，请先修改这些规则的归属客户端', 'danger')
      return
    }
    setConfig({ ...config, clients: config.clients.filter(c => c.id !== id) })
  }

  const handleSave = async () => {
    if (!view || !config || busy) return
    const invalid = clientConfigError(config, view)
    if (invalid) {
      setSaveError(invalid)
      store.toast(invalid, 'danger')
      return
    }
    setBusy(true)
    setSaveError('')
    try {
      const saved = await saveClientIdentification(config, view.revision)
      applyView(saved)
      store.toast('客户端识别规则已保存', 'success')
    } catch (e) {
      setSaveError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SheetShell
      embedded={embedded}
      title='客户端识别规则'
      onClose={onClose}
      footer={
        <SheetFooterButton busy={busy} disabled={!config} onClick={() => void handleSave()} label='保存识别规则' />
      }
    >
      {view && config ? (
        <>
          {saveError ? (
            <div style={{ padding: '10px 12px', borderRadius: 12, background: 'rgba(220,38,38,0.1)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12.5, color: 'var(--fc-danger)', lineHeight: 1.5 }}>{saveError}</div>
              <button type='button' className='fc-btn is-tonal is-sm is-pill' onClick={load}>
                放弃草稿并读取最新版本
              </button>
            </div>
          ) : null}

          <CommonCard>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <CommonSwitch
                checked={config.acceptDeclarations}
                onChange={next => setConfig({ ...config, acceptDeclarations: next })}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>接受调用方来源声明</div>
                <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)', marginTop: 2 }}>
                  请求头 {view.declarationHeader || '来源声明'}
                </div>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.6, color: 'var(--fc-text-secondary)' }}>
              开启后，调用方可声明已登记的客户端名称，用于日志、统计和提示词规则。这不是身份认证，不会获得额外权限。
            </p>
          </CommonCard>

          <SectionHeader
            title={`自定义客户端分类（${config.clients.length}/${view.maxClients}）`}
            trailing={<TonalChip tone='primary'>只改日志与分类</TonalChip>}
          />
          <CommonCard>
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.6, color: 'var(--fc-text-secondary)' }}>
              规则忽略大小写，影响请求在日志/统计中的客户端分类与提示词规则，不改变模型选择或权限。
            </p>
            {config.clients.length ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {config.clients.map(c => (
                  <span key={c.id} className='fc-chip' style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span>{c.name}</span>
                    <button
                      type='button'
                      aria-label={`删除客户端 ${c.name}`}
                      style={{ border: 'none', background: 'transparent', padding: 0, fontSize: 14 }}
                      onClick={() => removeCustomClient(c.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--fc-text-tertiary)' }}>暂无自定义客户端分类</div>
            )}
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className='fc-input'
                style={{ flex: 1, minWidth: 0 }}
                placeholder='新客户端名称（如 我的脚本）'
                value={newClientName}
                onChange={e => setNewClientName(e.target.value)}
              />
              <button
                type='button'
                className='fc-btn is-tonal is-sm is-pill'
                disabled={!newClientName.trim() || config.clients.length >= view.maxClients}
                onClick={addCustomClient}
              >
                添加
              </button>
            </div>
          </CommonCard>

          <SectionHeader
            title='自定义识别规则（从上到下优先）'
            trailing={
              <button
                type='button'
                className='fc-btn is-tonal is-sm is-pill'
                disabled={config.rules.length >= view.maxRules}
                onClick={() => setConfig({ ...config, rules: [blankClientRule(), ...config.rules] })}
              >
                + 新增规则
              </button>
            }
          />

          {config.rules.map((rule, idx) => {
            const modes: Array<{ value: ClientRule['matchType']; label: string }> = [
              ...(rule.header === 'user-agent'
                ? [{ value: 'product' as const, label: MATCH_TYPE_LABELS.product }]
                : []),
              { value: 'prefix', label: MATCH_TYPE_LABELS.prefix },
              { value: 'contains', label: MATCH_TYPE_LABELS.contains },
              { value: 'exact', label: MATCH_TYPE_LABELS.exact },
            ]
            return (
              <CommonCard key={rule.id}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CommonSwitch
                      checked={rule.enabled}
                      onChange={next => patchRule(rule.id, { enabled: next })}
                    />
                    <span style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                      规则 {idx + 1} · {rule.enabled ? '启用中' : '已停用'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type='button'
                      className='fc-tonal-icon-btn'
                      style={iconBtnStyle}
                      disabled={idx === 0}
                      aria-label='上移识别规则'
                      onClick={() => setConfig({ ...config, rules: moveItem(config.rules, idx, -1) })}
                    >
                      <GlyphIcon name='arrow-up' size={15} />
                    </button>
                    <button
                      type='button'
                      className='fc-tonal-icon-btn'
                      style={iconBtnStyle}
                      disabled={idx === config.rules.length - 1}
                      aria-label='下移识别规则'
                      onClick={() => setConfig({ ...config, rules: moveItem(config.rules, idx, 1) })}
                    >
                      <GlyphIcon name='arrow-down' size={15} />
                    </button>
                    <button
                      type='button'
                      className='fc-tonal-icon-btn'
                      style={{ ...iconBtnStyle, color: 'var(--fc-danger)' }}
                      aria-label='删除识别规则'
                      onClick={() =>
                        setConfig({ ...config, rules: config.rules.filter(r => r.id !== rule.id) })
                      }
                    >
                      <GlyphIcon name='trash' size={15} />
                    </button>
                  </div>
                </div>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, fontWeight: 600 }}>
                  识别依据（请求头）
                  <select
                    className='fc-input'
                    style={selectStyle}
                    value={rule.header}
                    onChange={e => {
                      const header = e.target.value
                      patchRule(rule.id, {
                        header,
                        matchType: header === 'user-agent' ? 'product' : 'exact',
                      })
                    }}
                  >
                    {view.headers.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 110px) 1fr', gap: 8 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, fontWeight: 600 }}>
                    匹配方式
                    <select
                      className='fc-input'
                      style={selectStyle}
                      value={rule.matchType}
                      onChange={e => patchRule(rule.id, { matchType: e.target.value as ClientRule['matchType'] })}
                    >
                      {modes.map(m => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, fontWeight: 600 }}>
                    匹配内容
                    <input
                      className='fc-input'
                      placeholder={rule.header === 'user-agent' ? 'magpie' : 'Cline'}
                      value={rule.pattern}
                      onChange={e => patchRule(rule.id, { pattern: e.target.value })}
                    />
                  </label>
                </div>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, fontWeight: 600 }}>
                  归属客户端
                  <select
                    className='fc-input'
                    style={selectStyle}
                    value={rule.clientId}
                    onChange={e => patchRule(rule.id, { clientId: e.target.value })}
                  >
                    <option value=''>请选择归属客户端</option>
                    {view.builtins.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name}（内置）
                      </option>
                    ))}
                    {config.clients.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name}（自定义）
                      </option>
                    ))}
                  </select>
                </label>

                {rule.header === view.declarationHeader && !config.acceptDeclarations ? (
                  <div style={{ fontSize: 12, color: 'var(--fc-danger)' }}>
                    来源声明当前关闭，这条规则不会生效。请先开启上方「接受调用方来源声明」。
                  </div>
                ) : null}
              </CommonCard>
            )
          })}

          {!config.rules.length ? (
            <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
              当前只有内置识别规则在工作。点「新增规则」可按 User-Agent 或自定义请求头识别专属客户端。
            </div>
          ) : null}
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={load} />
      )}
    </SheetShell>
  )
}
