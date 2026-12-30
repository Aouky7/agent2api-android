import { useCallback, useEffect, useState } from 'react'
import {
  fetchSanitizeState,
  saveSanitizeState,
  type SanitizeRule,
  type SanitizeSavePatch,
  type SanitizeServerState,
} from '../../core/api-web-settings'
import { store } from '../../core/store'
import { CommonCard, CommonSwitch, ListGroup, ListItem, SectionHeader, SegmentedControl } from '../../ui/components'
import { InlinePicker } from '../models/shared'
import { SheetFooterButton, SheetLoadState, SheetShell } from './shared'

const ROLES: Array<{ id: string; label: string }> = [
  { id: 'system', label: '系统' },
  { id: 'developer', label: '开发者' },
  { id: 'user', label: '用户' },
  { id: 'assistant', label: '助手' },
  { id: 'tool', label: '工具' },
  { id: 'function', label: '函数' },
]

type EditorState = { index: number | null; rule: SanitizeRule }

function normalizeRoles(roles?: string[]): string[] {
  return Array.isArray(roles) ? roles.filter(r => ROLES.some(o => o.id === r)) : []
}

function cleanRuleForSave(rule: SanitizeRule): SanitizeRule {
  const roles = normalizeRoles(rule.roles)
  const base: SanitizeRule = {
    id: rule.id,
    name: rule.name.trim(),
    enabled: rule.enabled !== false,
    matchType: rule.matchType === 'regex' ? 'regex' : 'literal',
    pattern: rule.pattern,
    replacement: rule.replacement ?? '',
    repeat: Boolean(rule.repeat),
  }
  if (roles.length) base.roles = roles
  return base
}

function roleSummary(roles?: string[]): string {
  const list = normalizeRoles(roles)
  if (!list.length) return '全部正文'
  return list.map(r => ROLES.find(o => o.id === r)?.label || r).join('/')
}

