import { t } from '../core/i18n'
import { store, useStore, type TabId } from '../core/store'
import { BottomSheet, TAB_CATALOG, type IconTone } from '../ui/components'
import { GlyphIcon } from '../ui/icons'

const TAB_TONES: Partial<Record<TabId, IconTone>> = {
  dashboard: 'blue',
  checkin: 'amber',
  scheduled: 'amber',
  accounts: 'blue',
  chat: 'blue',
  models: 'violet',
  routing: 'green',
  keys: 'rose',
}

/** 「更多功能」：把没有固定到底部导航的页面收进一个两列网格，避免设置页顶部堆满入口。 */
export function AllFeaturesSheet({ onClose }: { onClose: () => void }) {
  const { navTabs } = useStore()
  const hiddenTabs = TAB_CATALOG.filter(item => !navTabs.includes(item.id))

  return (
    <BottomSheet open title={t('更多功能')} onClose={onClose}>
      {hiddenTabs.length > 0 ? (
        <div className='fc-feature-grid'>
          {hiddenTabs.map(item => (
            <button
              key={item.id}
              type='button'
              className='fc-feature-tile'
              onClick={() => store.setTab(item.id)}
            >
              <span
                className={`fc-list-icon-well ${TAB_TONES[item.id] ? `tone-${TAB_TONES[item.id]}` : ''}`}
              >
                <GlyphIcon name={item.icon} size={18} />
              </span>
              <span className='fc-feature-title'>{t(item.label)}</span>
              <span className='fc-feature-desc'>{t(item.subtitle)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)', padding: '4px' }}>
          {t('所有功能都已固定在底部导航栏')}
        </div>
      )}
      <button
        type='button'
        className='fc-btn is-tonal is-pill'
        style={{ width: '100%' }}
        onClick={() => store.openSheet({ kind: 'nav-customizer' })}
      >
        {t('自定义底部导航栏')}
      </button>
    </BottomSheet>
  )
}
