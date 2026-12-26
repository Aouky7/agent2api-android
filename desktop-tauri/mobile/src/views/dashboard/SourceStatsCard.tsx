import { useEffect, useMemo, useState } from 'react'
import {
  fetchStatsSummary,
  type StatsDimension,
  type StatsOrigin,
  type StatsRange,
  type StatsSummary,
} from '../../core/api'
import { formatCompact, formatNumber } from '../../core/format'
import { t } from '../../core/i18n'
import { formatCost, usePricingDisplay } from '../../core/pricing'
import { amount, dimensionName, formatRate, formatShare, tokensOf } from '../../core/stats'
import { BottomSheet, DashboardCard, SegmentedControl } from '../../ui/components'
import { GlyphIcon, type IconName } from '../../ui/icons'

export type SourceStatsQuery = {
  range: StatsRange
  origin: StatsOrigin
  startDate?: string
  endDate?: string
}

type SourceKind = 'clients' | 'clientIps' | 'apiKeys'
type SourceSort = 'tokens' | 'requests'

function kindLabel(kind: SourceKind): string {
  if (kind === 'clients') return t('客户端')
  if (kind === 'clientIps') return t('客户端 IP')
  return t('API Key')
}

function kindIcon(kind: SourceKind): IconName {
  if (kind === 'clients') return 'globe'
  if (kind === 'clientIps') return 'server'
  return 'key'
}

function sourceName(row: StatsDimension, kind: SourceKind): string {
  if (kind === 'clients') return dimensionName(row, 'clients')
  if (kind === 'apiKeys') return dimensionName(row, 'apiKeys')
  return String(row.label ?? row.id ?? '').trim() || t('未记录 IP')
}

function modelName(row: StatsDimension): string {
  return String(row.label ?? row.model ?? '').trim() || t('未知模型')
}

function stateLabel(row: StatsDimension): string {
  if (row.source !== 'key') return ''
  return row.state === 'enabled' ? t('启用') : row.state === 'disabled' ? t('停用') : t('已删除')
}

function sortRows(rows: StatsDimension[], sort: SourceSort): StatsDimension[] {
  const main = (row: StatsDimension) => sort === 'requests' ? amount(row.requests) : tokensOf(row)
  const other = (row: StatsDimension) => sort === 'requests' ? tokensOf(row) : amount(row.requests)
  return [...rows].sort((a, b) => main(b) - main(a) || other(b) - other(a)
    || String(a.filterValue || a.id || '').localeCompare(String(b.filterValue || b.id || '')))
}

function detailRows(
  rows: StatsDimension[] | undefined,
  kind: 'clients' | 'apiKeys' | 'models',
): Array<{ key: string; name: string; tokens: number; requests: number }> {
  const list = (Array.isArray(rows) ? rows : [])
    .map((row, index) => ({
      key: `${index}-${row.id || row.model || row.filterValue || ''}`,
      name: kind === 'models' ? modelName(row) : dimensionName(row, kind),
      tokens: tokensOf(row),
      requests: amount(row.requests),
    }))
    .filter(row => row.tokens > 0 || row.requests > 0)
    .sort((a, b) => b.tokens - a.tokens || b.requests - a.requests)
  return list
}

function DetailList({ title, rows }: { title: string; rows: Array<{ key: string; name: string; tokens: number; requests: number }> }) {
  const total = rows.reduce((sum, row) => sum + row.tokens, 0)
  const shown = rows.slice(0, 8)
  return (
    <div className='fc-source-detail-section'>
      <div className='fc-source-detail-title'>{title}</div>
      {shown.length ? (
        <div className='fc-source-detail-list'>
          {shown.map(row => (
            <div key={row.key} className='fc-source-detail-row'>
              <span className='fc-source-detail-name' title={row.name}>{row.name}</span>
              <span className='fc-source-detail-value'>
                {formatCompact(row.tokens)}
                {total > 0 ? <small>{formatShare(row.tokens / total)}</small> : null}
              </span>
            </div>
          ))}
          {rows.length > shown.length ? (
            <div className='fc-source-detail-more'>{t('另 {n} 项', { n: rows.length - shown.length })}</div>
          ) : null}
        </div>
      ) : (
        <div className='fc-source-detail-empty'>{t('没有可恢复的维度明细')}</div>
      )}
    </div>
  )
}