export function SanitizeRulesSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const [server, setServer] = useState<SanitizeServerState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const [on, setOn] = useState(false)
  const [toolDesc, setToolDesc] = useState(true)
  const [rules, setRules] = useState<SanitizeRule[]>([])
  const [scopeAll, setScopeAll] = useState(true)
  const [selectedProviders, setSelectedProviders] = useState<string[]>([])
  const [restoreDefault, setRestoreDefault] = useState(false)
  const [editor, setEditor] = useState<EditorState | null>(null)

  const applyState = useCallback((s: SanitizeServerState) => {
    setServer(s)
    setOn(s.sanitizeBlacklistFingerprints === true)
    setToolDesc(s.sanitizeToolDescriptions === true)
    setRules(Array.isArray(s.sanitizeFingerprintRules) ? s.sanitizeFingerprintRules.map(cleanRuleForSave) : [])
    const provs = Array.isArray(s.sanitizeFingerprintProviders) ? s.sanitizeFingerprintProviders : []
    setScopeAll(provs.length === 0)
    setSelectedProviders(provs)
    setRestoreDefault(false)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const s = await fetchSanitizeState()
      applyState(s)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [applyState])

  useEffect(() => { void load() }, [load])

  const openAdd = () => {
    const limit = server?.limits?.maxRules
    if (limit && rules.length >= limit) {
      store.toast(`规则最多 ${limit} 条`, 'danger')
      return
    }
    setEditor({
      index: null,
      rule: {
        id: `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        name: '',
        enabled: true,
        matchType: 'literal',
        pattern: '',
        replacement: '',
        repeat: false,
        roles: [],
      },
    })
  }

  const commitEditor = () => {
    if (!editor) return
    const r = cleanRuleForSave(editor.rule)
    if (!r.pattern.trim()) {
      store.toast('匹配内容不能为空', 'danger')
      return
    }
    if (r.matchType === 'regex') {
      try {
        // 仅做本地正则语法预检，后端还会用同一规则引擎校验
        void new RegExp(r.pattern)
      } catch {
        store.toast('正则表达式语法无效，请检查括号或转义', 'danger')
        return
      }
    }
    setRules(list => {
      if (editor.index === null) return [...list, r]
      return list.map((item, i) => (i === editor.index ? r : item))
    })
    setRestoreDefault(false)
    setEditor(null)
  }

  const save = async () => {
    if (busy || !server) return
    for (const r of rules) {
      if (!r.pattern.trim()) {
        store.toast('存在匹配内容为空的规则，请补全或删除', 'danger')
        return
      }
    }
    const patch: SanitizeSavePatch = {
      sanitizeBlacklistFingerprints: on,
      ...(typeof server.sanitizeToolDescriptions === 'boolean' ? { sanitizeToolDescriptions: toolDesc } : {}),
      sanitizeFingerprintProviders: scopeAll ? [] : selectedProviders,
      ...(restoreDefault ? { sanitizeFingerprintRules: null } : { sanitizeFingerprintRules: rules.map(cleanRuleForSave) }),
    }
    setBusy(true)
    try {
      const next = await saveSanitizeState(patch)
      applyState(next)
      store.toast(next.saved === false ? '已生效（写入数据库失败，重启可能丢失）' : '关键词替换设置已保存', next.saved === false ? 'info' : 'success')
    } catch (e) {
      store.toast(e instanceof Error ? e.message : '保存失败', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const providerOptions = server?.providerOptions || []
  const maxLen = {
    name: server?.limits?.maxNameChars || 200,
    pattern: server?.limits?.maxPatternChars || 2000,
    replacement: server?.limits?.maxReplacementChars || 2000,
  }

  return (
    <SheetShell
      embedded={embedded}
      title='关键词替换（指纹清洗）'
      onClose={onClose}
      footer={server ? (
        <SheetFooterButton
          busy={busy}
          label={`保存关键词替换设置（${restoreDefault ? '恢复默认词表' : `${rules.length} 条规则`}）`}
          onClick={() => void save()}
        />
      ) : undefined}
    >
      {server ? (
        <>
          <ListGroup>
            <ListItem
              icon='sliders'
              iconTone='violet'
              title='开启关键词替换'
              subtitle='按词表替换或删除发往上游请求中的指定文本（关闭时词表不执行）'
              trailing={<CommonSwitch checked={on} onChange={setOn} />}
            />
            {typeof server.sanitizeToolDescriptions === 'boolean' ? (
              <ListItem
                icon='sliders'
                iconTone='blue'
                title='同时处理工具描述'
                subtitle='连同工具的 description 字段一并执行关键词替换'
                trailing={<CommonSwitch checked={toolDesc} onChange={setToolDesc} />}
              />
            ) : null}
          </ListGroup>

          <SectionHeader title='应用提供商范围' />
          <CommonCard>
            <SegmentedControl
              value={scopeAll ? 'all' : 'selected'}
              options={[
                { id: 'all', label: '全部提供商' },
                { id: 'selected', label: `指定提供商 (${selectedProviders.length})` },
              ]}
              onChange={next => setScopeAll(next === 'all')}
              inCard
            />
            {!scopeAll ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {providerOptions.map(p => {
                  const selected = selectedProviders.includes(p.id)
                  return (
                    <button
                      key={p.id}
                      type='button'
                      className={`fc-filter-pill ${selected ? 'is-active' : ''}`}
                      onClick={() =>
                        setSelectedProviders(ids =>
                          selected ? ids.filter(id => id !== p.id) : [...ids, p.id],
                        )
                      }
                    >
                      {p.label || p.id}
                    </button>
                  )
                })}
              </div>
            ) : null}
            <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', marginTop: 8 }}>
              {scopeAll ? '当前对所有提供商生效（含之后新增的提供商）。' : '当前只对勾选的提供商生效。'}
            </div>
          </CommonCard>

          {editor ? (
            <>
              <SectionHeader title={editor.index === null ? '新增替换规则' : '编辑替换规则'} />
              <CommonCard>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <input
                    type='text'
                    className='fc-input'
                    value={editor.rule.name}
                    maxLength={maxLen.name}
                    placeholder='规则名称（如：清理自研客户端标记）'
                    onChange={e => setEditor({ ...editor, rule: { ...editor.rule, name: e.target.value } })}
                  />
                  <InlinePicker
                    value={editor.rule.matchType}
                    options={[
                      { value: 'literal', label: '字面匹配（精确查找文本）' },
                      { value: 'regex', label: '正则匹配（支持正则表达式）' },
                    ]}
                    title='匹配方式'
                    onSelect={next => setEditor({ ...editor, rule: { ...editor.rule, matchType: next as 'literal' | 'regex' } })}
                  />
                  <textarea
                    className='fc-input'
                    rows={2}
                    value={editor.rule.pattern}
                    maxLength={maxLen.pattern}
                    placeholder='要查找的文本或正则表达式（必填）'
                    style={{ fontFamily: 'var(--fc-font-mono, monospace)', fontSize: 13, resize: 'vertical' }}
                    onChange={e => setEditor({ ...editor, rule: { ...editor.rule, pattern: e.target.value } })}
                  />
                  <textarea
                    className='fc-input'
                    rows={2}
                    value={editor.rule.replacement}
                    maxLength={maxLen.replacement}
                    placeholder='替换为（留空表示直接删除匹配内容）'
                    style={{ fontFamily: 'var(--fc-font-mono, monospace)', fontSize: 13, resize: 'vertical' }}
                    onChange={e => setEditor({ ...editor, rule: { ...editor.rule, replacement: e.target.value } })}
                  />
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>作用消息角色（不选 = 全部正文）</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {ROLES.map(role => {
                      const current = normalizeRoles(editor.rule.roles)
                      const active = current.includes(role.id)
                      return (
                        <button
                          key={role.id}
                          type='button'
                          className={`fc-filter-pill ${active ? 'is-active' : ''}`}
                          onClick={() =>
                            setEditor({
                              ...editor,
                              rule: {
                                ...editor.rule,
                                roles: active ? current.filter(r => r !== role.id) : [...current, role.id],
                              },
                            })
                          }
                        >
                          {role.label}
                        </button>
                      )
                    })}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>同一次替换结果中重复应用</span>
                    <CommonSwitch checked={editor.rule.repeat} onChange={next => setEditor({ ...editor, rule: { ...editor.rule, repeat: next } })} />
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                    <button type='button' className='fc-btn is-tonal' style={{ flex: 1 }} onClick={() => setEditor(null)}>取消</button>
                    <button type='button' className='fc-btn is-primary' style={{ flex: 2 }} onClick={commitEditor}>确认规则</button>
                  </div>
                </div>
              </CommonCard>
            </>
          ) : null}

          <SectionHeader
            title={restoreDefault ? '当前词表：保存后恢复内置默认' : `自定义词表 (${rules.length})`}
            trailing={
              <div style={{ display: 'flex', gap: 12 }}>
                {server.customRules || restoreDefault ? (
                  <button
                    type='button'
                    className='rt-link-btn'
                    onClick={() => {
                      if (!restoreDefault && server.defaultRules) {
                        setRules(server.defaultRules.map(cleanRuleForSave))
                      }
                      setRestoreDefault(r => !r)
                    }}
                  >
                    {restoreDefault ? '取消恢复默认' : '恢复默认词表'}
                  </button>
                ) : null}
                <button type='button' className='rt-link-btn' onClick={openAdd}>+ 新增</button>
              </div>
            }
          />
          {rules.length === 0 ? (
            <ListGroup>
              <div style={{ padding: 16, fontSize: 12.5, color: 'var(--fc-text-tertiary)' }}>
                {restoreDefault ? '已选择恢复内置默认词表，点击底部「保存」后生效。' : '当前词表为空（将不执行任何替换）。点击右上「+ 新增」添加规则。'}
              </div>
            </ListGroup>
          ) : (
            <ListGroup>
              {rules.map((rule, index) => (
                <ListItem
                  key={rule.id || `${index}`}
                  icon='edit'
                  iconTone={rule.enabled ? 'violet' : 'blue'}
                  title={rule.name || rule.pattern}
                  subtitle={`${rule.matchType === 'regex' ? '正则' : '字面'}：${rule.pattern}${rule.replacement ? ` → ${rule.replacement}` : '（删除）'} · ${roleSummary(rule.roles)}`}
                  trailing={
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CommonSwitch
                        checked={rule.enabled}
                        onChange={next =>
                          setRules(list => list.map((r, i) => (i === index ? { ...r, enabled: next } : r)))
                        }
                      />
                      <button
                        type='button'
                        className='fc-btn is-sm is-tonal'
                        onClick={() => setEditor({ index, rule: { ...rule, roles: normalizeRoles(rule.roles) } })}
                      >
                        编辑
                      </button>
                      <button
                        type='button'
                        className='fc-btn is-sm is-tonal'
                        style={{ color: 'var(--fc-danger)' }}
                        onClick={() => setRules(list => list.filter((_, i) => i !== index))}
                      >
                        删
                      </button>
                    </div>
                  }
                />
              ))}
            </ListGroup>
          )}
          <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', padding: '4px 4px 12px', lineHeight: 1.5 }}>
            提示：词表修改先保存在本页草稿中，点击底部「保存关键词替换设置」后统一下发网关。
          </div>
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={() => void load()} />
      )}
    </SheetShell>
  )
}
