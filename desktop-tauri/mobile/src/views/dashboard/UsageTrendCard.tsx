import { useEffect, useMemo, useState } from 'react'
import type { StatsSummary } from '../../core/api'
import { formatCompact, formatNumber } from '../../core/format'
import { t } from '../../core/i18n'
import { formatCost, usePricingDisplay } from '../../core/pricing'
import {
  buildTrendView,
  dayLabel,
  formatRate,
  formatShare,
  trendOptionLabel,
  trendOptions,
  type TrendDimension,
  type TrendMetric,
} from '../../core/stats'
import { DashboardCard, SegmentedControl } from '../../ui/components'
import { GlyphIcon } from '../../ui/icons'
import { PickerSheet } from '../../ui/pickers'
import { TrendChart } from '../../ui/StatsCharts'

/** 用量趋势：按日、按维度（模型 / 客户端 / API Key）、按指标（Token / 请求）与柱/线切换。 */
export function UsageTrendCard({ stats }: { stats: StatsSummary }) {
  const pricing = usePricingDisplay()
  const [dimension, setDimension] = useState<TrendDimension>('models')
  const [metric, setMetric] = useState<TrendMetric>('tokens')
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar')
  const [selected, setSelected] = useState('__all__')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)

  const options = useMemo(() => trendOptions(stats, dimension), [stats, dimension])
  const view = useMemo(
    () => buildTrendView(stats, dimension, metric, selected),
    [stats, dimension, metric, selected],
  )
  const selectedLabel = trendOptionLabel(stats, dimension, selected)

  useEffect(() => {
    if (selected !== '__all__' && !options.some(option => option.id === selected)) {
      setSelected('__all__')
    }
  }, [options, selected])

  const days = view.days
  let activeIndex = -1
  if (days.length) {
    const matched = selectedDate ? days.findIndex(day => day.date === selectedDate) : -1
    if (matched >= 0) {
      activeIndex = matched
    } else {
      activeIndex = days.length - 1
      for (let index = days.length - 1; index >= 0; index -= 1) {
        if (days[index].total > 0) {
          activeIndex = index
          break
        }
      }
    }
  }
  const day = activeIndex >= 0 ? days[activeIndex] : null

  const metricOptions = [
    { id: 'tokens' as const, label: t('Token 用量') },
    { id: 'requests' as const, label: t('请求数') },
  ]
  const typeOptions = [
    { id: 'bar' as const, label: t('柱状') },
    { id: 'line' as const, label: t('折线') },
  ]
  const dimensionOptions = [
    { id: 'models' as const, label: t('模型') },
    { id: 'clients' as const, label: t('客户端') },
    { id: 'apiKeys' as const, label: t('API Key') },
  ]

  const totalText = metric === 'tokens'
    ? `${formatCompact(view.total)} Token`
    : `${formatNumber(view.total)} 次`
  const averageText = metric === 'tokens'
    ? `${formatCompact(view.average)} Token`
    : formatNumber(Math.round(view.average))
  const legend = view.legend

  return (
    <DashboardCard icon='activity' title={t('用量趋势')} subtitle={t('按日统计')}>
      <div className='fc-stat-control-row'>
        <SegmentedControl inCard options={metricOptions} value={metric} onChange={setMetric} />
        <SegmentedControl inCard options={typeOptions} value={chartType} onChange={setChartType} />
      </div>

      <div className='fc-stat-control-row'>
        <SegmentedControl
          inCard
          options={dimensionOptions}
          value={dimension}
          onChange={next => {
            setDimension(next)
            setSelected('__all__')
          }}
        />
      </div>

      <button type='button' className='fc-stat-filter-btn' onClick={() => setPickerOpen(true)}>
        <span className='fc-stat-filter-label'>{t('统计项')}</span>
        <span className='fc-stat-filter-value'>
          {selected === '__all__' ? t('全部') : selectedLabel || t('全部')}
        </span>
        <GlyphIcon name='chevron-down' size={15} />
      </button>

      <div className='fc-chart-readout'>
        <strong>{totalText}</strong>
        <span>
          {t('日均 {value}', { value: averageText })}
          {' · '}
          {t('预估费用 {cost}', { cost: formatCost(view.totals.costUsd, pricing.currency, pricing.exchangeRate) })}
          {' · '}
          {t('成功率 {rate}', { rate: formatRate(view.totals.successRate) })}
        </span>
      </div>

      <TrendChart
        days={days}
        metric={metric}
        chartType={chartType}
        selectedIndex={activeIndex >= 0 ? activeIndex : null}
        onSelect={index => setSelectedDate(days[index]?.date ?? null)}
      />

      <div className='fc-chart-footer'>
        <div className='fc-trend-legend'>
          {chartType === 'bar' ? (
            <>
              {legend.slice(0, 5).map(item => (
                <span key={item.name} className='fc-trend-legend-item' title={item.name}>
                  <i style={{ background: item.color }} />
                  <span>{item.name}</span>
                </span>
              ))}
              {legend.length > 5 ? <span>{t('另 {n} 项', { n: legend.length - 5 })}</span> : null}
            </>
          ) : (
            <span className='fc-trend-legend-item'>
              <i style={{ background: 'var(--fc-primary)' }} />
              <span>{t('合计')}</span>
            </span>
          )}
          <span className='fc-trend-legend-item'>
            <i className='is-dashed' />
            <span>{t('日均')}</span>
          </span>
        </div>
        <span>{t('点按图表查看当天分项')}</span>
      </div>

      {day ? (
        <div className='fc-trend-detail'>
          <div className='fc-trend-detail-head'>
            <strong>{dayLabel(day.date)}</strong>
            <span>
              {metric === 'tokens'
                ? `${formatCompact(day.total)} Token`
                : `${formatNumber(day.total)} 次`}
            </span>
          </div>
          <div className='fc-trend-detail-meta'>
            <span>{t('请求数 {n}', { n: formatNumber(day.requests) })}</span>
            <span>{t('成功率 {rate}', { rate: formatRate(day.successRate) })}</span>
            <span>{t('预估费用 {cost}', { cost: formatCost(day.costUsd, pricing.currency, pricing.exchangeRate) })}</span>
          </div>
          {day.breakdown.length > 0 ? (
            <div className='fc-trend-breakdown'>
              {day.breakdown.slice(0, 6).map(item => (
                <div key={item.name} className='fc-trend-breakdown-row'>
                  <i style={{ background: item.color }} />
                  <span className='fc-trend-breakdown-name' title={item.name}>{item.name}</span>
                  <span className='fc-trend-breakdown-value'>
                    {metric === 'tokens' ? formatCompact(item.value) : formatNumber(item.value)}
                  </span>
                  <span className='fc-trend-breakdown-share'>
                    {formatShare(day.total > 0 ? item.value / day.total : 0)}
                  </span>
                </div>
              ))}
              {day.breakdown.length > 6 ? (
                <div className='fc-trend-breakdown-more'>
                  {t('另有 {n} 项', { n: day.breakdown.length - 6 })}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {pickerOpen ? (
        <PickerSheet
          open
          title={t('筛选统计项目')}
          options={options.map(option => ({ value: option.id, label: option.label }))}
          value={selected}
          searchable
          searchPlaceholder={t('搜索')}
          emptyTitle={t('没有匹配的项目')}
          onSelect={value => {
            setSelected(value)
            setPickerOpen(false)
          }}
          onClose={() => setPickerOpen(false)}
        />
      ) : null}
    </DashboardCard>
  )
}
