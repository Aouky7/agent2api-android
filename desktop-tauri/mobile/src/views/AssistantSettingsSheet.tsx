import { useEffect, useState } from 'react'
import { fetchAssistantConfig, saveAssistantConfig, type AssistantConfig } from '../core/api-extras'
import { store } from '../core/store'
import { BottomSheet, CommonCard, CommonSwitch, ListGroup, ListItem, SectionHeader, SegmentedControl } from '../ui/components'
import { InlinePicker } from './models/shared'

const APP_TOOLS: Array<{ id: string; label: string; desc: string }> = [
  { id: 'list_runtime_logs', label: '查询运行日志', desc: '读取网关运行事件摘要' },
  { id: 'list_request_logs', label: '查询请求日志', desc: '查询模型调用的状态码、耗时与错误' },
  { id: 'list_accounts', label: '获取账号列表', desc: '列出上游账号与启停状态' },
  { id: 'get_account_detail', label: '查询账号详情', desc: '查询单个账号的限流与并发配置' },
  { id: 'list_models', label: '查询模型列表', desc: '查看当前配置的模型目录' },
  { id: 'get_routing_queue', label: '查询路由队列', desc: '查看模型候选账号顺序与跳过原因' },
  { id: 'get_usage_report', label: '查询用量报表', desc: '查询请求量、成功率与 Token 统计' },
]

const WEB_ONLY_TOOLS: Array<{ id: string; label: string }> = [
  { id: 'read_attachment', label: '读取对话附件' },
  { id: 'list_account_balance', label: '查询账号余额' },
  { id: 'list_model_prices', label: '查询模型计价' },
  { id: 'test_model', label: '发起模型测试' },
  { id: 'set_model_enabled', label: '启用 / 禁用模型' },
  { id: 'set_model_mapping', label: '设置模型映射' },
  { id: 'set_model_capability', label: '修改模型能力' },
  { id: 'set_model_price', label: '调整模型价格' },
  { id: 'generate_images', label: '生成图片' },
  { id: 'edit_images', label: '编辑图片' },
  { id: 'set_provider_order', label: '调整提供商顺位' },
  { id: 'set_account_order', label: '调整账号优先级' },
  { id: 'set_account_enabled', label: '启用 / 禁用账号' },
  { id: 'import_account_file', label: '导入账号文件' },
]

