import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  fetchCompactRoutes,
  fetchRoutingReplays,
  fetchTitleRoutes,
  fetchVisionCompat,
  requestRewrite,
  saveCompactRoutes,
  saveTitleRoutes,
  saveVisionCompat,
  type CompactConfig,
  type CompactRoute,
  type CompactView,
  type ReplayRow,
  type TitleConfig,
  type TitleRule,
  type TitleView,
  type VisionConfig,
  type VisionModelRef,
  type VisionRuleItem,
  type VisionTarget,
  type VisionView,
} from '../../core/api-routing-config'
import { ApiError } from '../../core/client'
import { providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store, useStore } from '../../core/store'
import {
  CommonCard,
  CommonSwitch,
  EmptyBlock,
  SectionHeader,
  TonalChip,
} from '../../ui/components'
import { AppModal, ConfirmSheet } from '../models/shared'
import {
  DraftSaveBar,
  MultiSelectModal,
  OptionField,
  OrderButtons,
} from './shared'

type SpecialKind = 'compact' | 'title' | 'vision'
type PanelProps = { onOpenReplay?: (model?: string) => void; onDirtyChange?: (dirty: boolean) => void }
type VisionPublicModel = NonNullable<VisionView['publicModels']>[number]

const TITLE_MAX_RULES = 32
const TITLE_MAX_CLIENTS = 32
const GLOBAL_RULE_NOTE = '规则全局生效，不受原路由池限制；指定模型按自己的路由选账号，网关 Key 权限仍然生效。'
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/

/** 与后端 `model_key` 同口径：去首尾空格 + 小写。 */
const modelKey = (model: string) => model.trim().toLowerCase()

function useDirtyChangeReport(dirty: boolean, onDirtyChange?: (dirty: boolean) => void) {
  const callbackRef = useRef(onDirtyChange)
  callbackRef.current = onDirtyChange
  useEffect(() => {
    callbackRef.current?.(dirty)
  }, [dirty])
}

const clone = <T,>(value: T): T => structuredClone(value)

function errorMessage(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure)
}

function isConflictError(failure: unknown, message: string): boolean {
  if (failure instanceof ApiError && failure.status === 409) return true
  return /(409|其他位置修改|已在别处|重新读取后再)/.test(message)
}

function validName(value: string): boolean {
  return Boolean(value) && value.trim() === value && value.length <= 256 && !CONTROL_RE.test(value)
}

/* ═══════════════════ 最近命中（三块共用） ═══════════════════ */

const HITS_WINDOW = 50
const HITS_SHOWN = 6
const HITS_REFRESH_MS = 15000

