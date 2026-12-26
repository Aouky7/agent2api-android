import { useMemo, useState } from 'react'
import type { StatsSummary } from '../../core/api'
import { formatCompact, formatNumber } from '../../core/format'
import { t } from '../../core/i18n'
import {
  buildCacheTrendRows,
  CHART_RATE,
  CHART_SPEED,
  CHART_TOKENS,
  formatRate,
  formatSpeed,
  summarizeCacheTrend,
} from '../../core/stats'
import { DashboardCard } from '../../ui/components'
import { CacheTrendChart, ChartToggle } from '../../ui/StatsCharts'

/** 近 24 小时缓存趋势：命中率 / Token / 输出速度，三者可按需显示。 */
export function CacheTrendCard({ stats }: { stats: StatsSummary }) {
  const hours = useMemo(() => stats.cacheTrend24h || [], [stats.cacheTrend24h])
  const rows = useMemo(() => buildCacheTrendRows(hours), [hours])
  const summary = useMemo(() => summarizeCacheTrend(hours), [hours])
  const [visible, setVisible] = useState({ rate: true, tokens: true, speed: true })
  const [selectedHour, setSelectedHour] = useState<string | null>(null)

  if (!rows.length) {
    return (
      <DashboardCard icon='clock' title={t('近 24 小时缓存趋势')} subtitle={t('按本地整点统计')}>
        <div className='fc-stat-empty'>{t('暂无缓存趋势数据')}</div>
      </DashboardCard>
    )
  }

  const hasRate = rows.some(row => row.rate !== null)
  const hasTokens = rows.some(row => row.tokens !== null)
  const hasSpeed = rows.some(row => row.speed !== null)

  let activeIndex = selectedHour ? rows.findIndex(row => row.hour === selectedHour) : -1
  if (activeIndex < 0) {
    activeIndex = rows.length - 1
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      const row = rows[index]
      if (row.rate !== null || row.tokens !== null || row.speed !== null) {
        activeIndex = index
        break
      }
    }
  }
  const selectedRow = activeIndex >= 0 ? rows[activeIndex] : null

  const toggle = (key: 'rate' | 'tokens' | 'speed') => {
    setVisible(previous => {
      const next = { ...previous, [key]: !previous[key] }
      const active = Number(next.rate && hasRate) + Number(next.tokens && hasTokens) + Number(next.speed && hasSpeed)
      return active > 0 ? next : previous
    })
  }

  return (
    <DashboardCard icon='clock' title={t('近 24 小时缓存趋势')} subtitle={t('按本地整点统计')}>
      <div className='fc-cache-trend-stats'>
        <div className='fc-cache-trend-stat'>
          <span>{t('最近整点命中率')}</span>
          <strong>{summary.latestRate}</strong>
        </div>
        <div className='fc-cache-trend-stat'>
          <span>{t('24 小时整体命中率')}</span>
          <strong>{summary.overallRate}</strong>
        </div>
        <div className='fc-cache-trend-stat'>
          <span>{t('24 小时总用量')}</span>
          <strong>{summary.totalTokens}</strong>
        </div>
        <div className='fc-cache-trend-stat'>
          <span>{t('24 小时请求数')}</span>
          <strong>{summary.requests}</strong>
        </div>
        <div className='fc-cache-trend-stat is-wide'>
          <span>{t('24 小时平均速度')}</span>
          <strong>{summary.avgSpeed}</strong>
        </div>
      </div>

      <CacheTrendChart
        rows={rows}
        visible={visible}
        selectedIndex={activeIndex >= 0 ? activeIndex : null}
        onSelect={index => setSelectedHour(rows[index]?.hour ?? null)}
      />

      <div className='fc-chart-toggles'>
        {hasRate ? (
          <ChartToggle label={t('缓存命中率')} color={CHART_RATE} active={visible.rate} onClick={() => toggle('rate')} />
        ) : null}
        {hasTokens ? (
          <ChartToggle label={t('总 Token')} color={CHART_TOKENS} active={visible.tokens} onClick={() => toggle('tokens')} />
        ) : null}
        {hasSpeed ? (
          <ChartToggle label={t('输出速度')} color={CHART_SPEED} active={visible.speed} onClick={() => toggle('speed')} />
        ) : null}
      </div>

      {selectedRow ? (
        <div className='fc-cache-readout'>
          <strong>{selectedRow.label}</strong>
          {selectedRow.inputTokens > 0 ? (
            <span>{t('命中率 {rate}', { rate: formatRate(selectedRow.rate) })}</span>
          ) : null}
          {selectedRow.tokens !== null ? (
            <span>{t('总 Token {value}', { value: formatCompact(selectedRow.tokens) })}</span>
          ) : null}
          {selectedRow.speed !== null ? (
            <span>{t('输出速度 {value}', { value: formatSpeed(selectedRow.speed) })}</span>
          ) : null}
          <span>{t('请求数 {n}', { n: formatNumber(selectedRow.requests) })}</span>
        </div>
      ) : null}
    </DashboardCard>
  )
}
