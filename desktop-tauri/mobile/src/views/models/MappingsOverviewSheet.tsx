import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  fetchCustomProviders,
  fetchManageModels,
  removeModelMapping,
  saveCustomProviderModels,
  saveModelMapping,
  type CustomProviderRecord,
  type ManageMapping,
  type ManageModel,
  type ManageView,
} from '../../core/api'
import { providerDisplayName } from '../../core/format'
import { t } from '../../core/i18n'
import { store } from '../../core/store'
import { BottomSheet, CommonCard, CommonSwitch, EmptyBlock, SearchField, SectionHeader, SegmentedControl } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import type { PickerOption } from '../../ui/pickers'
import { applyCustomBindingPatch, buildCustomView, draftOfCustom, exactId, isCustomProviderId, sameId } from './model-domain'
import { ConfirmSheet, InlinePicker } from './shared'

const TARGET_VALUE_SEP = '\u0000'
const encodeTargetValue = (provider: string, modelId: string) => `${provider}${TARGET_VALUE_SEP}${modelId}`
const parseTargetValue = (value: string): { provider: string; modelId: string } | null => {
  const idx = value.indexOf(TARGET_VALUE_SEP)
  if (idx <= 0 || idx >= value.length - 1) return null
  return { provider: value.slice(0, idx), modelId: value.slice(idx + 1) }
}

type UnifiedMapRow = {
  alias: string
  target: string
  provider: string
  enabled: boolean
  reasoning: string
  serviceTier: string
  isDefault: boolean
  dangling: boolean
}