function SpecialHitsCard({ kind, onOpenReplay }: { kind: SpecialKind; onOpenReplay?: (model?: string) => void }) {
  const [rows, setRows] = useState<ReplayRow[]>([])
  const [available, setAvailable] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const seqRef = useRef(0)

  const load = useCallback(async (initial = false) => {
    const token = ++seqRef.current
    if (initial) setLoading(true)
    try {
      const result = await fetchRoutingReplays({ offset: 0, limit: HITS_WINDOW, includeCount: 0 })
      if (token !== seqRef.current) return
      if (result.available === false) {
        setAvailable(false)
        setRows([])
        setError('')
      } else {
        setAvailable(true)
        setRows((result.entries || []).filter((row): row is ReplayRow => Boolean(row) && !('latest' in row)))
        setError('')
      }
    } catch (failure) {
      if (token === seqRef.current) setError(errorMessage(failure))
    } finally {
      if (token === seqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(true)
    const timer = setInterval(() => {
      if (!document.hidden) void load(false)
    }, HITS_REFRESH_MS)
    const onVisible = () => {
      if (!document.hidden) void load(false)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      seqRef.current++
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  const hits = rows
    .map(row => ({ row, rewrite: requestRewrite(row) }))
    .filter((item): item is { row: ReplayRow; rewrite: NonNullable<ReturnType<typeof requestRewrite>> } =>
      item.rewrite?.kind === kind)
    .slice(0, HITS_SHOWN)

  return (
    <CommonCard>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>{t('最近命中')}</span>
          <TonalChip>{t('{n} 条', { n: hits.length })}</TonalChip>
        </div>
        {onOpenReplay ? (
          <button type='button' className='rt-link-btn' onClick={() => onOpenReplay(undefined)}>
            {t('查看回放')}
          </button>
        ) : null}
      </div>
      {!available ? (
        <div className='rt-hint-warn'>{t('请求记录数据库不可用')}</div>
      ) : hits.length === 0 ? (
        <div className='rt-hint'>{loading ? t('读取中…') : t('最近没有命中记录')}</div>
      ) : (
        hits.map(({ row, rewrite }) => (
          <div
            key={`${row.id}:${row.ts}`}
            style={{ padding: '8px 0', borderTop: '1px solid var(--fc-divider)' }}
          >
            <div className='rt-rule-flow' style={{ fontSize: 12.5 }}>
              <span className='rt-ellipsis' style={{ maxWidth: '44%' }}>{rewrite.from}</span>
              <span style={{ color: 'var(--fc-text-tertiary)' }}>→</span>
              <span className='rt-ellipsis' style={{ maxWidth: '48%', color: 'var(--fc-primary)' }}>{rewrite.to}</span>
            </div>
            <div className='rt-rule-meta' style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span className='rt-ellipsis' style={{ minWidth: 0 }}>
                {new Date(row.ts).toLocaleTimeString()} · {row.accountName || row.providerLabel || '—'}
              </span>
              <span style={{ flexShrink: 0, color: row.status >= 200 && row.status < 300 ? 'var(--fc-success)' : 'var(--fc-warning)' }}>
                {row.status}
              </span>
            </div>
          </div>
        ))
      )}
      {error ? (
        <div className='rt-error-box'>
          <div>{error}</div>
          <button type='button' className='rt-link-btn' style={{ marginTop: 4 }} onClick={() => void load(true)}>
            {t('重试')}
          </button>
        </div>
      ) : null}
    </CommonCard>
  )
}

/* ═══════════════════ 通用草稿状态容器 ═══════════════════ */

function useSpecialDraft<C, V extends { config: C; revision: string }>(
  fetcher: (signal?: AbortSignal) => Promise<V>,
  saver: (payload: { config: C; revision: string }) => Promise<V>,
  buildClean: (draft: C) => C,
) {
  const { server } = useStore()
  const [view, setView] = useState<V | null>(null)
  const [draft, setDraft] = useState<C | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [reloadConfirm, setReloadConfirm] = useState(false)
  const seqRef = useRef(0)

  const adopt = useCallback((next: V) => {
    setView(next)
    setDraft(clone(next.config))
  }, [])

  const load = useCallback(async (signal?: AbortSignal) => {
    const token = ++seqRef.current
    setLoading(true)
    setError('')
    setConflict(false)
    try {
      const next = await fetcher(signal)
      if (signal?.aborted || token !== seqRef.current) return
      adopt(next)
    } catch (failure) {
      if (signal?.aborted || token !== seqRef.current) return
      setError(errorMessage(failure))
    } finally {
      if (!signal?.aborted && token === seqRef.current) setLoading(false)
    }
  }, [fetcher, adopt])

  useEffect(() => {
    const ac = new AbortController()
    void load(ac.signal)
    return () => ac.abort()
  }, [load, server?.base])

  const dirty = Boolean(view && draft && JSON.stringify(view.config) !== JSON.stringify(draft))

  const update = useCallback((mutate: (current: C) => C) => {
    setDraft(current => (current === null ? current : mutate(current)))
    setError('')
    setConflict(false)
  }, [])

  const save = async (validate?: (draft: C) => string) => {
    if (!view || !draft || saving) return
    const invalid = validate?.(draft)
    if (invalid) {
      setError(invalid)
      store.toast(invalid, 'danger')
      return
    }
    setSaving(true)
    setError('')
    setConflict(false)
    try {
      const next = await saver({ config: buildClean(draft), revision: view.revision })
      adopt(next)
      store.toast(t('已保存，下一个请求生效'), 'success')
    } catch (failure) {
      const msg = errorMessage(failure)
      const conflictNow = isConflictError(failure, msg)
      setConflict(conflictNow)
      setError(msg)
      // 保存失败（含 409 修订号冲突）保留本地草稿，由用户决定是否重读。
      store.toast(msg, 'danger')
    } finally {
      setSaving(false)
    }
  }

  const requestReload = useCallback(() => {
    if (dirty) setReloadConfirm(true)
    else void load()
  }, [dirty, load])

  const reloadNow = useCallback(async () => {
    await load()
  }, [load])

  const discard = () => {
    if (view) {
      setDraft(clone(view.config))
      setError('')
      setConflict(false)
    }
  }

  const overlays = reloadConfirm ? (
    <ConfirmSheet
      title={t('重新读取配置')}
      message={t('重新读取会丢弃当前未保存的修改，并以服务端最新配置覆盖，确定继续吗？')}
      confirmLabel={t('重新读取')}
      danger
      onClose={() => setReloadConfirm(false)}
      onConfirm={async () => {
        setReloadConfirm(false)
        await load()
      }}
    />
  ) : null

  return {
    view, draft, loading, saving, error, conflict, dirty,
    update, save, requestReload, reloadNow, discard, overlays,
  }
}

/* ═══════════════════ 通用小组件 ═══════════════════ */

function PanelShell({
  title,
  lede,
  enabled,
  onEnabled,
  enabledLabel,
  busy,
}: {
  title: string
  lede: string
  enabled: boolean
  onEnabled: (next: boolean) => void
  enabledLabel?: string
  busy?: boolean
}) {
  return (
    <CommonCard>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
          <div className='rt-hint' style={{ marginTop: 4 }}>{lede}</div>
        </div>
        <CommonSwitch checked={enabled} disabled={busy} onChange={onEnabled} />
      </div>
      <div style={{ marginTop: 10, fontSize: 13, fontWeight: 600, color: enabled ? 'var(--fc-primary)' : 'var(--fc-text-secondary)' }}>
        {enabledLabel || (enabled ? t('已启用') : t('已关闭'))}
      </div>
      <div className='rt-hint' style={{ marginTop: 6 }}>{t(GLOBAL_RULE_NOTE)}</div>
    </CommonCard>
  )
}

function SwitchLine({ label, hint, checked, disabled, onChange }: {
  label: string
  hint?: string
  checked: boolean
  disabled?: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div className='rt-field' style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--fc-text)' }}>{label}</span>
        <CommonSwitch checked={checked} disabled={disabled} onChange={onChange} />
      </div>
      {hint ? <div className='rt-hint'>{hint}</div> : null}
    </div>
  )
}

function DialogFooterButtons({ onClose, onSave, onDelete }: {
  onClose: () => void
  onSave: () => void
  onDelete?: () => void
}) {
  return (
    <div style={{ display: 'flex', gap: 8, width: '100%', alignItems: 'center' }}>
      {onDelete ? (
        <button type='button' className='fc-btn is-danger' onClick={onDelete}>
          {t('删除')}
        </button>
      ) : null}
      <button type='button' className='fc-btn' style={{ flex: 1 }} onClick={onClose}>
        {t('取消')}
      </button>
      <button type='button' className='fc-btn is-primary' style={{ flex: 1.4 }} onClick={onSave}>
        {t('保存规则')}
      </button>
    </div>
  )
}

type ModelChoice = { id: string; name?: string; providerLabel?: string; provider?: string; kind?: string }

function buildModelOptions(models: ModelChoice[], excludeModel?: string, keepValue?: string) {
  const map = new Map<string, ModelChoice>()
  for (const model of models) map.set(modelKey(model.id), model)
  const excludeKey = excludeModel ? modelKey(excludeModel) : ''
  const out: Array<{ value: string; label: string; subtitle?: string }> = []
  for (const [key, model] of map) {
    if (excludeKey && key === excludeKey && key !== modelKey(keepValue || '')) continue
    const prov = model.providerLabel || (model.provider ? providerDisplayName(model.provider) : '')
    const namePart = model.name && modelKey(model.name) !== key ? model.name : ''
    out.push({ value: model.id, label: model.id, subtitle: [namePart, prov].filter(Boolean).join(' · ') || undefined })
  }
  if (keepValue && !out.some(item => modelKey(item.value) === modelKey(keepValue))) {
    out.push({ value: keepValue, label: keepValue, subtitle: t('当前模型不在可用列表中') })
  }
  return out
}

function ErrorBlock({ message, conflict, onReload }: { message: string; conflict?: boolean; onReload: () => void }) {
  if (!message) return null
  return (
    <div className='rt-error-box' role='alert'>
      <div>{message}</div>
      {conflict ? (
        <button type='button' className='rt-link-btn' style={{ marginTop: 6 }} onClick={onReload}>
          {t('重新读取（会丢弃当前修改）')}
        </button>
      ) : null}
    </div>
  )
}

/* ═══════════════════ 1. 压缩上下文 ═══════════════════ */

function cleanCompactConfig(draft: CompactConfig): CompactConfig {
  return {
    enabled: Boolean(draft.enabled),
    rules: (draft.rules || []).map(rule => ({
      client: String(rule.client || ''),
      source: String(rule.source || ''),
      target: String(rule.target || ''),
      enabled: Boolean(rule.enabled),
    })),
  }
}

function compactRuleError(rule: CompactRoute, allRules: CompactRoute[], selfIndex: number): string {
  if (!rule.client.trim()) return t('请选择触发客户端')
  if (!validName(rule.source)) return t('来源模型不能为空、首尾无空格且不超过 256 个字符')
  if (!validName(rule.target)) return t('压缩模型不能为空、首尾无空格且不超过 256 个字符')
  if (modelKey(rule.source) === modelKey(rule.target)) return t('来源模型和压缩模型不能相同')
  const duplicated = allRules.some((other, index) =>
    index !== selfIndex && other.client === rule.client && modelKey(other.source) === modelKey(rule.source))
  if (duplicated) return t('同一客户端的来源模型不能重复：{model}', { model: rule.source })
  return ''
}

function compactConfigError(config: CompactConfig, maxRules: number): string {
  if (maxRules > 0 && config.rules.length > maxRules) return t('规则最多 {n} 条。', { n: maxRules })
  for (let i = 0; i < config.rules.length; i++) {
    const invalid = compactRuleError(config.rules[i], config.rules, i)
    if (invalid) return t('第 {n} 条规则：{msg}', { n: i + 1, msg: invalid })
  }
  return ''
}

function CompactRuleDialog({
  initial,
  index,
  rules,
  view,
  onClose,
  onSave,
  onDelete,
}: {
  initial: CompactRoute
  index: number
  rules: CompactRoute[]
  view: CompactView
  onClose: () => void
  onSave: (rule: CompactRoute) => void
  onDelete?: () => void
}) {
  const [draft, setDraft] = useState<CompactRoute>(() => clone(initial))
  const [localError, setLocalError] = useState('')
  const models = view.models || []
  const clients = view.clients || []

  const submit = () => {
    const invalid = compactRuleError(draft, rules, index)
    if (invalid) {
      setLocalError(invalid)
      store.toast(invalid, 'danger')
      return
    }
    onSave({ client: draft.client, source: draft.source.trim(), target: draft.target.trim(), enabled: draft.enabled })
  }

  return (
    <AppModal
      title={index < 0 ? t('添加规则') : t('编辑规则')}
      onClose={onClose}
      footer={<DialogFooterButtons onClose={onClose} onSave={submit} onDelete={onDelete} />}
    >
      <div className='rt-hint' style={{ marginBottom: 12 }}>
        {t('命中这条规则的压缩请求会改用「压缩模型」重发一次；改写之后按新模型自己的路由挑账号。')}
      </div>
      <SwitchLine label={t('启用规则')} checked={draft.enabled} onChange={enabled => setDraft(prev => ({ ...prev, enabled }))} />
      <OptionField
        label={t('触发客户端')}
        title={t('触发客户端')}
        value={draft.client}
        options={clients.map(client => ({ value: client.id, label: client.label }))}
        onChange={client => setDraft(prev => ({ ...prev, client }))}
      />
      <OptionField
        label={t('原模型')}
        title={t('原模型')}
        value={draft.source}
        options={buildModelOptions(models, draft.target, draft.source)}
        onChange={source => setDraft(prev => ({ ...prev, source }))}
      />
      <OptionField
        label={t('压缩模型')}
        title={t('压缩模型')}
        value={draft.target}
        options={buildModelOptions(models, draft.source, draft.target)}
        onChange={target => setDraft(prev => ({ ...prev, target }))}
      />
      {localError ? <div className='rt-error-box'>{localError}</div> : null}
    </AppModal>
  )
}

export function CompactRoutesPanel({ onOpenReplay, onDirtyChange }: PanelProps) {
  const ed = useSpecialDraft<CompactConfig, CompactView>(fetchCompactRoutes, saveCompactRoutes, cleanCompactConfig)
  useDirtyChangeReport(ed.dirty, onDirtyChange)
  const [editing, setEditing] = useState<{ rule: CompactRoute; index: number } | null>(null)
  const [deletingIndex, setDeletingIndex] = useState<number | null>(null)

  const view = ed.view
  const draft = ed.draft
  const models = view?.models || []
  const clients = view?.clients || []
  const maxRules = view?.maxRules || 0
  const rules = draft?.rules || []
  const full = maxRules > 0 && rules.length >= maxRules
  const clientLabel = (id: string) => clients.find(client => client.id === id)?.label || id

  return (
    <div>
      {ed.loading && !draft ? (
        <EmptyBlock icon='clock' title={t('正在加载压缩路由配置…')} />
      ) : !view || !draft ? (
        <EmptyBlock
          icon='alert'
          title={t('读取压缩路由配置失败')}
          description={ed.error}
          action={<button type='button' className='fc-btn is-primary is-sm' onClick={ed.requestReload}>{t('重试')}</button>}
        />
      ) : (
        <>
          <PanelShell
            title={t('压缩上下文')}
            lede={t('命中下面规则的上下文压缩请求，会改用指定的模型压缩一次；账号仍按新模型自己的路由挑。')}
            enabled={draft.enabled}
            busy={ed.saving}
            onEnabled={next => ed.update(current => ({ ...current, enabled: next }))}
          />

          <div style={{ marginTop: 12 }}>
            <SectionHeader
              title={`${t('规则')} · ${rules.length}`}
              trailing={
                <button
                  type='button'
                  className='fc-btn is-primary is-sm'
                  disabled={ed.saving || full || !models.length}
                  onClick={() => setEditing({
                    rule: { client: clients[0]?.id || '', source: '', target: '', enabled: true },
                    index: -1,
                  })}
                >
                  {t('+ 添加规则')}
                </button>
              }
            />
            {rules.length === 0 ? (
              <CommonCard><div className='rt-hint'>{t('还没有规则。压缩请求会按原模型照常转发。')}</div></CommonCard>
            ) : rules.map((rule, index) => (
              <div key={index} className='rt-rule-card' style={{ opacity: rule.enabled ? 1 : 0.75 }}>
                <div className='rt-rule-head'>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>{t('{client} 的压缩请求', { client: clientLabel(rule.client) })}</div>
                    <div className='rt-rule-flow' style={{ marginTop: 6 }}>
                      <span className='rt-mono'>{rule.source || t('还没选原模型')}</span>
                      <span style={{ color: 'var(--fc-text-tertiary)' }}>→</span>
                      <span className='rt-mono' style={{ color: 'var(--fc-primary)' }}>{rule.target || t('还没选压缩模型')}</span>
                    </div>
                  </div>
                  <CommonSwitch
                    checked={rule.enabled}
                    disabled={ed.saving}
                    onChange={next => ed.update(current => ({
                      ...current,
                      rules: current.rules.map((item, at) => (at === index ? { ...item, enabled: next } : item)),
                    }))}
                  />
                </div>
                <div className='rt-chip-row'>
                  <TonalChip tone='primary'>{clientLabel(rule.client)}</TonalChip>
                  {rule.enabled ? <TonalChip tone='success'>{t('已启用')}</TonalChip> : <TonalChip>{t('已停用')}</TonalChip>}
                </div>
                <div className='rt-rule-actions' style={{ flexWrap: 'wrap' }}>
                  <button type='button' className='fc-btn is-tonal is-sm' onClick={() => setEditing({ rule: clone(rule), index })}>
                    {t('编辑')}
                  </button>
                  <button
                    type='button'
                    className='fc-btn is-sm'
                    onClick={() => ed.update(current => ({
                      ...current,
                      rules: current.rules.map((item, at) => (at === index ? { ...item, enabled: !item.enabled } : item)),
                    }))}
                  >
                    {rule.enabled ? t('停用') : t('启用')}
                  </button>
                  <button type='button' className='fc-btn is-danger is-sm' onClick={() => setDeletingIndex(index)}>
                    {t('删除')}
                  </button>
                </div>
              </div>
            ))}
            {!models.length ? <div className='rt-hint-warn'>{t('没有可选的对话模型，请先启用模型和对应账号。')}</div> : null}
            {full ? <div className='rt-hint-warn'>{t('规则最多 {n} 条。', { n: maxRules })}</div> : null}
          </div>

          <ErrorBlock message={ed.error} conflict={ed.conflict} onReload={ed.requestReload} />
          <DraftSaveBar
            dirty={ed.dirty}
            saving={ed.saving}
            onSave={() => void ed.save(config => compactConfigError(config, maxRules))}
            onDiscard={ed.discard}
            onReload={ed.requestReload}
          />
        </>
      )}
      <div style={{ marginTop: 12 }}>
        <SpecialHitsCard kind='compact' onOpenReplay={onOpenReplay} />
      </div>

      {editing && view ? (
        <CompactRuleDialog
          key={editing.index}
          initial={editing.rule}
          index={editing.index}
          rules={rules}
          view={view}
          onClose={() => setEditing(null)}
          onSave={rule => {
            ed.update(current => ({
              ...current,
              rules: editing.index < 0
                ? [...current.rules, rule]
                : current.rules.map((item, at) => (at === editing.index ? rule : item)),
            }))
            setEditing(null)
          }}
          onDelete={editing.index < 0 ? undefined : () => {
            const target = editing.index
            setEditing(null)
            setDeletingIndex(target)
          }}
        />
      ) : null}

      {deletingIndex !== null && draft?.rules[deletingIndex] ? (
        <ConfirmSheet
          title={t('删除规则')}
          message={t('确定删除「{client} · {source} → {target}」这条规则吗？删除后需点击底部保存才会生效。', {
            client: clientLabel(draft.rules[deletingIndex].client),
            source: draft.rules[deletingIndex].source,
            target: draft.rules[deletingIndex].target,
          })}
          confirmLabel={t('删除')}
          danger
          onClose={() => setDeletingIndex(null)}
          onConfirm={() => {
            const target = deletingIndex
            ed.update(current => ({ ...current, rules: current.rules.filter((_, at) => at !== target) }))
            setDeletingIndex(null)
          }}
        />
      ) : null}
      {ed.overlays}
    </div>
  )
}

/* ═══════════════════ 2. 标题生成 ═══════════════════ */

function cleanTitleConfig(draft: TitleConfig): TitleConfig {
  return {
    enabled: Boolean(draft.enabled),
    rules: (draft.rules || []).map(rule => ({
      enabled: Boolean(rule.enabled),
      clients: [...new Set(rule.clients || [])],
      model: String(rule.model || '').trim(),
      fallback: rule.fallback === 'error' ? 'error' : 'original',
    })),
  }
}

function titleRuleError(rule: TitleRule, globalEnabled: boolean): string {
  const live = globalEnabled && rule.enabled
  if (rule.clients.length > TITLE_MAX_CLIENTS) return t('每条规则最多选择 {n} 个客户端', { n: TITLE_MAX_CLIENTS })
  if (live && rule.clients.length === 0) return t('请先选择识别客户端')
  if (rule.model.trim()) {
    if (!validName(rule.model)) return t('标题模型 ID 不能超过 256 个字符、不能含控制字符或首尾空格')
  } else if (live) {
    return t('请先选择标题模型')
  }
  return ''
}

function titleConfigError(config: TitleConfig): string {
  if (config.rules.length > TITLE_MAX_RULES) return t('标题生成路由最多支持 {n} 条规则', { n: TITLE_MAX_RULES })
  for (let i = 0; i < config.rules.length; i++) {
    const invalid = titleRuleError(config.rules[i], config.enabled)
    if (invalid) return t('第 {n} 条规则：{msg}', { n: i + 1, msg: invalid })
  }
  return ''
}

function TitleRuleDialog({
  initial,
  index,
  globalEnabled,
  view,
  onClose,
  onSave,
  onDelete,
}: {
  initial: TitleRule
  index: number
  globalEnabled: boolean
  view: TitleView
  onClose: () => void
  onSave: (rule: TitleRule) => void
  onDelete?: () => void
}) {
  const [draft, setDraft] = useState<TitleRule>(() => clone(initial))
  const [localError, setLocalError] = useState('')
  const [clientsModalOpen, setClientsModalOpen] = useState(false)
  const models = view.models || []
  const clients = view.clients || []
  const clientLabel = (id: string) => clients.find(client => client.id === id)?.label || id

  const submit = () => {
    const invalid = titleRuleError(draft, globalEnabled)
    if (invalid) {
      setLocalError(invalid)
      store.toast(invalid, 'danger')
      return
    }
    onSave({
      enabled: draft.enabled,
      clients: [...new Set(draft.clients)],
      model: draft.model.trim(),
      fallback: draft.fallback === 'error' ? 'error' : 'original',
    })
  }

  const selectedLabels = draft.clients.map(clientLabel)

  return (
    <AppModal
      title={index < 0 ? t('添加规则') : t('编辑规则')}
      onClose={onClose}
      footer={<DialogFooterButtons onClose={onClose} onSave={submit} onDelete={onDelete} />}
    >
      <div className='rt-hint' style={{ marginBottom: 12 }}>
        {t('这条规则只改写被识别为标题生成的小请求，普通对话不受影响。')}
      </div>
      <SwitchLine label={t('启用规则')} checked={draft.enabled} onChange={enabled => setDraft(prev => ({ ...prev, enabled }))} />
      <div className='rt-field'>
        <div className='rt-field-label'>{t('识别客户端')}</div>
        <button type='button' className='fc-btn is-tonal' style={{ width: '100%', justifyContent: 'space-between' }} onClick={() => setClientsModalOpen(true)}>
          <span className='rt-ellipsis'>
            {selectedLabels.length ? selectedLabels.join('、') : t('选择一个或多个客户端')}
          </span>
          <span style={{ fontSize: 12, opacity: 0.75 }}>{t('已选 {n}', { n: draft.clients.length })}</span>
        </button>
        {selectedLabels.length ? (
          <div className='rt-chip-row'>
            {selectedLabels.map((label, at) => <TonalChip key={`${draft.clients[at]}`}>{label}</TonalChip>)}
          </div>
        ) : null}
      </div>
      <OptionField
        label={t('标题模型')}
        title={t('标题模型')}
        value={draft.model}
        options={buildModelOptions(models, undefined, draft.model)}
        onChange={model => setDraft(prev => ({ ...prev, model }))}
      />
      <OptionField
        label={t('标题模型失败时')}
        title={t('标题模型失败时')}
        value={draft.fallback}
        options={[
          { value: 'original', label: t('退回原模型'), subtitle: t('失败时退回客户端原模型重试一次') },
          { value: 'error', label: t('直接报错'), subtitle: t('失败时不退回原模型，直接向客户端报错') },
        ]}
        onChange={next => setDraft(prev => ({ ...prev, fallback: next as TitleRule['fallback'] }))}
      />
      {localError ? <div className='rt-error-box'>{localError}</div> : null}

      {clientsModalOpen ? (
        <MultiSelectModal
          open={clientsModalOpen}
          title={t('识别客户端')}
          items={clients.map(client => ({
            key: client.id,
            label: client.label,
            subtitle: client.supported ? undefined : t('当前客户端版本暂不支持识别'),
            badge: client.supported ? undefined : t('不命中'),
            disabled: !client.supported,
          }))}
          selected={draft.clients}
          max={TITLE_MAX_CLIENTS}
          onClose={() => setClientsModalOpen(false)}
          onConfirm={next => {
            setDraft(prev => ({ ...prev, clients: next }))
            setClientsModalOpen(false)
          }}
        />
      ) : null}
    </AppModal>
  )
}

export function TitleRoutesPanel({ onOpenReplay, onDirtyChange }: PanelProps) {
  const ed = useSpecialDraft<TitleConfig, TitleView>(fetchTitleRoutes, saveTitleRoutes, cleanTitleConfig)
  useDirtyChangeReport(ed.dirty, onDirtyChange)
  const [editing, setEditing] = useState<{ rule: TitleRule; index: number } | null>(null)
  const [deletingIndex, setDeletingIndex] = useState<number | null>(null)

  const view = ed.view
  const draft = ed.draft
  const models = view?.models || []
  const clients = view?.clients || []
  const rules = draft?.rules || []
  const clientLabel = (id: string) => clients.find(client => client.id === id)?.label || id

  const move = (index: number, delta: number) => {
    ed.update(current => ({ ...current, rules: moveList(current.rules, index, delta) }))
  }

  return (
    <div>
      {ed.loading && !draft ? (
        <EmptyBlock icon='clock' title={t('正在加载标题生成路由…')} />
      ) : !view || !draft ? (
        <EmptyBlock
          icon='alert'
          title={t('读取标题生成路由失败')}
          description={ed.error}
          action={<button type='button' className='fc-btn is-primary is-sm' onClick={ed.requestReload}>{t('重试')}</button>}
        />
      ) : (
        <>
          <PanelShell
            title={t('标题生成')}
            lede={t('只改写被识别为标题生成的小请求，普通对话不受影响。')}
            enabled={draft.enabled}
            busy={ed.saving}
            onEnabled={next => ed.update(current => ({ ...current, enabled: next }))}
          />

          <div style={{ marginTop: 12 }}>
            <SectionHeader
              title={`${t('规则')} · ${rules.length}`}
              trailing={
                <button
                  type='button'
                  className='fc-btn is-primary is-sm'
                  disabled={ed.saving || rules.length >= TITLE_MAX_RULES || !models.length}
                  onClick={() => setEditing({
                    rule: { enabled: true, clients: [], model: '', fallback: 'original' },
                    index: -1,
                  })}
                >
                  {t('+ 添加规则')}
                </button>
              }
            />
            <div className='rt-hint' style={{ marginBottom: 8 }}>
              {t('顺序即优先级：按列表顺序匹配，第一条命中的规则生效。')}
            </div>
            {rules.length === 0 ? (
              <CommonCard><div className='rt-hint'>{t('还没有规则。标题请求会照常交给原模型。')}</div></CommonCard>
            ) : rules.map((rule, index) => {
              const clientsText = rule.clients.length ? rule.clients.map(clientLabel).join('、') : t('未选择客户端')
              return (
                <div key={index} className='rt-rule-card' style={{ opacity: rule.enabled ? 1 : 0.75 }}>
                  <div className='rt-rule-head'>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <TonalChip tone='primary'>#{index + 1}</TonalChip>
                        <span>{t('{clients} 的标题请求', { clients: clientsText })}</span>
                      </div>
                      <div className='rt-rule-flow' style={{ marginTop: 6 }}>
                        <span>{t('改用')}</span>
                        <span className='rt-mono' style={{ color: 'var(--fc-primary)' }}>{rule.model || t('还没选标题模型')}</span>
                      </div>
                    </div>
                    <CommonSwitch
                      checked={rule.enabled}
                      disabled={ed.saving}
                      onChange={next => ed.update(current => ({
                        ...current,
                        rules: current.rules.map((item, at) => (at === index ? { ...item, enabled: next } : item)),
                      }))}
                    />
                  </div>
                  <div className='rt-rule-meta'>
                    {rule.fallback === 'original'
                      ? t('失败策略：退回原模型（标题模型失败时退回客户端原模型重试）')
                      : t('失败策略：直接报错（不改用原模型）')}
                  </div>
                  <div className='rt-chip-row'>
                    {rule.clients.map(clientId => (
                      <TonalChip key={clientId}>{clientLabel(clientId)}</TonalChip>
                    ))}
                    {rule.enabled ? <TonalChip tone='success'>{t('已启用')}</TonalChip> : <TonalChip>{t('已停用')}</TonalChip>}
                  </div>
                  <div className='rt-rule-actions' style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                    <OrderButtons index={index} total={rules.length} disabled={ed.saving} onMove={delta => move(index, delta)} />
                    <button type='button' className='fc-btn is-tonal is-sm' onClick={() => setEditing({ rule: clone(rule), index })}>
                      {t('编辑')}
                    </button>
                    <button type='button' className='fc-btn is-danger is-sm' onClick={() => setDeletingIndex(index)}>
                      {t('删除')}
                    </button>
                  </div>
                </div>
              )
            })}
            {!models.length ? <div className='rt-hint-warn'>{t('没有可选的对话模型，请先启用模型和对应账号。')}</div> : null}
            {rules.length >= TITLE_MAX_RULES ? <div className='rt-hint-warn'>{t('标题生成路由最多支持 {n} 条规则', { n: TITLE_MAX_RULES })}</div> : null}
          </div>

          <ErrorBlock message={ed.error} conflict={ed.conflict} onReload={ed.requestReload} />
          <DraftSaveBar
            dirty={ed.dirty}
            saving={ed.saving}
            onSave={() => void ed.save(titleConfigError)}
            onDiscard={ed.discard}
            onReload={ed.requestReload}
          />
        </>
      )}
      <div style={{ marginTop: 12 }}>
        <SpecialHitsCard kind='title' onOpenReplay={onOpenReplay} />
      </div>

      {editing && view ? (
        <TitleRuleDialog
          key={editing.index}
          initial={editing.rule}
          index={editing.index}
          globalEnabled={draft?.enabled ?? true}
          view={view}
          onClose={() => setEditing(null)}
          onSave={rule => {
            ed.update(current => ({
              ...current,
              rules: editing.index < 0
                ? [...current.rules, rule]
                : current.rules.map((item, at) => (at === editing.index ? rule : item)),
            }))
            setEditing(null)
          }}
          onDelete={editing.index < 0 ? undefined : () => {
            const target = editing.index
            setEditing(null)
            setDeletingIndex(target)
          }}
        />
      ) : null}

      {deletingIndex !== null && draft?.rules[deletingIndex] ? (
        <ConfirmSheet
          title={t('删除规则')}
          message={t('确定删除第 {n} 条标题规则（{clients}）吗？删除后需点击底部保存才会生效。', {
            n: deletingIndex + 1,
            clients: draft.rules[deletingIndex].clients.map(clientLabel).join('、') || t('未选择客户端'),
          })}
          confirmLabel={t('删除')}
          danger
          onClose={() => setDeletingIndex(null)}
          onConfirm={() => {
            const target = deletingIndex
            ed.update(current => ({ ...current, rules: current.rules.filter((_, at) => at !== target) }))
            setDeletingIndex(null)
          }}
        />
      ) : null}
      {ed.overlays}
    </div>
  )
}

function moveList<T>(list: T[], index: number, delta: number): T[] {
  const to = index + delta
  if (to < 0 || to >= list.length) return list
  const next = [...list]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

/* ═══════════════════ 3. 图片兼容 ═══════════════════ */

const visionKey = (target: { provider: string; model: string }) => JSON.stringify([target.provider, target.model])

const parseVisionKey = (key: string): VisionModelRef | null => {
  try {
    const parsed: unknown = JSON.parse(key)
    return Array.isArray(parsed) && parsed.length === 2 && parsed.every(item => typeof item === 'string')
      ? { provider: String(parsed[0]), model: String(parsed[1]) } : null
  } catch { return null }
}

/** 与 Web visionLabel 同口径：对外模型直接显示 ID，旧版提供商绑定显示「提供商 · 上游模型」。 */
function visionLabel(
  view: Pick<VisionView, 'models' | 'publicModels'> | null,
  ref: { provider: string; model: string } | null,
): string {
  if (!ref || !ref.model) return ''
  if (!ref.provider) {
    const found = view?.publicModels?.find(item => modelKey(item.id) === modelKey(ref.model))
    return found?.id || ref.model
  }
  const found = view?.models.find(model => model.provider === ref.provider && modelKey(model.model) === modelKey(ref.model))
  return `${found?.providerLabel || ref.provider} · ${found?.model || ref.model}`
}

/** 与 Web visionPublicModels 同口径：优先 publicModels，缺省时从通道 models 聚合。 */
function visionPublicModels(view: Pick<VisionView, 'models' | 'publicModels'>): VisionPublicModel[] {
  if (Array.isArray(view.publicModels)) return view.publicModels
  const grouped = new Map<string, {
    item: VisionPublicModel
    allVision: boolean
    anyFalse: boolean
    anyVision: boolean
    providers: Set<string>
  }>()
  for (const model of view.models) {
    const key = modelKey(model.model)
    if (!key) continue
    const supports = model.capabilities?.supportsImages
    const existing = grouped.get(key)
    if (!existing) {
      const providers = new Set<string>()
      if (model.provider) providers.add(model.provider)
      grouped.set(key, {
        item: {
          id: model.model,
          name: model.name || undefined,
          provider: model.provider || undefined,
          providerLabel: model.providerLabel || undefined,
          providers: Array.from(providers),
          capabilities: { supportsImages: supports ?? null },
          supportsVision: supports === true,
        },
        allVision: supports === true,
        anyFalse: supports === false,
        anyVision: supports === true,
        providers,
      })
      continue
    }
    if (!existing.item.name && model.name) existing.item.name = model.name
    if (!existing.item.provider && model.provider) existing.item.provider = model.provider
    if (!existing.item.providerLabel && model.providerLabel) existing.item.providerLabel = model.providerLabel
    if (model.provider) existing.providers.add(model.provider)
    existing.item.providers = Array.from(existing.providers)
    existing.allVision = existing.allVision && supports === true
    existing.anyFalse = existing.anyFalse || supports === false
    existing.anyVision = existing.anyVision || supports === true
    existing.item.capabilities = {
      supportsImages: existing.allVision ? true : (existing.anyFalse ? false : null),
    }
    existing.item.supportsVision = existing.anyVision
  }
  return Array.from(grouped.values(), entry => entry.item)
}

/** 与 Web VisionReasoningSelect 候选一致（最小覆盖到 high/xhigh），旧值原样保留显示。 */
function reasoningOptions(current?: string) {
  const base = [
    { value: '', label: t('跟随模型配置') },
    { value: 'minimal', label: 'Minimal' },
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
    { value: 'xhigh', label: 'XHigh' },
  ]
  if (current && !base.some(item => item.value === current)) {
    base.push({ value: current, label: current })
  }
  return base
}

function cleanVisionTarget(target: VisionTarget | null | undefined): VisionTarget | null {
  if (!target) return null
  return {
    provider: String(target.provider || ''),
    model: String(target.model || ''),
    reasoning: String(target.reasoning || ''),
  }
}

function cleanVisionRule(rule: VisionRuleItem): VisionRuleItem {
  return {
    enabled: Boolean(rule.enabled),
    models: (rule.models || []).map(ref => ({ provider: String(ref.provider || ''), model: String(ref.model || '') })),
    mode: rule.mode === 'reroute' ? 'reroute' : 'assist',
    source: rule.source === 'custom' ? 'custom' : 'shared',
    target: cleanVisionTarget(rule.target),
    reuseResults: Boolean(rule.reuseResults),
    preferCurrentRoute: Boolean(rule.preferCurrentRoute),
    fallback: rule.fallback === 'designated' ? 'designated' : 'stop',
    targets: (rule.targets || []).map(target => ({
      provider: String(target.provider || ''),
      model: String(target.model || ''),
      reasoning: String(target.reasoning || ''),
    })),
  }
}

/**
 * 与后端 `VisionSettings::project_blocks` 同口径的投影。
 * 后端 `save` 会先 `validate(&next)` 再 `next.project_blocks()` 覆盖 assist/reroute，
 * 这里提前算好投影，确保 validate 阶段查到的两块字段也是一致且合法的。
 */
function projectVisionBlocks(rules: VisionRuleItem[]): Pick<VisionConfig, 'assist' | 'reroute'> {
  const assists = rules.filter(rule => rule.mode === 'assist')
  const reroutes = rules.filter(rule => rule.mode === 'reroute')
  const unionModels = (list: VisionRuleItem[]): VisionModelRef[] => {
    const seen = new Set<string>()
    const out: VisionModelRef[] = []
    for (const rule of list) {
      for (const ref of rule.models) {
        const key = `${ref.provider.toLowerCase()}\0${ref.model.toLowerCase()}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ provider: ref.provider, model: ref.model })
      }
    }
    return out
  }
  const firstAssist = assists[0]
  const firstReroute = reroutes[0]
  return {
    assist: {
      models: unionModels(assists),
      source: firstAssist ? firstAssist.source : 'shared',
      target: firstAssist ? firstAssist.target : null,
      reuseResults: firstAssist ? firstAssist.reuseResults : true,
    },
    reroute: {
      models: unionModels(reroutes),
      preferCurrentRoute: firstReroute ? firstReroute.preferCurrentRoute : true,
      fallback: firstReroute ? firstReroute.fallback : 'stop',
      targets: firstReroute ? firstReroute.targets : [],
    },
  }
}

function cleanVisionConfig(draft: VisionConfig): VisionConfig {
  const rules = (draft.rules || []).map(cleanVisionRule)
  const blocks = projectVisionBlocks(rules)
  return {
    enabled: Boolean(draft.enabled),
    rules,
    assist: {
      models: blocks.assist.models.map(ref => ({ ...ref })),
      source: blocks.assist.source,
      target: cleanVisionTarget(blocks.assist.target),
      reuseResults: blocks.assist.reuseResults,
    },
    reroute: {
      models: blocks.reroute.models.map(ref => ({ ...ref })),
      preferCurrentRoute: blocks.reroute.preferCurrentRoute,
      fallback: blocks.reroute.fallback,
      targets: blocks.reroute.targets.map(target => ({ ...target })),
    },
    unknownCapability: draft.unknownCapability === 'compat' ? 'compat' : 'try_original',
    timeoutSeconds: draft.timeoutSeconds,
  }
}

function visionTargetError(target: VisionTarget): string {
  if ((!target.provider || validName(target.provider)) === false || !validName(target.model)) {
    return t('请选择完整的视觉模型，名称不能超过 256 个字符或含控制字符')
  }
  return ''
}

function visionRuleError(rule: VisionRuleItem, globalEnabled: boolean, maxTargets: number): string {
  const seenModels = new Set<string>()
  for (const ref of rule.models) {
    if ((!ref.provider || validName(ref.provider)) === false || !validName(ref.model)) {
      return t('模型名单里有不完整的条目')
    }
    const key = `${ref.provider.toLowerCase()}\0${ref.model.toLowerCase()}`
    if (seenModels.has(key)) return t('同一个模型在规则名单里只能出现一次')
    seenModels.add(key)
  }
  if (maxTargets > 0 && rule.targets.length > maxTargets) return t('视觉模型最多 {n} 个', { n: maxTargets })
  if (rule.target) {
    const invalid = visionTargetError(rule.target)
    if (invalid) return invalid
  }
  const seenTargets = new Set<string>()
  for (const target of rule.targets) {
    const invalid = visionTargetError(target)
    if (invalid) return invalid
    const key = `${target.provider.toLowerCase()}\0${target.model.toLowerCase()}`
    if (seenTargets.has(key)) return t('备选视觉模型不能重复')
    seenTargets.add(key)
  }

  // 只有全局开启、本条开启且名单非空时，后端才强制要求配全目标；本地在单条启用时也先给出同样保护。
  if (!rule.enabled || !globalEnabled) return ''
  if (rule.mode === 'assist') {
    if (rule.source === 'custom' && !rule.target?.model) return t('选了「指定视觉模型」，请先选择辅助识图的视觉模型')
  } else {
    const designated = rule.fallback === 'designated' && rule.targets.length > 0
    if (!rule.preferCurrentRoute && !designated) {
      return t('请选择「优先使用当前路由内的视觉模型」，或指定接管回答的视觉模型')
    }
    if (rule.fallback === 'designated' && rule.targets.length === 0) {
      return t('已选择「继续尝试备选模型」，请至少添加一个视觉模型')
    }
  }
  return ''
}

function visionConfigError(config: VisionConfig, maxModels: number, maxTargets: number): string {
  if (!Number.isInteger(config.timeoutSeconds) || config.timeoutSeconds < 5 || config.timeoutSeconds > 120) {
    return t('图片兼容最长等待必须在 5 到 120 秒之间')
  }
  const listed = config.rules.reduce((sum, rule) => sum + rule.models.length, 0)
  if (maxModels > 0 && listed > maxModels) return t('图片兼容最多 {n} 个模型', { n: maxModels })
  for (let i = 0; i < config.rules.length; i++) {
    const invalid = visionRuleError(config.rules[i], config.enabled, maxTargets)
    if (invalid) return t('第 {n} 条规则：{msg}', { n: i + 1, msg: invalid })
  }
  return ''
}

function VisionRuleDialog({
  initial,
  index,
  globalEnabled,
  view,
  onClose,
  onSave,
  onDelete,
}: {
  initial: VisionRuleItem
  index: number
  globalEnabled: boolean
  view: VisionView
  onClose: () => void
  onSave: (rule: VisionRuleItem) => void
  onDelete?: () => void
}) {
  const [draft, setDraft] = useState<VisionRuleItem>(() => clone(initial))
  const [localError, setLocalError] = useState('')
  const [modelsModalOpen, setModelsModalOpen] = useState(false)
  const [candidate, setCandidate] = useState('')

  const update = (patch: Partial<VisionRuleItem>) => setDraft(prev => ({ ...prev, ...patch }))
  const maxModels = view.maxModels || 2000
  const maxTargets = view.maxTargets || 8

  const publicModels = useMemo(() => visionPublicModels(view), [view])

  const modelItems = useMemo(() => {
    const items = publicModels
      .filter(item => item.capabilities?.supportsImages !== true)
      .map(item => ({
        key: visionKey({ provider: '', model: item.id }),
        label: item.id,
        subtitle: [item.name && item.name !== item.id ? item.name : '', item.providerLabel || item.provider || ''].filter(Boolean).join(' · ') || undefined,
      }))
    const seen = new Set(items.map(item => item.key))
    for (const ref of draft.models) {
      if (!ref.model) continue
      const key = visionKey(ref)
      if (seen.has(key)) continue
      seen.add(key)
      items.push({ key, label: visionLabel(view, ref), subtitle: undefined })
    }
    return items
  }, [publicModels, draft.models, view])

  const targetChoices = useMemo(
    () => publicModels
      .filter(item => item.supportsVision === true || item.capabilities?.supportsImages === true)
      .map(item => ({
        value: visionKey({ provider: '', model: item.id }),
        label: item.id,
        subtitle: [item.name && item.name !== item.id ? item.name : '', item.providerLabel || item.provider || '', ...(item.providers || [])].filter(Boolean).join(' · ') || undefined,
      })),
    [publicModels],
  )

  const withSelectedTarget = (choices: Array<{ value: string; label: string; subtitle?: string }>, ref: VisionTarget | null) => {
    if (!ref?.model) return choices
    const key = visionKey(ref)
    if (choices.some(choice => choice.value === key)) return choices
    return [...choices, { value: key, label: visionLabel(view, ref), subtitle: undefined }]
  }

  const setTargets = (targets: VisionTarget[]) => update({ targets })

  const pickTarget = (key: string, reasoning = ''): VisionTarget | null => {
    const ref = parseVisionKey(key)
    return ref ? { ...ref, reasoning } : null
  }

  const addCandidate = () => {
    if (!candidate || draft.targets.length >= maxTargets) return
    const key = parseVisionKey(candidate)
    if (key && draft.targets.some(item => item.provider.toLowerCase() === key.provider.toLowerCase() && item.model.toLowerCase() === key.model.toLowerCase())) {
      store.toast(t('该视觉模型已在列表中，不能重复添加'), 'danger')
      return
    }
    const target = pickTarget(candidate, '')
    if (target) {
      setTargets([...draft.targets, target])
      setCandidate('')
    }
  }

  const candidateOptions = useMemo(() => {
    const used = new Set(draft.targets.map(item => `${item.provider.toLowerCase()}\0${item.model.toLowerCase()}`))
    return targetChoices.filter(item => {
      const ref = parseVisionKey(item.value)
      return ref ? !used.has(`${ref.provider.toLowerCase()}\0${ref.model.toLowerCase()}`) : true
    })
  }, [targetChoices, draft.targets])

  const submit = () => {
    // 单条启用时先按完整口径校验；停用的规则允许保留半截草稿（与后端 validate 一致）。
    const finalInvalid = visionRuleError(draft, true, maxTargets)
    if (finalInvalid) {
      setLocalError(finalInvalid)
      store.toast(finalInvalid, 'danger')
      return
    }
    onSave(cleanVisionRule(draft))
  }

  const sharedHint = view.sharedTarget
    ? t('当前工具服务的视觉模型：{model}', { model: view.sharedTarget.model })
    : t('工具服务尚未配置视觉分析模型，启用规则前请先在工具服务配置，或改用指定模型。')

  return (
    <AppModal
      title={index < 0 ? t('添加规则') : t('编辑规则')}
      onClose={onClose}
      footer={<DialogFooterButtons onClose={onClose} onSave={submit} onDelete={onDelete} />}
    >
      <div className='rt-hint' style={{ marginBottom: 12 }}>
        {t('这条规则里的模型收到图片时按选定的方式处理；没被任何规则选中的模型一律原样放行。')}
      </div>
      {!globalEnabled && draft.enabled ? (
        <div className='rt-hint-warn' style={{ marginBottom: 10 }}>
          {t('图片兼容总开关当前已关闭，这条规则即使启用也暂不生效。')}
        </div>
      ) : null}

      <SwitchLine label={t('启用规则')} checked={draft.enabled} onChange={enabled => update({ enabled })} />

      <div className='rt-field'>
        <div className='rt-field-label'>{t('哪些模型用这种方式')}</div>
        <button type='button' className='fc-btn is-tonal' style={{ width: '100%', justifyContent: 'space-between' }} onClick={() => setModelsModalOpen(true)}>
          <span className='rt-ellipsis'>
            {draft.models.length ? t('已选 {n} 个模型', { n: draft.models.length }) : t('选择一个或多个模型')}
          </span>
          <span style={{ fontSize: 12, opacity: 0.75 }}>{draft.models.length} / {maxModels}</span>
        </button>
        {draft.models.length ? (
          <div className='rt-chip-row'>
            {draft.models.map((ref, at) => {
              const label = visionLabel(view, ref)
              return (
                <span key={visionKey(ref)} style={{ display: 'inline-flex' }}>
                  <TonalChip>
                    <span>{label}</span>
                    <button
                      type='button'
                      aria-label={t('移除 {model}', { model: label })}
                      style={{ border: 'none', background: 'transparent', padding: '0 0 0 6px', color: 'inherit', fontSize: 14, lineHeight: 1 }}
                      onClick={() => update({ models: draft.models.filter((_, i) => i !== at) })}
                    >
                      ×
                    </button>
                  </TonalChip>
                </span>
              )
            })}
          </div>
        ) : null}
      </div>

      <OptionField
        label={t('处理方式')}
        title={t('处理方式')}
        value={draft.mode}
        options={[
          { value: 'assist', label: t('辅助识图'), subtitle: t('先由视觉模型读图，再把结果交回原模型继续回答') },
          { value: 'reroute', label: t('整体接管'), subtitle: t('把整次请求直接交给视觉模型回答，不再回到原模型') },
        ]}
        onChange={next => update({ mode: next as VisionRuleItem['mode'] })}
      />

      {draft.mode === 'assist' ? (
        <>
          <OptionField
            label={t('用哪只模型识图')}
            title={t('用哪只模型识图')}
            value={draft.source}
            options={[
              { value: 'shared', label: t('沿用工具服务的视觉模型'), subtitle: t('跟随工具服务里当前配置的视觉分析模型') },
              { value: 'custom', label: t('指定视觉模型'), subtitle: t('这条规则固定使用下面选择的视觉模型') },
            ]}
            onChange={next => update({ source: next === 'custom' ? 'custom' : 'shared' })}
            subtitle={draft.source === 'shared' ? sharedHint : undefined}
          />
          {draft.source === 'custom' ? (
            <>
              <OptionField
                label={t('指定视觉模型')}
                title={t('指定视觉模型')}
                value={draft.target ? visionKey(draft.target) : ''}
                options={withSelectedTarget(targetChoices, draft.target)}
                onChange={next => {
                  const target = pickTarget(next, draft.target?.reasoning || '')
                  if (target) update({ source: 'custom', target })
                }}
                subtitle={t('只列出已确认支持图片的模型；思考等级仅影响读图这一步。')}
              />
              <OptionField
                label={t('思考等级')}
                title={t('思考等级')}
                value={draft.target?.reasoning || ''}
                options={reasoningOptions(draft.target?.reasoning)}
                onChange={next => {
                  if (draft.target) update({ target: { ...draft.target, reasoning: next } })
                }}
              />
            </>
          ) : null}
          <SwitchLine
            label={t('复用相同图片的识读结果')}
            hint={t('同一会话、同一问题、相同权限范围内复用；追问新细节会重新识读。')}
            checked={draft.reuseResults}
            onChange={next => update({ reuseResults: next })}
          />
        </>
      ) : (
        <>
          <SwitchLine
            label={t('优先使用当前路由内的视觉模型')}
            hint={t('先尝试当前路由内的视觉模型，不可用时再按顺序尝试指定模型；指定模型可跨路由池。')}
            checked={draft.preferCurrentRoute}
            onChange={next => update({ preferCurrentRoute: next })}
          />

          <div className='rt-field'>
            <div className='rt-field-label'>{t('接管回答的视觉模型（{n}/{max}）', { n: draft.targets.length, max: maxTargets })}</div>
            <div className='rt-hint' style={{ marginBottom: 8 }}>
              {t('第一个为主选，其余为备选，按顺序尝试；可单独设置每只模型的思考等级。')}
            </div>
            {draft.targets.map((target, at) => (
              <div key={`${visionKey(target)}:${at}`} style={{ background: 'var(--fc-inset)', borderRadius: 10, padding: 10, marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>{at === 0 ? t('主选模型') : t('备选 {n}', { n: at })}</span>
                  <OrderButtons
                    index={at}
                    total={draft.targets.length}
                    onMove={delta => setTargets(moveList(draft.targets, at, delta))}
                  />
                </div>
                <OptionField
                  label={t('模型')}
                  title={at === 0 ? t('接管回答的模型') : t('备选模型')}
                  value={visionKey(target)}
                  options={withSelectedTarget(targetChoices, target)}
                  onChange={next => {
                    const picked = pickTarget(next, target.reasoning)
                    if (picked) setTargets(draft.targets.map((item, i) => (i === at ? picked : item)))
                  }}
                />
                <OptionField
                  label={t('思考等级')}
                  title={t('思考等级')}
                  value={target.reasoning}
                  options={reasoningOptions(target.reasoning)}
                  onChange={next => setTargets(draft.targets.map((item, i) => (i === at ? { ...item, reasoning: next } : item)))}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type='button' className='fc-btn is-danger is-sm' onClick={() => setTargets(draft.targets.filter((_, i) => i !== at))}>
                    {t('移除')}
                  </button>
                </div>
              </div>
            ))}

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <OptionField
                  label=''
                  title={t('添加接管/备选模型')}
                  value={candidate}
                  options={candidateOptions}
                  onChange={setCandidate}
                />
              </div>
              <button
                type='button'
                className='fc-btn is-tonal is-sm'
                disabled={!candidate || draft.targets.length >= maxTargets}
                onClick={addCandidate}
              >
                {t('添加')}
              </button>
            </div>
            {draft.targets.length >= maxTargets ? <div className='rt-hint-warn'>{t('最多添加 {n} 个视觉模型。', { n: maxTargets })}</div> : null}
          </div>

          <OptionField
            label={t('失败策略')}
            title={t('失败策略')}
            value={draft.fallback}
            options={[
              { value: 'stop', label: t('失败即停止'), subtitle: t('可用视觉模型都失败或找不到时停止并说明原因') },
              { value: 'designated', label: t('继续尝试备选模型'), subtitle: t('首选失败后继续依次尝试下面指定的备选视觉模型') },
            ]}
            onChange={next => update({ fallback: next as VisionRuleItem['fallback'] })}
          />
          <div className='rt-hint' style={{ marginTop: -6, marginBottom: 12 }}>
            {t('备选按顺序尝试；一个都不加时，当前路由内找不到视觉模型就停止并说明原因。')}
          </div>
        </>
      )}

      {localError ? <div className='rt-error-box'>{localError}</div> : null}

      {modelsModalOpen ? (
        <MultiSelectModal
          open={modelsModalOpen}
          title={t('哪些模型用这种方式')}
          items={modelItems}
          selected={draft.models.map(visionKey)}
          max={maxModels}
          onClose={() => setModelsModalOpen(false)}
          onConfirm={keys => {
            update({ models: keys.map(parseVisionKey).filter((ref): ref is VisionModelRef => ref !== null) })
            setModelsModalOpen(false)
          }}
        />
      ) : null}
    </AppModal>
  )
}

export function VisionRoutesPanel({ onOpenReplay, onDirtyChange }: PanelProps) {
  const ed = useSpecialDraft<VisionConfig, VisionView>(fetchVisionCompat, saveVisionCompat, cleanVisionConfig)
  useDirtyChangeReport(ed.dirty, onDirtyChange)
  const [editing, setEditing] = useState<{ rule: VisionRuleItem; index: number } | null>(null)
  const [deletingIndex, setDeletingIndex] = useState<number | null>(null)
  const [timeoutText, setTimeoutText] = useState('30')
  const [expandedModels, setExpandedModels] = useState<Record<number, boolean>>({})

  const view = ed.view
  const draft = ed.draft
  const rules = draft?.rules || []
  const maxModels = view?.maxModels || 2000
  const maxTargets = view?.maxTargets || 8

  useEffect(() => {
    if (view) setTimeoutText(String(view.config.timeoutSeconds))
  }, [view])

  const parsedTimeout = Number(timeoutText)
  const timeoutInvalid = timeoutText.trim() === '' || !Number.isInteger(parsedTimeout) || parsedTimeout < 5 || parsedTimeout > 120

  const commitTimeoutText = (text: string) => {
    setTimeoutText(text)
    const value = Number(text)
    if (text.trim() !== '' && Number.isInteger(value) && value >= 5 && value <= 120) {
      ed.update(current => ({ ...current, timeoutSeconds: value }))
    }
  }

  const blank: VisionRuleItem = {
    enabled: true, models: [], mode: 'assist', source: 'shared', target: null,
    reuseResults: true, preferCurrentRoute: true, fallback: 'stop', targets: [],
  }

  const publicCount = view ? (Array.isArray(view.publicModels) ? view.publicModels.length : view.models.length) : 0

  const renderSummary = (rule: VisionRuleItem) => {
    if (rule.mode === 'assist') {
      const label = visionLabel(view, rule.target)
      const reader = rule.source === 'shared' ? t('工具服务的视觉模型') : (label || t('还没选视觉模型'))
      return `${t('先读图再交回')}：${reader} · ${t('原模型继续回答')} · ${rule.reuseResults ? t('复用相同图片识读结果') : t('不复用识读结果')}`
    }
    const primaryLabel = visionLabel(view, rule.targets[0] || null)
    const backups = Math.max(0, rule.targets.length - (primaryLabel ? 1 : 0))
    const taker = rule.preferCurrentRoute
      ? t('优先当前路由内的视觉模型')
      : (primaryLabel || t('未指定接管模型'))
    const extra = primaryLabel && rule.preferCurrentRoute
      ? ` · ${t('指定模型 {n} 个', { n: rule.targets.length })}`
      : rule.targets.length > 1
        ? ` · ${t('备选 {n} 个', { n: backups })}`
        : ''
    const fallbackText = rule.fallback === 'designated' ? t('失败继续尝试备选') : t('失败即停止')
    return `${t('整次请求改交')}：${taker}${extra} · ${fallbackText}`
  }

  return (
    <div>
      {ed.loading && !draft ? (
        <EmptyBlock icon='clock' title={t('正在加载图片兼容配置…')} />
      ) : !view || !draft ? (
        <EmptyBlock
          icon='alert'
          title={t('读取图片兼容配置失败')}
          description={ed.error}
          action={<button type='button' className='fc-btn is-primary is-sm' onClick={ed.requestReload}>{t('重试')}</button>}
        />
      ) : (
        <>
          <PanelShell
            title={t('图片兼容')}
            lede={t('模型看不了图片时，按下面的规则交给视觉模型；没配到的模型、以及本来就能看图的，一律原样放行。')}
            enabled={draft.enabled}
            busy={ed.saving}
            onEnabled={next => ed.update(current => ({ ...current, enabled: next }))}
          />
          {view.legacyExpanded ? (
            <div className='rt-hint-warn' style={{ marginTop: 8 }}>
              {t('原来的「全局方式 + 模型单独配置」已按相同意思自动填成下面的模型名单，可以照用也可以重新调整；保存后按新规则形式存下来。')}
            </div>
          ) : null}

          <CommonCard>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>{t('通用设置')}</div>
            <OptionField
              label={t('图片能力未知时')}
              title={t('图片能力未知时')}
              value={draft.unknownCapability}
              options={[
                { value: 'try_original', label: t('先发送原图，明确拒图后补救'), subtitle: t('模型未声明支持图片时先发原图，上游明确不支持再走兼容规则') },
                { value: 'compat', label: t('直接按上面的设置兼容'), subtitle: t('模型未声明支持图片时直接命中兼容规则，不先试原图') },
              ]}
              onChange={next => ed.update(current => ({ ...current, unknownCapability: next as VisionConfig['unknownCapability'] }))}
              subtitle={t('模型目录没写明是否支持图片时按这里处理。')}
            />
            <div className='rt-field' style={{ marginBottom: 0 }}>
              <div className='rt-field-label'>{t('兼容处理最长等待（秒）')}</div>
              <input
                type='number'
                className='fc-input'
                min={5}
                max={120}
                step={1}
                value={timeoutText}
                onChange={event => commitTimeoutText(event.currentTarget.value)}
                placeholder='30'
              />
              {timeoutInvalid
                ? <div className='rt-hint-danger'>{t('请输入 5 到 120 之间的整数秒')}</div>
                : <div className='rt-hint'>{t('范围 5–120 秒，并受原请求时限约束。')}</div>}
            </div>
          </CommonCard>

          <div style={{ marginTop: 12 }}>
            <SectionHeader
              title={`${t('规则')} · ${rules.length}`}
              trailing={
                <button
                  type='button'
                  className='fc-btn is-primary is-sm'
                  disabled={ed.saving}
                  onClick={() => setEditing({ rule: clone(blank), index: -1 })}
                >
                  {t('+ 添加规则')}
                </button>
              }
            />
            {rules.length === 0 ? (
              <CommonCard><div className='rt-hint'>{t('还没有规则。图片会照常交给原模型，看不了的就会报错。')}</div></CommonCard>
            ) : rules.map((rule, index) => {
              const labels = rule.models.map(model => visionLabel(view, model) || model.model)
              const expanded = Boolean(expandedModels[index])
              const shownLabels = expanded ? labels : labels.slice(0, 4)
              const hiddenCount = Math.max(0, labels.length - shownLabels.length)
              return (
                <div key={index} className='rt-rule-card' style={{ opacity: rule.enabled ? 1 : 0.75 }}>
                  <div className='rt-rule-head'>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <TonalChip tone={rule.mode === 'assist' ? 'primary' : 'warning'}>
                          {rule.mode === 'assist' ? t('辅助识图') : t('整体接管')}
                        </TonalChip>
                        <span style={{ fontSize: 13, fontWeight: 700 }}>
                          {labels.length ? t('{n} 个模型看不了图时', { n: labels.length }) : t('未选择模型（不生效）')}
                        </span>
                      </div>
                    </div>
                    <CommonSwitch
                      checked={rule.enabled}
                      disabled={ed.saving}
                      onChange={next => ed.update(current => ({
                        ...current,
                        rules: current.rules.map((item, at) => (at === index ? { ...item, enabled: next } : item)),
                      }))}
                    />
                  </div>
                  {labels.length ? (
                    <div className='rt-chip-row' style={{ marginTop: 0, marginBottom: 6 }}>
                      {shownLabels.map((label, at) => <TonalChip key={`${labels[at]}-${at}`}>{label}</TonalChip>)}
                      {hiddenCount > 0 ? (
                        <button type='button' className='fc-chip' style={{ border: 'none' }} onClick={() => setExpandedModels(prev => ({ ...prev, [index]: true }))}>
                          +{hiddenCount}
                        </button>
                      ) : null}
                      {expanded && labels.length > 4 ? (
                        <button type='button' className='rt-link-btn' onClick={() => setExpandedModels(prev => ({ ...prev, [index]: false }))}>
                          {t('收起')}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div className='rt-rule-meta'>{renderSummary(rule)}</div>
                  <div className='rt-chip-row'>
                    {rule.enabled ? <TonalChip tone='success'>{t('已启用')}</TonalChip> : <TonalChip>{t('已停用')}</TonalChip>}
                  </div>
                  <div className='rt-rule-actions' style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                    <OrderButtons
                      index={index}
                      total={rules.length}
                      disabled={ed.saving}
                      onMove={delta => ed.update(current => ({ ...current, rules: moveList(current.rules, index, delta) }))}
                    />
                    <button type='button' className='fc-btn is-tonal is-sm' onClick={() => setEditing({ rule: clone(rule), index })}>
                      {t('编辑')}
                    </button>
                    <button type='button' className='fc-btn is-danger is-sm' onClick={() => setDeletingIndex(index)}>
                      {t('删除')}
                    </button>
                  </div>
                </div>
              )
            })}
            {!publicCount ? <div className='rt-hint-warn'>{t('还没有可用的模型，请先启用模型和对应账号。')}</div> : null}
          </div>

          <ErrorBlock message={ed.error} conflict={ed.conflict} onReload={ed.requestReload} />
          <DraftSaveBar
            dirty={ed.dirty}
            saving={ed.saving}
            onSave={() => {
              if (timeoutInvalid) {
                store.toast(t('请输入 5 到 120 之间的整数秒'), 'danger')
                return
              }
              void ed.save(config => visionConfigError(config, maxModels, maxTargets))
            }}
            onDiscard={() => {
              ed.discard()
              if (view) setTimeoutText(String(view.config.timeoutSeconds))
            }}
            onReload={ed.requestReload}
          />
        </>
      )}
      <div style={{ marginTop: 12 }}>
        <SpecialHitsCard kind='vision' onOpenReplay={onOpenReplay} />
      </div>

      {editing && view ? (
        <VisionRuleDialog
          key={editing.index}
          initial={editing.rule}
          index={editing.index}
          globalEnabled={draft?.enabled ?? true}
          view={view}
          onClose={() => setEditing(null)}
          onSave={rule => {
            ed.update(current => ({
              ...current,
              rules: editing.index < 0
                ? [...current.rules, rule]
                : current.rules.map((item, at) => (at === editing.index ? rule : item)),
            }))
            setEditing(null)
          }}
          onDelete={editing.index < 0 ? undefined : () => {
            const target = editing.index
            setEditing(null)
            setDeletingIndex(target)
          }}
        />
      ) : null}

      {deletingIndex !== null && draft?.rules[deletingIndex] ? (
        <ConfirmSheet
          title={t('删除规则')}
          message={t('确定删除这条图片兼容规则（涉及 {n} 个模型）吗？删除后需点击底部保存才会生效。', { n: draft.rules[deletingIndex].models.length })}
          confirmLabel={t('删除')}
          danger
          onClose={() => setDeletingIndex(null)}
          onConfirm={() => {
            const target = deletingIndex
            ed.update(current => ({ ...current, rules: current.rules.filter((_, at) => at !== target) }))
            setDeletingIndex(null)
          }}
        />
      ) : null}
      {ed.overlays}
    </div>
  )
}
