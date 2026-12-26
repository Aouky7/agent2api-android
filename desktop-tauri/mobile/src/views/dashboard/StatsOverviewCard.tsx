import { useMemo } from 'react'
import type { StatsSummary } from '../../core/api'
import { formatCompact, formatNumber } from '../../core/format'
import { t } from '../../core/i18n'
import { formatCost, switchPricingCurrency, usePricingDisplay } from '../../core/pricing'
import { formatRate, amount, measured, tokensOf } from '../../core/stats'

/** 统计概览（Web 报表首屏）：五格读数 + 活跃天数 / 连续天数 / Top 模型。 */
export function StatsOverviewCard({ stats }: { stats: StatsSummary }) {
  const pricing = usePricingDisplay()
  const overview = stats.overview
  const requests = amount(overview?.requests)
  const successful = amount(overview?.successful)
  const successRate = requests > 0 ? successful / requests : null
  const tokens = amount(overview?.tokens ?? tokensOf(overview || {}))
  const promptTokens = measured(overview?.promptTokens)
  const cacheRead = measured(overview?.cacheReadTokens)
  const cachedRate = promptTokens && cacheRead !== null ? cacheRead / promptTokens : null
  const costUsd = amount(overview?.costUsd)
  const unpriced = amount(overview?.unpricedRequests)
  const days = stats.dailyTrend?.length || 0
  const topModel = overview?.topModel

  const costSub = useMemo(() => {
    if (unpriced > 0) return t('另有 {n} 次未匹配到定价', { n: formatNumber(unpriced) })
    if (pricing.currency === 'cny') {
      return t('约合 ${usd} · 汇率 {rate}', { usd: costUsd.toFixed(2), rate: pricing.exchangeRate.toFixed(2) })
    }
    return t('按模型官方/自定义单价估算')
  }, [unpriced, pricing.currency, pricing.exchangeRate, costUsd])

  return (
    <section className='fc-overview-card' aria-label={t('统计概览')}>
      <div className='fc-overview-grid'>
        <div className='fc-overview-cell'>
          <div className='fc-overview-label'>{t('总 Token')}</div>
          <div className='fc-overview-value'>{formatCompact(tokens)}</div>
          <div className='fc-overview-sub'>{t('输入 + 输出')}</div>
        </div>

        <div className='fc-overview-cell'>
          <div className='fc-overview-label-row'>
            <span className='fc-overview-label'>{t('预估费用')}</span>
            <span className='fc-cost-currency' role='group' aria-label={t('计价货币')}>
              {(['usd', 'cny'] as const).map(code => {
                const active = pricing.currency === code
                return (
                  <button
                    key={code}
                    type='button'
                    className={active ? 'is-active' : ''}
                    aria-pressed={active}
                    onClick={() => void switchPricingCurrency(code)}
                  >
                    {code === 'usd' ? '$' : '¥'}
                  </button>
                )
              })}
            </span>
          </div>
          <div className='fc-overview-value'>{formatCost(costUsd, pricing.currency, pricing.exchangeRate)}</div>
          <div className='fc-overview-sub'>{costSub}</div>
        </div>

        <div className='fc-overview-cell'>
          <div className='fc-overview-label'>{t('总请求数')}</div>
          <div className='fc-overview-value'>{formatNumber(requests)}</div>
          <div className='fc-overview-sub'>{t('{n} 次请求', { n: formatNumber(requests) })}</div>
        </div>

        <div className='fc-overview-cell'>
          <div className='fc-overview-label'>{t('成功请求数')}</div>
          <div className='fc-overview-value'>{formatNumber(successful)}</div>
          <div className='fc-overview-sub'>
            {t('成功率 {rate} · 失败 {n} 次', {
              rate: successRate === null ? '—' : formatRate(successRate),
              n: formatNumber(Math.max(0, requests - successful)),
            })}
          </div>
        </div>

        <div className='fc-overview-cell is-wide'>
          <div className='fc-overview-label'>{t('缓存读取')}</div>
          <div className='fc-overview-value'>{cacheRead === null ? '—' : formatCompact(cacheRead)}</div>
          <div className='fc-overview-sub'>
            {cacheRead === null
              ? t('历史明细不完整')
              : cachedRate === null
                ? t('输入 Token 明细不完整')
                : t('占输入 Token 的 {rate}', { rate: formatRate(cachedRate) })}
          </div>
        </div>
      </div>

      <div className='fc-overview-footer'>
        <div className='fc-overview-fact'>
          <span>{t('活跃天数')}</span>
          <strong>{formatNumber(amount(overview?.activeDays))}</strong>
          <small>/ {formatNumber(days)}</small>
        </div>
        <div className='fc-overview-fact'>
          <span>{t('当前连续天数')}</span>
          <strong>{formatNumber(amount(overview?.streak))}</strong>
        </div>
        <div className='fc-overview-fact is-wide'>
          <span>{t('Top 模型')}</span>
          <strong title={topModel?.model || undefined}>
            {topModel?.model || '—'}
          </strong>
          {topModel ? (
            <small>
              {formatCompact(amount(topModel.tokens))} · {formatRate(topModel.percentage)}
            </small>
          ) : null}
        </div>
      </div>
    </section>
  )
}