/** 调用来源透视：客户端 / 客户端 IP / API Key，按 Token 或请求数排序，点按查看明细。 */
export function SourceStatsCard({ stats, query }: { stats: StatsSummary; query: SourceStatsQuery }) {
  const pricing = usePricingDisplay()
  const clientRows = Array.isArray(stats.clients) ? stats.clients : null
  const ipRows = Array.isArray(stats.clientIps) ? stats.clientIps : null
  const keyRows = Array.isArray(stats.apiKeys) ? stats.apiKeys : null
  const kinds: SourceKind[] = []
  if (clientRows) kinds.push('clients')
  if (ipRows) kinds.push('clientIps')
  if (keyRows) kinds.push('apiKeys')

  const [kind, setKind] = useState<SourceKind>('clients')
  const [sort, setSort] = useState<SourceSort>('tokens')
  const [expanded, setExpanded] = useState(false)
  const [target, setTarget] = useState<{ row: StatsDimension; kind: SourceKind } | null>(null)
  const [detail, setDetail] = useState<StatsSummary | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [detailRetryTick, setDetailRetryTick] = useState(0)

  const activeKind: SourceKind = kinds.includes(kind) ? kind : (kinds[0] || 'clients')
  const rawRows = activeKind === 'clients' ? (clientRows || []) : activeKind === 'clientIps' ? (ipRows || []) : (keyRows || [])
  const sorted = useMemo(() => sortRows(rawRows, sort), [rawRows, sort])
  const totalMetric = useMemo(
    () => sorted.reduce((sum, row) => sum + (sort === 'requests' ? amount(row.requests) : tokensOf(row)), 0),
    [sorted, sort],
  )

  useEffect(() => {
    if (!target) return
    if (target.kind === 'clientIps') {
      setDetail(null)
      setDetailLoading(false)
      setDetailError('')
      return
    }
    const controller = new AbortController()
    setDetail(null)
    setDetailError('')
    setDetailLoading(true)
    const row = target.row
    fetchStatsSummary(query.range, controller.signal, {
      origin: query.origin,
      view: 'sourceDetail',
      ...(query.range === 'custom' && query.startDate && query.endDate
        ? { startDate: query.startDate, endDate: query.endDate }
        : {}),
      ...(target.kind === 'clients'
        ? { client: row.id ? row.id : '__unknown__' }
        : { apiKey: row.filterValue || 'unknown' }),
    })
      .then(data => {
        if (controller.signal.aborted) return
        setDetail(data)
      })
      .catch(error => {
        if (controller.signal.aborted) return
        setDetailError(error instanceof Error ? error.message : t('读取明细失败'))
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false)
      })
    return () => controller.abort()
  }, [target, query.range, query.origin, query.startDate, query.endDate, detailRetryTick])

  if (!kinds.length) return null

  const kindOptions = kinds.map(item => ({ id: item, label: kindLabel(item) }))
  const sortOptions = [
    { id: 'tokens' as SourceSort, label: t('按 Token') },
    { id: 'requests' as SourceSort, label: t('按请求数') },
  ]
  const shown = expanded ? sorted : sorted.slice(0, 8)

  const targetRow = target?.row || null
  const clientDetail = target?.kind === 'clients' ? detail?.clientDetail || null : null
  const apiKeyDetail = target?.kind === 'apiKeys' ? detail?.apiKeyDetail || null : null
  const detailModels = detailRows(clientDetail?.models || apiKeyDetail?.models, 'models')
  const detailClients = detailRows(apiKeyDetail?.clients, 'clients')
  const detailKeys = detailRows(clientDetail?.apiKeys, 'apiKeys')

  return (
    <DashboardCard
      icon='globe'
      title={t('调用来源透视')}
      subtitle={t('客户端 / 客户端 IP / API Key')}
      trailing={<span className='fc-stat-meta'>{t('{n} 项', { n: formatNumber(sorted.length) })}</span>}
    >
      {kindOptions.length > 1 ? (
        <div className='fc-stat-control-row'>
          <SegmentedControl
            inCard
            options={kindOptions}
            value={activeKind}
            onChange={next => {
              setKind(next)
              setExpanded(false)
            }}
          />
        </div>
      ) : null}
      <div className='fc-stat-control-row'>
        <SegmentedControl inCard options={sortOptions} value={sort} onChange={setSort} />
      </div>

      {!sorted.length ? (
        <div className='fc-stat-empty'>{t('所选范围内暂无请求')}</div>
      ) : (
        <div className='fc-source-list'>
          {shown.map((row, index) => {
            const value = sort === 'requests' ? amount(row.requests) : tokensOf(row)
            const percent = totalMetric > 0 ? (value / totalMetric) * 100 : 0
            const name = sourceName(row, activeKind)
            const state = stateLabel(row)
            return (
              <button
                key={`${row.id || row.filterValue || index}`}
                type='button'
                className='fc-source-row'
                onClick={() => setTarget({ row, kind: activeKind })}
              >
                <span className='fc-source-icon' aria-hidden='true'>
                  <GlyphIcon name={kindIcon(activeKind)} size={15} />
                </span>
                <span className='fc-source-main'>
                  <span className='fc-source-line'>
                    <span className='fc-source-name' title={name}>{name}</span>
                    {state ? <span className={`fc-source-state is-${row.state || 'deleted'}`}>{state}</span> : null}
                    <span className='fc-source-value'>{sort === 'requests' ? t('{n} 次', { n: formatNumber(value) }) : formatCompact(value)}</span>
                  </span>
                  <span className='fc-source-meter-line'>
                    <span className='fc-source-meter' aria-hidden='true'>
                      <i style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
                    </span>
                    <span className='fc-source-percent'>{percent > 0 ? formatShare(percent / 100) : '0%'}</span>
                  </span>
                </span>
                <GlyphIcon name='chevron-right' size={14} className='fc-source-chevron' />
              </button>
            )
          })}
          {sorted.length > 8 ? (
            <button type='button' className='fc-source-more' onClick={() => setExpanded(previous => !previous)}>
              {expanded ? t('收起') : t('展开全部 {n} 项', { n: formatNumber(sorted.length) })}
            </button>
          ) : null}
        </div>
      )}

      <p className='fc-source-note'>{t('只统计已结束的生产请求；失败请求仍计入请求数，Token 用量沿用成功请求口径。')}</p>

      <BottomSheet
        open={Boolean(target)}
        title={targetRow ? sourceName(targetRow, target?.kind || activeKind) : t('来源详情')}
        onClose={() => setTarget(null)}
        footer={
          <button type='button' className='fc-btn' style={{ width: '100%' }} onClick={() => setTarget(null)}>
            {t('关闭')}
          </button>
        }
      >
        {target && targetRow ? (
          <>
            <div className='fc-source-detail-summary'>
              <div>
                <span>{t('总 Token')}</span>
                <strong>{formatCompact(tokensOf(targetRow))}</strong>
              </div>
              <div>
                <span>{t('请求数')}</span>
                <strong>{formatNumber(amount(targetRow.requests))}</strong>
              </div>
              <div>
                <span>{t('成功率')}</span>
                <strong>{formatRate(targetRow.successRate)}</strong>
              </div>
              <div>
                <span>{t('预估费用')}</span>
                <strong>{formatCost(amount(targetRow.costUsd), pricing.currency, pricing.exchangeRate)}</strong>
              </div>
            </div>
            <div className='fc-source-detail-meta'>
              {t('{kind} · 占总 Token 的 {pct}', {
                kind: kindLabel(target.kind),
                pct: formatShare(
                  sorted.reduce((sum, row) => sum + tokensOf(row), 0) > 0
                    ? tokensOf(targetRow) / sorted.reduce((sum, row) => sum + tokensOf(row), 0)
                    : 0,
                ),
              })}
            </div>

            {target.kind === 'clientIps' ? (
              <div className='fc-source-detail-empty'>{t('客户端 IP 维度只提供汇总读数。')}</div>
            ) : detailError ? (
              <div className='fc-source-detail-error'>
                <span>{detailError}</span>
                <button type='button' className='fc-btn is-sm is-pill' onClick={() => setDetailRetryTick(n => n + 1)}>
                  {t('重试')}
                </button>
              </div>
            ) : detailLoading ? (
              <div className='fc-source-detail-empty'>{t('正在加载明细…')}</div>
            ) : target.kind === 'clients' ? (
              <>
                {clientDetail?.modelsComplete === false ? (
                  <div className='fc-source-detail-note'>{t('历史明细不完整，模型分布可能缺少旧数据。')}</div>
                ) : null}
                <DetailList title={t('使用模型分布')} rows={detailModels} />
                {clientDetail?.apiKeysComplete === false ? (
                  <div className='fc-source-detail-note'>{t('历史明细不完整，API Key 分布可能缺少旧数据。')}</div>
                ) : null}
                <DetailList title={t('关联 API Key 分布')} rows={detailKeys} />
              </>
            ) : (
              <>
                {apiKeyDetail?.detailsComplete === false ? (
                  <div className='fc-source-detail-note'>{t('历史明细不完整，输入、输出与缓存读数无法恢复。')}</div>
                ) : null}
                <DetailList title={t('客户端分布')} rows={detailClients} />
                <DetailList title={t('使用模型分布')} rows={detailModels} />
              </>
            )}
          </>
        ) : null}
      </BottomSheet>
    </DashboardCard>
  )
}
