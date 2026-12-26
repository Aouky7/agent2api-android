import { useMemo, useState } from 'react'
import type { StatsSummary } from '../../core/api'
import { formatCompact, formatNumber } from '../../core/format'
import { t } from '../../core/i18n'
import { buildDonutView, formatShare, type DonutView } from '../../core/stats'
import { DashboardCard } from '../../ui/components'

function DonutBlock({ view, emptyText }: { view: DonutView | null; emptyText: string }) {
  const [activeKey, setActiveKey] = useState<string | null>(null)

  if (!view) return <div className='fc-stat-empty'>{emptyText}</div>

  const { rows, slices, total } = view
  const activeRow = activeKey ? rows.find(row => row.key === activeKey) || null : null
  const activeSlice = activeKey
    ? slices.find(slice => slice.key === activeKey || slice.members?.some(member => member.key === activeKey)) || null
    : null
  const other = slices.find(slice => slice.members) || null

  const centerName = activeRow
    ? activeRow.name
    : activeKey === '__other__' && other
      ? other.name
      : t('总 Token')
  const centerValue = activeRow ? activeRow.tokens : activeKey === '__other__' && other ? other.value : total
  const centerSub = activeRow
    ? formatShare(activeRow.percentage)
    : activeKey === '__other__' && other
      ? formatShare(other.value / total)
      : t('全部用量')

  const radius = 82
  const circumference = 2 * Math.PI * radius
  const gap = slices.length > 1 ? 3 : 0
  let offset = 0

  return (
    <div className='fc-donut-block'>
      <div className='fc-donut-figure'>
        <svg
          className='fc-donut-svg'
          viewBox='0 0 240 240'
          role='img'
          aria-label={t('环形图')}
        >
          <circle cx='120' cy='120' r={radius} fill='none' stroke='var(--fc-inset)' strokeWidth={28} />
          {slices.map(slice => {
            const length = total > 0 ? (slice.value / total) * circumference : 0
            const dash = Math.max(0.6, length - gap)
            const start = offset
            offset += length
            const dim = activeSlice !== null && activeSlice.key !== slice.key
            const selected = activeSlice !== null && activeSlice.key === slice.key
            return (
              <circle
                key={slice.key}
                cx='120'
                cy='120'
                r={radius}
                fill='none'
                stroke={slice.color}
                strokeWidth={selected ? 31 : 28}
                strokeDasharray={`${dash} ${Math.max(0, circumference - dash)}`}
                strokeDashoffset={-start}
                transform='rotate(-90 120 120)'
                opacity={dim ? 0.28 : 1}
                style={{ cursor: 'pointer', transition: 'opacity 160ms ease, stroke-width 160ms ease' }}
                onClick={() => setActiveKey(previous => (previous === slice.key ? null : slice.key))}
              />
            )
          })}
        </svg>
        <div className='fc-donut-center'>
          <span className='fc-donut-center-name' title={centerName}>{centerName}</span>
          <strong className='fc-donut-center-value'>{formatCompact(centerValue)}</strong>
          <span className='fc-donut-center-sub'>{centerSub}</span>
        </div>
      </div>

      {other ? (
        <p className='fc-donut-caption'>
          {t('其他 {pct} · {n} 项，仅在饼图合并', {
            pct: formatShare(other.value / total),
            n: formatNumber(other.members?.length || 0),
          })}
        </p>
      ) : null}

      <div className='fc-donut-legend' aria-label={t('用量列表')}>
        {rows.map(row => {
          const active = activeRow?.key === row.key
          return (
            <button
              key={row.key}
              type='button'
              className={`fc-donut-row ${active ? 'is-active' : ''}`}
              aria-pressed={active}
              onClick={() => setActiveKey(previous => (previous === row.key ? null : row.key))}
            >
              <span className='fc-donut-dot' style={{ background: row.color }} />
              <span className='fc-donut-name' title={row.name}>{row.name}</span>
              <span className='fc-donut-tokens'>
                {formatCompact(row.tokens)}
                <small>{formatNumber(row.requests)} 次</small>
              </span>
              <span className='fc-donut-percent'>{formatShare(row.percentage)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** 用量分布：模型 / 提供商两张环形图 + 完整列表。 */
export function UsageDistribution({ stats }: { stats: StatsSummary }) {
  const modelView = useMemo(
    () => buildDonutView(stats.models, t('未知模型'), { thresholdPercent: 1 }),
    [stats.models],
  )
  const providerView = useMemo(
    () => buildDonutView(stats.providers, t('未知'), { thresholdPercent: 1, providers: true }),
    [stats.providers],
  )

  return (
    <>
      <div className='fc-stat-section-head'>
        <h2>{t('用量分布')}</h2>
        <span>{t('按 Token 统计')}</span>
      </div>

      <DashboardCard
        icon='cube'
        title={t('模型用量')}
        subtitle={t('按 Token 用量从多到少')}
        trailing={<span className='fc-stat-meta'>{t('{n} 个模型', { n: formatNumber(modelView?.rows.length || 0) })}</span>}
      >
        <DonutBlock view={modelView} emptyText={t('所选范围内还没有模型用量')} />
      </DashboardCard>

      <DashboardCard
        icon='server'
        title={t('提供商用量')}
        subtitle={t('按 Token 用量从多到少')}
        trailing={<span className='fc-stat-meta'>{t('{n} 家提供商', { n: formatNumber(providerView?.rows.length || 0) })}</span>}
      >
        <DonutBlock view={providerView} emptyText={t('所选范围内还没有请求记录')} />
      </DashboardCard>
    </>
  )
}
