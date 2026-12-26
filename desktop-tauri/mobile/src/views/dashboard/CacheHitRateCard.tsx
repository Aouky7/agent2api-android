import type { StatsSummary } from '../../core/api'
import { formatCompact } from '../../core/format'
import { t } from '../../core/i18n'
import { amount, formatRate } from '../../core/stats'
import { DashboardCard } from '../../ui/components'

const WINDOWS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'last10m', label: '近 10 分钟' },
  { key: 'last1h', label: '近 1 小时' },
  { key: 'last24h', label: '近 24 小时' },
  { key: 'last7d', label: '近 7 天' },
]

function toneOf(rate: number | null): string {
  if (rate === null) return 'is-muted'
  if (rate >= 0.8) return 'is-success'
  if (rate >= 0.4) return 'is-warning'
  return 'is-danger'
}

/** 缓存命中率：四个时间窗口，命中率 = 缓存读取 ÷ 输入 Token（不夹到 100%）。 */
export function CacheHitRateCard({ stats }: { stats: StatsSummary }) {
  const rates = stats.cacheRates
  const cells = WINDOWS.map(item => {
    const window = rates?.[item.key]
    const input = amount(window?.inputTokens)
    const hit = amount(window?.hitTokens)
    const rate = input > 0 && typeof window?.rate === 'number' && Number.isFinite(window.rate) ? window.rate : null
    return { ...item, input, hit, rate }
  })

  return (
    <DashboardCard icon='bolt' title={t('缓存命中率')} subtitle={t('缓存读取 ÷ 输入 Token · 按时间窗')}>
      {!rates ? (
        <div className='fc-stat-empty'>{t('当前网关未返回缓存窗口数据')}</div>
      ) : (
        <div className='fc-cache-grid'>
          {cells.map(cell => (
            <div key={cell.key} className={`fc-cache-cell ${toneOf(cell.rate)}`}>
              <div className='fc-cache-cell-label'>{t(cell.label)}</div>
              <div className='fc-cache-cell-value'>{cell.input > 0 ? formatRate(cell.rate) : '—'}</div>
              <div className='fc-cache-meter' aria-hidden='true'>
                <span style={{ width: `${cell.rate === null ? 0 : Math.min(100, Math.max(0, cell.rate * 100))}%` }} />
              </div>
              <div className='fc-cache-cell-sub'>
                {t('命中 {hit} / 输入 {input}', {
                  hit: formatCompact(cell.hit),
                  input: formatCompact(cell.input),
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardCard>
  )
}
