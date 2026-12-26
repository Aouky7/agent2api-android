import { useEffect, useMemo, useRef, useState } from 'react'
import type { StatsSummary } from '../../core/api'
import { formatNumber } from '../../core/format'
import { t } from '../../core/i18n'
import { usePricingDisplay } from '../../core/pricing'
import {
  buildDailyHeatmap,
  buildMonthlyHeatmap,
  buildWeeklyHeatmap,
  type DailyHeatmapView,
  type HeatCell,
  type HeatGranularity,
  type HeatMetric,
  type YearHeatmapView,
} from '../../core/stats'
import { DashboardCard, SegmentedControl, TonalChip } from '../../ui/components'

function cellButton(cell: HeatCell, selectedKey: string | null, onSelect: (key: string) => void, size: number) {
  return (
    <button
      key={cell.key}
      type='button'
      className={`fc-heat-cell level-${cell.level} ${selectedKey === cell.key ? 'is-selected' : ''}`}
      style={{ width: size, height: size }}
      aria-label={cell.label}
      title={cell.label}
      onClick={() => onSelect(cell.key)}
    />
  )
}

/** 用量热力图：按天（近一年）/ 按周 / 按月，指标可切 Token、请求、费用。 */
export function ActivityHeatmapCard({ stats }: { stats: StatsSummary }) {
  const pricing = usePricingDisplay()
  const [granularity, setGranularity] = useState<HeatGranularity>('day')
  const [metric, setMetric] = useState<HeatMetric>('tokens')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const dayView = useMemo(
    () => buildDailyHeatmap(stats.heatmap, metric, pricing.currency, pricing.exchangeRate),
    [stats.heatmap, metric, pricing.currency, pricing.exchangeRate],
  )
  const weekView = useMemo(
    () => buildWeeklyHeatmap(stats.heatmapWeeks, metric, pricing.currency, pricing.exchangeRate),
    [stats.heatmapWeeks, metric, pricing.currency, pricing.exchangeRate],
  )
  const monthView = useMemo(
    () => buildMonthlyHeatmap(stats.heatmapMonths, metric, pricing.currency, pricing.exchangeRate),
    [stats.heatmapMonths, metric, pricing.currency, pricing.exchangeRate],
  )

  const activeView: DailyHeatmapView | YearHeatmapView | null = granularity === 'day'
    ? dayView
    : granularity === 'week'
      ? weekView
      : monthView

  const selectedCell = useMemo(() => {
    if (!selectedKey) return null
    if (granularity === 'day' && dayView) {
      for (const column of dayView.columns) {
        for (const cell of column) if (cell?.key === selectedKey) return cell
      }
      return null
    }
    const yearView = granularity === 'week' ? weekView : monthView
    if (yearView) {
      for (const row of yearView.years) {
        for (const cell of row.cells) if (cell.key === selectedKey) return cell
      }
    }
    return null
  }, [selectedKey, granularity, dayView, weekView, monthView])

  useEffect(() => {
    const node = scrollRef.current
    if (node) node.scrollLeft = node.scrollWidth
  }, [granularity, metric, activeView])

  const streak = Number(stats.overview?.streak) || 0
  const subtitle = granularity === 'day'
    ? t('近 1 年 · 按天')
    : granularity === 'week'
      ? t('按周聚合 · 每年 52 周')
      : t('按月聚合 · 每年 12 个月')

  const granularityOptions = [
    { id: 'day' as HeatGranularity, label: t('按天') },
    { id: 'week' as HeatGranularity, label: t('按周') },
    { id: 'month' as HeatGranularity, label: t('按月') },
  ]
  const metricOptions = [
    { id: 'tokens' as HeatMetric, label: t('Token') },
    { id: 'requests' as HeatMetric, label: t('请求') },
    { id: 'costUsd' as HeatMetric, label: t('费用') },
  ]

  return (
    <DashboardCard
      icon='calendar'
      title={t('用量热力图')}
      subtitle={subtitle}
      trailing={streak > 0 ? <TonalChip tone='primary'>{t('连续 {n} 天', { n: formatNumber(streak) })}</TonalChip> : undefined}
    >
      <SegmentedControl
        inCard
        options={granularityOptions}
        value={granularity}
        onChange={next => {
          setGranularity(next)
          setSelectedKey(null)
        }}
      />
      <SegmentedControl
        inCard
        options={metricOptions}
        value={metric}
        onChange={next => {
          setMetric(next)
          setSelectedKey(null)
        }}
      />

      <div className='fc-heatmap-readout'>
        {selectedCell ? selectedCell.label : t('点按格子查看读数 · 可左右滑动')}
      </div>

      {!activeView ? (
        <div className='fc-stat-empty'>{t('暂无热力图数据')}</div>
      ) : granularity === 'day' && dayView ? (
        <div className='fc-heatmap-day'>
          <div className='fc-heatmap-side' aria-hidden='true'>
            <span className='fc-heatmap-side-spacer' />
            {[t('一'), '', t('三'), '', t('五'), '', t('日')].map((label, index) => (
              <span key={`${label}-${index}`} className='fc-heatmap-side-label'>{label}</span>
            ))}
          </div>
          <div className='fc-heatmap-scroll' ref={scrollRef}>
            <div className='fc-heatmap-months' style={{ width: Math.max(0, dayView.columns.length * 14 - 3) }}>
              {dayView.months.map(month => (
                <span key={`${month.col}-${month.text}`} style={{ left: month.col * 14 }}>{month.text}</span>
              ))}
            </div>
            <div
              className='fc-heatmap-day-grid'
              style={{
                gridTemplateColumns: `repeat(${dayView.columns.length}, 11px)`,
                gridTemplateRows: 'repeat(7, 11px)',
              }}
            >
              {dayView.columns.flatMap((column, colIndex) => column.map((cell, rowIndex) => (
                cell
                  ? cellButton(cell, selectedKey, setSelectedKey, 11)
                  : <span key={`empty-${colIndex}-${rowIndex}`} className='fc-heat-cell is-empty' style={{ width: 11, height: 11 }} />
              )))}
            </div>
          </div>
        </div>
      ) : (
        <div className='fc-heatmap-year-wrap'>
          <div className='fc-heatmap-year-labels' aria-hidden='true'>
            {(activeView as YearHeatmapView).years.map(row => (
              <span key={row.year}>{row.year}</span>
            ))}
          </div>
          <div className='fc-heatmap-scroll' ref={scrollRef}>
            <div className='fc-heatmap-year-rows'>
              {(activeView as YearHeatmapView).years.map(row => (
                <div
                  key={row.year}
                  className='fc-heatmap-year-row'
                  style={{ gridTemplateColumns: `repeat(${row.cells.length}, 10px)` }}
                >
                  {row.cells.map(cell => cellButton(cell, selectedKey, setSelectedKey, 10))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeView ? (
        <div className='fc-heat-legend' aria-hidden='true'>
          <span>{t('少')}</span>
          {[0, 1, 2, 3, 4].map(level => <i key={level} className={`fc-heat-cell level-${level}`} />)}
          <span>{t('多')}</span>
        </div>
      ) : null}
    </DashboardCard>
  )
}
