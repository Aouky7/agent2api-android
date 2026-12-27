import { useState } from 'react'
import { t } from '../../core/i18n'
import { ConnectedButtonGroup, SectionHeader } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import type {
  ModelSourceFilter,
  ModelSort,
  ModelStateFilter,
  ModelVisibilityFilter,
} from './model-domain'
import { AppModal } from './shared'

export type PageSizeValue = number | 'all'

export function FilterSortSheet({
  isCustomScope,
  stateFilter,
  visibilityFilter,
  sourceFilter,
  sort,
  pageSize,
  onStateFilter,
  onVisibilityFilter,
  onSourceFilter,
  onSort,
  onPageSize,
  onReset,
  onClose,
}: {
  isCustomScope: boolean
  stateFilter: ModelStateFilter
  visibilityFilter: ModelVisibilityFilter
  sourceFilter: ModelSourceFilter
  sort: ModelSort
  pageSize: PageSizeValue
  onStateFilter: (v: ModelStateFilter) => void
  onVisibilityFilter: (v: ModelVisibilityFilter) => void
  onSourceFilter: (v: ModelSourceFilter) => void
  onSort: (v: ModelSort) => void
  onPageSize: (v: PageSizeValue) => void
  onReset: () => void
  onClose: () => void
}) {
  return (
    <AppModal
      title={t('筛选与排序')}
      onClose={onClose}
      actions={
        <button type='button' className='fc-btn is-sm is-tonal is-pill' onClick={onReset}>
          {t('恢复默认')}
        </button>
      }
      footer={
        <button type='button' className='fc-btn is-primary' style={{ width: '100%' }} onClick={onClose}>
          {t('完成')}
        </button>
      }
    >
      <div className='mm-field'>
        <span className='mm-label'>{t('状态（与顶部标签同步）')}</span>
        <ConnectedButtonGroup
          value={stateFilter}
          onChange={v => onStateFilter(v as ModelStateFilter)}
          options={[
            { id: 'all', label: t('全部') },
            { id: 'enabled', label: t('已启用') },
            { id: 'disabled', label: t('已禁用') },
            { id: 'mapped', label: t('有映射') },
          ]}
        />
      </div>

      {!isCustomScope ? (
        <>
          <SectionHeader title={t('官方可见性')} />
          <OptionList
            value={visibilityFilter}
            options={[
              { value: 'visible', label: t('仅可见（默认）'), sub: t('排除官方客户端不展示的模型') },
              { value: 'all', label: t('全部模型') },
              { value: 'hidden', label: t('仅官方不展示'), sub: t('官方客户端目录中隐藏的模型（默认关闭）') },
              { value: 'undeclared', label: t('未声明可见性'), sub: t('上游有判据但未表态，或未提供判据的模型') },
            ]}
            onChange={v => onVisibilityFilter(v as ModelVisibilityFilter)}
          />

          <SectionHeader title={t('模型来源')} />
          <OptionList
            value={sourceFilter}
            options={[
              { value: 'all', label: t('全部来源') },
              { value: 'remote', label: t('远程目录'), sub: t('从上游实时拉取的模型清单') },
              { value: 'builtin', label: t('内置静态表'), sub: t('网关内置的静态模型清单') },
              { value: 'manual', label: t('手动 / 自定义登记') },
            ]}
            onChange={v => onSourceFilter(v as ModelSourceFilter)}
          />
        </>
      ) : null}

      <SectionHeader title={t('列表排序')} />
      <OptionList
        value={sort}
        options={[
          { value: 'default', label: t('默认（已启用优先）') },
          ...(!isCustomScope
            ? [
                { value: 'rate-asc', label: t('倍率从低到高'), sub: t('未知倍率的模型排在最后') },
                { value: 'rate-desc', label: t('倍率从高到低') },
              ]
            : []),
          { value: 'price-asc', label: t('输入单价从低到高') },
          { value: 'price-desc', label: t('输入单价从高到低') },
        ]}
        onChange={v => onSort(v as ModelSort)}
      />

      <SectionHeader title={t('每页条数')} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {([20, 50, 100, 200, 'all'] as const).map(size => {
          const active = pageSize === size
          return (
            <button
              key={String(size)}
              type='button'
              className={`fc-btn is-sm is-pill ${active ? 'is-primary' : ''}`}
              onClick={() => onPageSize(size)}
            >
              {size === 'all' ? t('不分页（全部）') : String(size)}
            </button>
          )
        })}
      </div>
    </AppModal>
  )
}

function OptionList({
  value,
  options,
  onChange,
}: {
  value: string
  options: Array<{ value: string; label: string; sub?: string }>
  onChange: (next: string) => void
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {options.map(item => {
        const active = item.value === value
        return (
          <button
            key={item.value}
            type='button'
            onClick={() => onChange(item.value)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 'var(--fc-r-md)',
              border: `1px solid ${active ? 'var(--fc-primary)' : 'var(--fc-border)'}`,
              background: active ? 'var(--fc-primary-soft)' : 'var(--fc-card)',
              textAlign: 'left',
              cursor: 'pointer',
            }}
          >
            <div>
              <div style={{ fontSize: 13, fontWeight: active ? 700 : 600, color: active ? 'var(--fc-primary)' : 'var(--fc-text)' }}>
                {item.label}
              </div>
              {item.sub ? <div style={{ fontSize: 11, color: 'var(--fc-text-tertiary)', marginTop: 2 }}>{item.sub}</div> : null}
            </div>
            {active ? <GlyphIcon name='check' size={16} /> : null}
          </button>
        )
      })}
    </div>
  )
}