export function AssistantSettingsSheet({
  onClose,
  modelOptions,
  onSaved,
}: {
  onClose: () => void
  modelOptions: string[]
  onSaved?: (cfg: AssistantConfig) => void
}) {
  const [cfg, setCfg] = useState<AssistantConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [reasoning, setReasoning] = useState('')
  const [mode, setMode] = useState<'confirm' | 'full'>('confirm')
  const [sysEnabled, setSysEnabled] = useState(true)
  const [sysPrompt, setSysPrompt] = useState('')
  const [tools, setTools] = useState<Record<string, boolean>>({})
  const [defModel, setDefModel] = useState('')

  useEffect(() => {
    let cancelled = false
    fetchAssistantConfig()
      .then(c => {
        if (cancelled) return
        setCfg(c)
        setReasoning(c.reasoning || '')
        setMode(c.mode === 'full' ? 'full' : 'confirm')
        setSysEnabled(c.systemPromptEnabled !== false)
        setSysPrompt(c.systemPrompt || '')
        setTools({ ...(c.tools || {}) })
        setDefModel(c.model || '')
      })
      .catch(err => {
        if (!cancelled) store.toast(err instanceof Error ? err.message : '读取助手设置失败', 'danger')
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const enabledCount = APP_TOOLS.filter(t => tools[t.id] !== false).length

  const setAppToolsAll = (value: boolean) => {
    setTools(prev => {
      const next = { ...prev }
      for (const t of APP_TOOLS) next[t.id] = value
      return next
    })
  }

  const save = async () => {
    if (saving || !cfg) return
    setSaving(true)
    try {
      const savedCfg = await saveAssistantConfig({
        model: defModel || null,
        reasoning: reasoning || null,
        mode,
        systemPromptEnabled: sysEnabled,
        systemPrompt: sysPrompt,
        tools,
      })
      onSaved?.(savedCfg)
      store.toast('助手设置已保存', 'success')
      onClose()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '保存失败', 'danger')
    } finally {
      setSaving(false)
    }
  }

  return (
    <BottomSheet
      open
      title='助手设置'
      onClose={onClose}
      footer={
        <button type='button' className='fc-btn is-primary' style={{ width: '100%' }} disabled={loading || saving} onClick={() => void save()}>
          {saving ? '保存中…' : '保存助手设置'}
        </button>
      }
    >
      {loading ? (
        <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--fc-text-secondary)' }}>正在读取助手设置…</div>
      ) : (
        <>
          <SectionHeader title='模型与思考档位' />
          <CommonCard>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>默认对话模型</div>
              <InlinePicker
                value={defModel}
                options={[
                  { value: '', label: '跟随当前选择 / 未指定' },
                  ...modelOptions.map(m => ({ value: m, label: m })),
                ]}
                title='选择默认对话模型'
                onSelect={setDefModel}
              />
              <div style={{ fontSize: 12.5, fontWeight: 600, marginTop: 4 }}>默认思考档位</div>
              <InlinePicker
                value={reasoning}
                options={[
                  { value: '', label: '不指定（跟随模型或映射默认）' },
                  { value: 'off', label: '关闭思考 (off)' },
                  { value: 'minimal', label: '极简 (minimal)' },
                  { value: 'low', label: '低 (low)' },
                  { value: 'medium', label: '中 (medium)' },
                  { value: 'high', label: '高 (high)' },
                  { value: 'xhigh', label: '极高 (xhigh)' },
                  { value: 'max', label: '最大 (max)' },
                ]}
                title='选择默认思考档位'
                onSelect={setReasoning}
              />
            </div>
          </CommonCard>

          <SectionHeader title='权限与系统提示词' />
          <ListGroup>
            <div style={{ padding: '10px 14px' }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>工具权限模式</div>
              <SegmentedControl
                value={mode}
                options={[
                  { id: 'confirm', label: '变更前确认' },
                  { id: 'full', label: '完全访问' },
                ]}
                onChange={next => setMode(next)}
                inCard
              />
              <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', marginTop: 6, lineHeight: 1.5 }}>
                App 对话目前只执行只读查询工具（不弹写确认）；此开关同时保存给完整 Web 助手的写工具确认流程使用。
              </div>
            </div>
            <ListItem
              icon='sliders'
              iconTone='blue'
              title='注入系统提示词'
              subtitle='关闭后对话不带网关内置助手指令'
              trailing={<CommonSwitch checked={sysEnabled} onChange={setSysEnabled} />}
            />
          </ListGroup>
          <CommonCard>
            <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>自定义系统提示词（留空使用网关默认提示词）</div>
            <textarea
              className='fc-input'
              rows={4}
              value={sysPrompt}
              placeholder='留空则使用内置助手提示词；也可写自己的角色设定或回答风格要求。'
              style={{ fontSize: 13, resize: 'vertical' }}
              onChange={e => setSysPrompt(e.target.value)}
            />
          </CommonCard>

          <SectionHeader
            title={`App 对话可用工具（只读，已启用 ${enabledCount}/7）`}
            trailing={
              <div style={{ display: 'flex', gap: 10 }}>
                <button type='button' className='rt-link-btn' onClick={() => setAppToolsAll(true)}>全选</button>
                <button type='button' className='rt-link-btn' onClick={() => setAppToolsAll(false)}>全不选</button>
              </div>
            }
          />
          <ListGroup>
            {APP_TOOLS.map(t => (
              <ListItem
                key={t.id}
                title={t.label}
                subtitle={t.desc}
                trailing={<CommonSwitch checked={tools[t.id] !== false} onChange={next => setTools(prev => ({ ...prev, [t.id]: next }))} />}
              />
            ))}
          </ListGroup>

          <SectionHeader title={`其它 Web 助手工具（${WEB_ONLY_TOOLS.length}）`} />
          <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', marginBottom: 6, lineHeight: 1.5 }}>
            以下改动配置、测试与图片类工具供完整 Web 管理面板的「AI 助手」使用；App 对话不会执行写操作，勾选状态会同步保留给 Web 助手。
          </div>
          <ListGroup>
            {WEB_ONLY_TOOLS.map(t => (
              <ListItem
                key={t.id}
                title={t.label}
                subtitle={t.id}
                trailing={<CommonSwitch checked={tools[t.id] !== false} onChange={next => setTools(prev => ({ ...prev, [t.id]: next }))} />}
              />
            ))}
          </ListGroup>
        </>
      )}
    </BottomSheet>
  )
}