export function MappingsOverviewSheet({ onClose }: { onClose: () => void }) {
  const [manage, setManage] = useState<ManageView | null>(null)
  const [customs, setCustoms] = useState<CustomProviderRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'alias' | 'dangling'>('alias')
  const [search, setSearch] = useState('')
  const [alias, setAlias] = useState('')
  const [target, setTarget] = useState('')
  const [providerId, setProviderId] = useState('')
  const [addTier, setAddTier] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState<UnifiedMapRow | null>(null)
  const [confirmCleanAll, setConfirmCleanAll] = useState(false)

  const reload = useCallback(async () => {
    try {
      const [m, c] = await Promise.all([
        fetchManageModels(),
        fetchCustomProviders().catch(() => ({ providers: [] as CustomProviderRecord[] })),
      ])
      setManage(m)
      setCustoms(c?.providers || [])
      if (!target && m.models?.[0]?.id) {
        setTarget(m.models[0].id)
        if (m.models[0].provider) setProviderId(m.models[0].provider)
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false)
    }
  }, [target])

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const customList = useMemo(() => customs.filter(c => isCustomProviderId(c.id)), [customs])

  const allRows = useMemo<UnifiedMapRow[]>(() => {
    const rows: UnifiedMapRow[] = []
    for (const m of manage?.mappings || []) {
      if (!m.alias || !m.target) continue
      rows.push({
        alias: m.alias,
        target: m.target,
        provider: m.provider || '',
        enabled: m.enabled !== false,
        reasoning: m.reasoning || '',
        serviceTier: String((m as { serviceTier?: string }).serviceTier || ''),
        isDefault: Boolean(m.isDefault) || exactId(m.alias, m.target),
        dangling: Boolean(m.dangling),
      })
    }
    for (const cp of customList) {
      for (const m of cp.mappings || []) {
        if (!m.alias || !m.target) continue
        rows.push({
          alias: m.alias,
          target: m.target,
          provider: String(cp.id),
          enabled: m.enabled !== false,
          reasoning: m.reasoning || '',
          serviceTier: m.serviceTier || '',
          isDefault: false,
          dangling: false,
        })
      }
    }
    return rows
  }, [manage?.mappings, customList])

  const nonDefaultRows = allRows.filter(r => !r.isDefault || r.dangling)
  const danglingRows = allRows.filter(r => r.dangling || (!r.isDefault && !r.target))

  const q = search.trim().toLowerCase()
  const filtered = (tab === 'alias' ? nonDefaultRows.filter(r => !r.dangling) : danglingRows).filter(r => {
    if (!q) return true
    return r.alias.toLowerCase().includes(q) || r.target.toLowerCase().includes(q) || (r.provider || '').toLowerCase().includes(q)
  })

  const modelOptions: PickerOption<string>[] = useMemo(() => {
    const options: PickerOption<string>[] = []
    for (const m of manage?.models || []) {
      if (!m.id || !m.provider || isCustomProviderId(m.provider)) continue
      options.push({
        value: encodeTargetValue(m.provider, m.id),
        label: m.id,
        subtitle: providerDisplayName(m.provider, m.providerLabel),
      })
    }
    for (const cp of customList) {
      const pid = String(cp.id || '')
      if (!pid) continue
      for (const m of buildCustomView(cp).models) {
        if (!m.id) continue
        options.push({
          value: encodeTargetValue(pid, m.id),
          label: m.id,
          subtitle: cp.name || providerDisplayName(pid),
        })
      }
    }
    return options
  }, [manage?.models, customList])

  const providerOptions: PickerOption<string>[] = useMemo(() => {
    const map = new Map<string, string>()
    for (const p of manage?.providers || []) {
      if (p.provider && !isCustomProviderId(p.provider)) map.set(p.provider, p.providerLabel || p.provider)
    }
    for (const m of manage?.models || []) {
      if (m.provider && !isCustomProviderId(m.provider) && !map.has(m.provider)) map.set(m.provider, m.providerLabel || m.provider)
    }
    return [
      ...[...map.entries()].map(([id, label]) => ({ value: id, label, subtitle: '内置 / 插件提供商' })),
      ...customList.map(c => ({ value: String(c.id || ''), label: c.name || String(c.id || ''), subtitle: '自定义提供商' })),
    ]
  }, [manage?.models, manage?.providers, customList])

  const writeCustomMappingChange = async (pid: string, mutate: (draft: ReturnType<typeof draftOfCustom>) => void) => {
    const cp = customList.find(c => c.id === pid)
    if (!cp) throw new Error('自定义提供商不存在')
    const d = draftOfCustom(cp)
    mutate(d)
    await saveCustomProviderModels({ providerId: pid, models: d.models, mappings: d.mappings })
  }

  const handleAdd = async () => {
    const a = alias.trim()
    const tg = target.trim()
    if (!a || !tg || !providerId || busy) return
    setBusy(true)
    try {
      if (isCustomProviderId(providerId)) {
        await writeCustomMappingChange(providerId, d => {
          applyCustomBindingPatch(d, a, tg, { enabled: true, create: true })
          if (addTier) {
            const canonical = d.models.find(m => sameId(m.id, tg))?.id || tg
            const added = d.mappings.find(m => exactId(m.alias, a) && sameId(m.target, canonical))
            if (added) added.serviceTier = addTier
          }
        })
      } else {
        await saveModelMapping({ alias: a, target: tg, provider: providerId, enabled: true, create: true })
      }
      setAlias('')
      setAddTier('')
      store.toast(t('已添加映射并同步到 /v1/models'), 'success')
      await reload()
      void store.refresh(true)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('添加映射失败'), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleToggle = async (r: UnifiedMapRow, next: boolean) => {
    try {
      if (isCustomProviderId(r.provider)) {
        await writeCustomMappingChange(r.provider, d => {
          applyCustomBindingPatch(d, r.alias, r.target, { enabled: next })
        })
      } else {
        await saveModelMapping({ alias: r.alias, target: r.target, provider: r.provider || undefined, enabled: next })
      }
      await reload()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('切换失败'), 'danger')
    }
  }

  const handleChangeTier = async (r: UnifiedMapRow, next: string) => {
    try {
      await writeCustomMappingChange(r.provider, d => {
        const m = d.mappings.find(item => exactId(item.alias, r.alias) && sameId(item.target, r.target))
        if (m) {
          if (next) m.serviceTier = next
          else delete m.serviceTier
        }
      })
      store.toast(t('已更新速度档位'), 'success')
      await reload()
      void store.refresh(true)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('保存失败'), 'danger')
    }
  }

  const handleRemoveOne = async (r: UnifiedMapRow) => {
    setBusy(true)
    try {
      if (isCustomProviderId(r.provider)) {
        await writeCustomMappingChange(r.provider, d => {
          d.mappings = d.mappings.filter(m => !(exactId(m.alias, r.alias) && sameId(m.target, r.target)))
        })
      } else {
        await removeModelMapping({ alias: r.alias, target: r.target, provider: r.provider || undefined })
      }
      setConfirmRemove(null)
      store.toast(t('已移除映射 {alias}', { alias: r.alias }), 'success')
      await reload()
      void store.refresh(true)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('移除失败'), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleRemoveAllDangling = async () => {
    setBusy(true)
    let ok = 0
    let failed = 0
    for (const r of danglingRows) {
      try {
        if (isCustomProviderId(r.provider)) {
          await writeCustomMappingChange(r.provider, d => {
            d.mappings = d.mappings.filter(m => !(exactId(m.alias, r.alias) && sameId(m.target, r.target)))
          })
        } else {
          await removeModelMapping({ alias: r.alias, target: r.target, provider: r.provider || undefined })
        }
        ok++
      } catch {
        failed++
      }
    }
    setConfirmCleanAll(false)
    setBusy(false)
    await reload()
    void store.refresh(true)
    store.toast(failed ? `已删除 ${ok} 条，失败 ${failed} 条` : `已清理 ${ok} 条未挂载映射`, failed ? 'danger' : 'success')
  }

  return (
    <BottomSheet
      open
      title={t('模型别名映射')}
      onClose={onClose}
      fixedHeader={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <SegmentedControl
            value={tab}
            onChange={setTab}
            options={[
              { id: 'alias', label: `${t('别名映射')} (${nonDefaultRows.filter(r => !r.dangling).length})` },
              { id: 'dangling', label: `${t('未挂载')} (${danglingRows.length})` },
            ]}
            inCard
          />
          {nonDefaultRows.length > 0 || tab === 'dangling' ? (
            <SearchField inSheet value={search} onChange={setSearch} placeholder={t('搜索别名、目标模型或提供商…')} />
          ) : null}
        </div>
      }
    >
      {tab === 'alias' ? (
        <CommonCard>
          <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>{t('新增映射规则')}</div>
          <input type='text' className='fc-input fc-mono' value={alias} placeholder={t('客户端请求的模型名（如 gpt-4o）')} onChange={e => setAlias(e.target.value)} />
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <InlinePicker
                value={target && providerId ? encodeTargetValue(providerId, target) : ''}
                options={modelOptions}
                title={t('选择目标上游模型')}
                placeholder={t('目标上游模型 ID')}
                searchable
                searchPlaceholder={t('搜索模型 ID 或提供商')}
                onSelect={next => {
                  const parsed = parseTargetValue(next)
                  if (!parsed) return
                  setProviderId(parsed.provider)
                  setTarget(parsed.modelId)
                }}
              />
            </div>
          </div>
          <div className='mm-field'>
            <span className='mm-label'>{t('绑定提供商')}</span>
            <InlinePicker
              value={providerId}
              options={providerOptions}
              title={t('选择映射所属提供商')}
              placeholder={t('请选择提供商')}
              searchable
              onSelect={next => {
                setProviderId(next)
                if (target && !modelOptions.some(o => o.value === encodeTargetValue(next, target))) setTarget('')
              }}
            />
          </div>
          {isCustomProviderId(providerId) ? (
            <div className='mm-field'>
              <span className='mm-label'>{t('速度档位（自定义模型）')}</span>
              <InlinePicker
                value={addTier}
                options={[
                  { value: '', label: t('不覆盖（跟随客户端）') },
                  { value: 'priority', label: t('快速 (Fast)') },
                  { value: 'ultrafast', label: t('超高速 (Ultrafast)') },
                ]}
                title={t('选择速度档位')}
                onSelect={setAddTier}
              />
            </div>
          ) : null}
          <button type='button' className='fc-btn is-primary' disabled={!alias.trim() || !target.trim() || !providerId || busy} onClick={() => void handleAdd()}>
            <GlyphIcon name='plus' size={15} />
            <span>{t('添加映射')}</span>
          </button>
        </CommonCard>
      ) : (
        <div className='mm-hint'>
          {t('「未挂载」指目标上游模型已不在清单中的映射，它们不会进入 /v1/models，请求也会失败。清理后同名别名才能重新绑定。')}
        </div>
      )}

      {tab === 'dangling' && danglingRows.length > 0 ? (
        <div className='mm-active-chips' style={{ justifyContent: 'space-between' }}>
          <span className='mm-label'>{t('共 {n} 条未挂载映射', { n: danglingRows.length })}</span>
          <button type='button' className='fc-btn is-danger is-sm is-pill' disabled={busy} onClick={() => setConfirmCleanAll(true)}>
            {t('全部清理')}
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className='mm-hint' style={{ textAlign: 'center', padding: 18 }}>{t('正在加载映射…')}</div>
      ) : filtered.length === 0 ? (
        <EmptyBlock
          icon='route'
          title={tab === 'alias' ? (nonDefaultRows.length ? t('没有匹配的映射规则') : t('暂无自定义别名映射')) : t('没有未挂载的映射')}
          description={tab === 'alias' ? t('通过别名映射，可把下游工具写死的模型名指向任意上游模型；也可在模型卡片或详情里添加。') : t('当前所有映射都能正常挂到清单中的模型。')}
        />
      ) : (
        filtered.map(r => (
          <div key={`${r.alias}-${r.target}-${r.provider}`} className='mm-bind-card'>
            <div className='mm-bind-top'>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className='mm-bind-alias fc-mono'>{r.alias}</span>
                  {r.isDefault ? <span className='mm-mini-tag'>{t('默认')}</span> : null}
                  {r.dangling ? <span className='mm-mini-tag is-red'>{t('目标未挂载')}</span> : null}
                </div>
                <div className='fc-mono' style={{ fontSize: 12, color: 'var(--fc-text-secondary)', marginTop: 3, wordBreak: 'break-all' }}>
                  → {r.target}
                </div>
                <div className='mm-hint' style={{ marginTop: 3 }}>
                  {providerDisplayName(r.provider)}{r.reasoning ? ` · 思考 ${r.reasoning}` : ''}
                </div>
                  {isCustomProviderId(r.provider) ? (
                    <div style={{ marginTop: 6, maxWidth: 240 }}>
                      <InlinePicker
                        value={r.serviceTier}
                        options={[
                          { value: '', label: t('速度档位：不覆盖') },
                          { value: 'priority', label: t('速度档位：快速 Fast') },
                          { value: 'ultrafast', label: t('速度档位：超高速 Ultrafast') },
                        ]}
                        title={t('速度档位（对 Responses 协议模型生效）')}
                        onSelect={next => void handleChangeTier(r, next)}
                      />
                    </div>
                  ) : null}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>
                {!r.dangling ? <CommonSwitch checked={r.enabled} onChange={next => void handleToggle(r, next)} /> : null}
                <button
                  type='button'
                  className='mm-check'
                  style={{ color: 'var(--fc-danger)', marginTop: 0 }}
                  aria-label={t('删除映射')}
                  onClick={() => setConfirmRemove(r)}
                >
                  <GlyphIcon name='trash' size={16} />
                </button>
              </div>
            </div>
          </div>
        ))
      )}

      {confirmRemove ? (
        <ConfirmSheet
          title={t('删除映射 {alias}？', { alias: confirmRemove.alias })}
          message={`${confirmRemove.alias} → ${confirmRemove.target}`}
          confirmLabel={t('删除')}
          danger
          busy={busy}
          onConfirm={() => handleRemoveOne(confirmRemove)}
          onClose={() => setConfirmRemove(null)}
        />
      ) : null}
      {confirmCleanAll ? (
        <ConfirmSheet
          title={t('清理全部 {n} 条未挂载映射？', { n: danglingRows.length })}
          message={t('删除后这些对外别名将不再占用名称，可重新绑定到新模型。')}
          confirmLabel={t('全部清理')}
          danger
          busy={busy}
          onConfirm={handleRemoveAllDangling}
          onClose={() => setConfirmCleanAll(false)}
        />
      ) : null}
    </BottomSheet>
  )
}
