import { useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchHomeCheckinSummary,
  fetchStatsSummary,
  runCheckin,
  checkinStoppedNote,
  type CheckinCenterPayload,
  type StatsOrigin,
  type StatsRange,
  type StatsSummary,
} from '../core/api'
import { copyText } from '../core/format'
import { t } from '../core/i18n'
import { syncPricingDisplay } from '../core/pricing'
import { baseLabel, serverIdentity } from '../core/servers'
import { store, useStore } from '../core/store'
import {
  CommonScaffold,
  DashboardCard,
  SegmentedControl,
  TonalChip,
  TonalIconButton,
} from '../ui/components'
import { GlyphIcon } from '../ui/icons'
import {
  defaultCustomRange,
  updateCustomRange,
  type CustomDates,
} from '../../../ui-shared/date-range'
import { ActivityHeatmapCard } from './dashboard/ActivityHeatmapCard'
import { AvailabilityCard } from './dashboard/AvailabilityCard'
import { CacheHitRateCard } from './dashboard/CacheHitRateCard'
import { CacheTrendCard } from './dashboard/CacheTrendCard'
import { SourceStatsCard } from './dashboard/SourceStatsCard'
import { StatsOverviewCard } from './dashboard/StatsOverviewCard'
import { UsageDistribution } from './dashboard/UsageDistributionCards'
import { UsageTrendCard } from './dashboard/UsageTrendCard'

function rangeChoices(): Array<{ id: StatsRange; label: string }> {
  return [
    { id: 'today', label: t('今天') },
    { id: 'yesterday', label: t('昨天') },
    { id: '7', label: t('7 天') },
    { id: '30', label: t('30 天') },
    { id: 'month', label: t('本月') },
    { id: 'all', label: t('全部') },
    { id: 'custom', label: t('自定义') },
  ]
}

function originChoices(): Array<{ id: StatsOrigin; label: string }> {
  return [
    { id: 'all', label: t('全部来源') },
    { id: 'gateway', label: t('网关') },
    { id: 'local_direct', label: t('本机直连') },
  ]
}

