import { t } from '../../core/i18n'
import { BottomSheet } from '../../ui/components'
import type {
  AgentTier,
  CatalogCounts,
  CatalogEcosystem,
  CatalogSort,
  CatalogStatus,
  MagpieTier,
} from './catalog-rows'

export type PluginFilterRail = 'installed' | 'updatable' | 'providers' | 'scheduled' | 'collectors' | 'store'

function Chip({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean
  label: string
  count?: number
  onClick: () => void
}) {
  return (
    <button
      type='button'
      className={`fc-stat-range-chip ${active ? 'is-active' : ''}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {label}
      {typeof count === 'number' ? ` ${count}` : ''}
    </button>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className='fc-plugin-section'>
      <div className='fc-plugin-section-title'>{title}</div>
      <div className='fc-stat-ranges'>{children}</div>
    </div>
  )
}

export function PluginFilterSheet({
  rail,
  eco,
  agentTier,
  magpieTier,
  onlyTrusted,
  installStatus,
  sortBy,
  counts,
  onEcoChange,
  onAgentTierChange,
  onMagpieTierChange,
  onOnlyTrustedChange,
  onStatusChange,
  onSortChange,
  onReset,
  onClose,
}: {
  rail: PluginFilterRail
  eco: CatalogEcosystem
  agentTier: AgentTier
  magpieTier: MagpieTier
  onlyTrusted: boolean
  installStatus: CatalogStatus
  sortBy: CatalogSort
  counts: CatalogCounts
  onEcoChange: (next: CatalogEcosystem) => void
  onAgentTierChange: (next: AgentTier) => void
  onMagpieTierChange: (next: MagpieTier) => void
  onOnlyTrustedChange: (next: boolean) => void
  onStatusChange: (next: CatalogStatus) => void
  onSortChange: (next: CatalogSort) => void
  onReset: () => void
  onClose: () => void
}) {
  const sourceRail = rail === 'providers' || rail === 'store'
  const statusRail = rail === 'providers' || rail === 'scheduled' || rail === 'collectors'
  return (
    <BottomSheet
      open
      title={t('筛选与排序')}
      onClose={onClose}
      footer={<button type='button' className='fc-btn is-primary' style={{ width: '100%' }} onClick={onClose}>{t('完成')}</button>}
    >
      {sourceRail && eco === 'agent2api' ? (
        <Section title={t('Agent2API 来源分级')}>
          <Chip active={agentTier === 'all'} label={t('全部')} count={counts.agent2api} onClick={() => onAgentTierChange('all')} />
          <Chip active={agentTier === 'official'} label={t('官方')} count={counts.agent2apiOfficial} onClick={() => onAgentTierChange('official')} />
          <Chip active={agentTier === 'community'} label={t('Agent2API 社区')} count={counts.agent2apiCommunity} onClick={() => onAgentTierChange('community')} />
        </Section>
      ) : null}

      {sourceRail && eco === 'magpie' ? (
        <Section title={t('Magpie 来源分级')}>
          <Chip active={magpieTier === 'all'} label={t('全部')} count={counts.magpie} onClick={() => onMagpieTierChange('all')} />
          <Chip active={magpieTier === 'official'} label={t('Magpie 官方')} count={counts.magpieOfficial} onClick={() => onMagpieTierChange('official')} />
          <Chip active={magpieTier === 'recommended'} label={t('Magpie 推荐')} count={counts.magpieRecommended} onClick={() => onMagpieTierChange('recommended')} />
          <Chip active={magpieTier === 'community'} label={t('Magpie 社区')} count={counts.magpieCommunity} onClick={() => onMagpieTierChange('community')} />
        </Section>
      ) : null}

      {sourceRail && eco === 'all' ? (
        <Section title={t('来源范围')}>
          <Chip active={onlyTrusted} label={t('仅官方与推荐')} onClick={() => onOnlyTrustedChange(!onlyTrusted)} />
        </Section>
      ) : null}

      {statusRail ? (
        <Section title={t('安装状态')}>
          <Chip active={installStatus === 'all'} label={t('全部状态')} count={counts.total} onClick={() => onStatusChange('all')} />
          <Chip active={installStatus === 'installed'} label={t('已安装')} count={counts.installed} onClick={() => onStatusChange('installed')} />
          <Chip active={installStatus === 'missing'} label={t('未安装')} count={counts.store} onClick={() => onStatusChange('missing')} />
          <Chip active={installStatus === 'updatable'} label={t('可更新')} count={counts.updatable} onClick={() => onStatusChange('updatable')} />
        </Section>
      ) : null}

      <Section title={t('排序')}>
        <Chip active={sortBy === 'default'} label={t('默认排序')} onClick={() => onSortChange('default')} />
        <Chip active={sortBy === 'updated'} label={t('最近更新')} onClick={() => onSortChange('updated')} />
        <Chip active={sortBy === 'downloads'} label={t('按下载量')} onClick={() => onSortChange('downloads')} />
        <Chip active={sortBy === 'stars'} label={t('按星标')} onClick={() => onSortChange('stars')} />
        <Chip active={sortBy === 'name'} label={t('按名称')} onClick={() => onSortChange('name')} />
      </Section>

      {sourceRail && eco !== 'all' ? (
        <button type='button' className='fc-btn is-sm is-pill' onClick={() => onEcoChange('all')}>
          {t('查看全部来源')}
        </button>
      ) : null}

      <button type='button' className='fc-btn is-pill' onClick={onReset}>
        {t('重置筛选')}
      </button>
    </BottomSheet>
  )
}