export function DashboardView({ active = true }: { active?: boolean }) {
  const { server, packaged, session, sessionError, loading, revision } = useStore()
  const [range, setRange] = useState<StatsRange>('today')
  const [origin, setOrigin] = useState<StatsOrigin>('all')
  const [custom, setCustom] = useState<CustomDates>(() => defaultCustomRange())
  const [stats, setStats] = useState<StatsSummary | null>(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [statsError, setStatsError] = useState('')
  const [statsRetryTick, setStatsRetryTick] = useState(0)
  const [checkin, setCheckin] = useState<CheckinCenterPayload | null>(null)
  const [checkinBusy, setCheckinBusy] = useState(false)

  const queryKey = `${range}|${origin}|${range === 'custom' ? `${custom.start}|${custom.end}` : ''}`
  const lastQueryKey = useRef(queryKey)

  useEffect(() => {
    setStats(null)
    setStatsError('')
    setCheckin(null)
  }, [server?.base])

  useEffect(() => {
    const controller = new AbortController()
    const id = serverIdentity()
    if (!active) return
    if (!server?.base) {
      setStatsLoading(false)
      setStatsError('')
      return
    }
    if (lastQueryKey.current !== queryKey) {
      lastQueryKey.current = queryKey
      setStats(null)
    }
    setStatsLoading(true)
    setStatsError('')
    fetchStatsSummary(range, controller.signal, {
      origin,
      ...(range === 'custom' ? { startDate: custom.start, endDate: custom.end } : {}),
    })
      .then(data => {
        if (controller.signal.aborted || serverIdentity() !== id) return
        setStats(data)
        if (data && (data.currency || data.exchangeRate || data.fx)) {
          syncPricingDisplay({
            currency: data.currency,
            exchangeRate: data.exchangeRate,
            fx: data.fx,
          })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || serverIdentity() !== id) return
        setStatsError(err instanceof Error ? err.message : t('加载统计数据失败'))
      })
      .finally(() => {
        if (!controller.signal.aborted && serverIdentity() === id) {
          setStatsLoading(false)
        }
      })
    return () => controller.abort()
  }, [queryKey, range, origin, custom.start, custom.end, revision, server?.base, statsRetryTick, active])

  useEffect(() => {
    const controller = new AbortController()
    const id = serverIdentity()
    if (!active || !server?.base) return
    fetchHomeCheckinSummary(controller.signal)
      .then(data => {
        if (serverIdentity() === id) setCheckin(data)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [revision, server?.base, active])

  const endpointBase = server?.base || (typeof location !== 'undefined' ? location.origin : '')
  const v1Url = endpointBase ? `${endpointBase.replace(/\/+$/, '')}/v1` : '/v1'

  const accountsList = session?.accounts?.accounts || []
  const summary = session?.accounts?.summary
  const totalAccounts = summary?.total ?? session?.accounts?.total ?? accountsList.length
  const availableAccounts =
    summary?.available ??
    accountsList.filter(a => a.enabled !== false && !a.needsRelogin).length

  const sessionLoading = !session && loading && !sessionError
  const todayDone = checkin?.daily?.todayDone ?? 0
  const todayEligible = checkin?.daily?.todayEligible ?? 0
  const showOrigin = Boolean(stats?.hasLocalDirect) || origin !== 'all'
  const rangeOptions = rangeChoices()
  const originOptions = originChoices()
  const sourceQuery = useMemo(
    () => ({
      range,
      origin,
      ...(range === 'custom' ? { startDate: custom.start, endDate: custom.end } : {}),
    }),
    [range, origin, custom.start, custom.end],
  )

  const handleQuickCheckin = async () => {
    if (checkinBusy) return
    setCheckinBusy(true)
    try {
      const res = await runCheckin()
      const ok = (res.succeeded ?? 0) + (res.alreadyDone ?? 0)
      store.toast(`签到完成：成功 ${ok} 个${checkinStoppedNote(res)}`, 'success')
      const fresh = await fetchHomeCheckinSummary().catch(() => null)
      if (fresh) setCheckin(fresh)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '签到失败', 'danger')
    } finally {
      setCheckinBusy(false)
    }
  }

  const dateCaption = stats?.startDate && stats?.endDate
    ? `${stats.startDate} — ${stats.endDate}`
    : statsLoading
      ? t('正在加载…')
      : '—'

  return (
    <CommonScaffold
      title='总览'
      badge={
        server ? (
          <button
            type='button'
            className='fc-chip tone-primary'
            style={{
              border: 'none',
              cursor: packaged ? 'pointer' : 'default',
              height: 26,
              padding: '0 10px',
              borderRadius: 9999,
            }}
            onClick={() => packaged && store.openSheet({ kind: 'servers' })}
          >
            <GlyphIcon name='server' size={12} />
            <span>{server.name || baseLabel(server.base)}</span>
          </button>
        ) : null
      }
      actions={
        <>
          <TonalIconButton
            icon='calendar'
            label='签到'
            onClick={() => store.setTab('checkin')}
          />
          <TonalIconButton
            icon='refresh'
            disabled={loading}
            onClick={() => void store.refresh(true)}
            title='刷新'
          />
        </>
      }
    >
      {/* 网关连接异常恢复卡片 */}
      {sessionError ? (
        <DashboardCard
          icon='alert'
          title='无法连接到当前网关'
          subtitle={server?.base ? baseLabel(server.base) : '尚未配置网关地址'}
          trailing={<TonalChip tone='danger'>离线</TonalChip>}
        >
          <div style={{ fontSize: 13, color: 'var(--fc-text-secondary)', lineHeight: 1.5 }}>
            {sessionError}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            {packaged ? (
              <button
                type='button'
                className='fc-btn is-primary'
                style={{ flex: 1 }}
                onClick={() => store.openSheet({ kind: 'servers' })}
              >
                <GlyphIcon name='server' size={16} />
                <span>切换或修改服务器</span>
              </button>
            ) : null}
            <button
              type='button'
              className='fc-btn'
              style={{ flex: packaged ? undefined : 1 }}
              onClick={() => void store.refresh(true)}
            >
              <GlyphIcon name='refresh' size={16} />
              <span>重试</span>
            </button>
          </div>
        </DashboardCard>
      ) : null}

      {/* 网关状态与接口地址（App 专属，保留行为不变） */}
      <DashboardCard
        icon='bolt'
        title={server?.name || '网关服务'}
        subtitle={
          sessionLoading
            ? '正在加载网关状态…'
            : session?.lastRequestModel
              ? `最近转发 · ${session.lastRequestModel}`
              : `${availableAccounts} / ${totalAccounts} 个可用账号 · ${(session?.models || []).length} 个可用模型`
        }
        trailing={
          <TonalChip tone={sessionError ? 'danger' : sessionLoading ? 'neutral' : 'success'}>
            {sessionError ? '连接异常' : sessionLoading ? '加载中…' : '运行中'}
          </TonalChip>
        }
      >
        <div
          className='fc-inner-block'
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '10px 12px',
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 11, color: 'var(--fc-text-tertiary)', fontWeight: 600 }}>
              OpenAI / Anthropic / Gemini 兼容接入点
            </div>
            <div
              className='fc-mono'
              style={{
                fontSize: 12.2,
                fontWeight: 600,
                color: 'var(--fc-text)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                marginTop: 2,
              }}
            >
              {v1Url}
            </div>
          </div>
          <button
            type='button'
            className='fc-btn is-tonal is-sm is-pill'
            style={{ padding: '0 10px', height: 30, flexShrink: 0 }}
            onClick={async () => {
              const ok = await copyText(v1Url)
              store.toast(ok ? '已复制接口地址' : '复制失败', ok ? 'success' : 'danger')
            }}
          >
            <GlyphIcon name='copy' size={13} />
            <span>复制</span>
          </button>
        </div>

        {todayEligible > 0 ? (
          <div
            className='fc-inner-block'
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <span
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  background: 'var(--fc-inset)',
                  color: 'var(--fc-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <GlyphIcon name='calendar' size={17} />
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                  今日签到 {todayDone} / {todayEligible}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--fc-text-secondary)' }}>
                  {todayDone >= todayEligible ? '今日全部已签' : '可领取每日免费额度'}
                </div>
              </div>
            </div>
            {todayDone < todayEligible ? (
              <button
                type='button'
                className='fc-btn is-primary is-sm is-pill'
                disabled={checkinBusy}
                onClick={handleQuickCheckin}
              >
                {checkinBusy ? '签到中…' : '一键签到'}
              </button>
            ) : (
              <button
                type='button'
                className='fc-btn is-sm is-pill'
                style={{ background: 'var(--fc-inset)' }}
                onClick={() => store.setTab('checkin')}
              >
                {t('详情')}
              </button>
            )}
          </div>
        ) : null}
      </DashboardCard>

      {/* 统计时间范围与来源 */}
      <div className='fc-stat-range-area'>
        <div className='fc-stat-range-caption'>
          <span>{dateCaption}</span>
          {statsLoading && stats ? <span>{t('更新中…')}</span> : null}
        </div>

        <div className='fc-stat-ranges' role='group' aria-label={t('统计时间范围')}>
          {rangeOptions.map(choice => (
            <button
              key={choice.id}
              type='button'
              className={`fc-stat-range-chip ${range === choice.id ? 'is-active' : ''}`}
              aria-pressed={range === choice.id}
              onClick={() => setRange(choice.id)}
            >
              {choice.label}
            </button>
          ))}
        </div>

        {range === 'custom' ? (
          <div className='fc-stat-custom'>
            <label>
              <span>{t('开始')}</span>
              <input
                type='date'
                value={custom.start}
                onChange={event => setCustom(previous => updateCustomRange(previous, { start: event.target.value }))}
              />
            </label>
            <span className='fc-stat-custom-sep'>—</span>
            <label>
              <span>{t('结束')}</span>
              <input
                type='date'
                value={custom.end}
                onChange={event => setCustom(previous => updateCustomRange(previous, { end: event.target.value }))}
              />
            </label>
          </div>
        ) : null}

        {showOrigin ? (
          <SegmentedControl options={originOptions} value={origin} onChange={setOrigin} />
        ) : null}
      </div>

      {statsError ? (
        <div className='fc-inner-block fc-stat-error'>
          <span>
            {stats
              ? t('统计刷新失败：{error}', { error: statsError })
              : t('统计加载失败：{error}', { error: statsError })}
          </span>
          <button
            type='button'
            className='fc-btn is-sm is-pill'
            onClick={() => setStatsRetryTick(n => n + 1)}
          >
            <GlyphIcon name='refresh' size={14} />
            <span>{t('重试')}</span>
          </button>
        </div>
      ) : null}

      {stats ? (
        <>
          <StatsOverviewCard stats={stats} />
          <UsageDistribution stats={stats} />
          <UsageTrendCard stats={stats} />
          <ActivityHeatmapCard stats={stats} />
          <CacheHitRateCard stats={stats} />
          <AvailabilityCard origin={origin} refreshToken={statsRetryTick} />
          <CacheTrendCard stats={stats} />
          <SourceStatsCard stats={stats} query={sourceQuery} />
        </>
      ) : statsLoading ? (
        <DashboardCard icon='activity' title={t('正在加载统计…')} subtitle={t('读取总览、用量分布与缓存表现')}>
          <div className='fc-inner-block fc-inline-loading'>
            <span className='fc-inline-spinner' aria-hidden='true' />
            <span>{t('加载中…')}</span>
          </div>
        </DashboardCard>
      ) : null}
    </CommonScaffold>
  )
}
