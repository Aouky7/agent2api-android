import { useState } from 'react'
import { useBackLayer } from '../core/back-layers'
import { t } from '../core/i18n'
import { store, useStore, type SheetState, type TabId } from '../core/store'
import { CommonScaffold, getTabMeta, ListGroup, ListItem, SearchField } from '../ui/components'
import {
  SETTINGS_CATEGORIES,
  SETTINGS_SEARCH_INDEX,
  SUBPAGE_TITLES,
  getSettingsCategory,
} from './settings-center/catalog'
import {
  FEATURE_TAB_ORDER,
  FEATURE_TAB_TONES,
  renderCategoryOverview,
  renderCategorySubPage,
} from './settings-center/SettingsCategoryViews'

/** 收拢「账户～数据」等设置的虚拟目录 ID */
const SETTINGS_MENU_ID = '__settings_menu'

/**
 * 底部「设置」Tab = 功能入口导航 + 收拢的设置目录。
 * 外层直接平铺各功能页面入口（总览、对话、模型、路由、Key、账号、签到、定时任务、插件、自定义底栏），
 * 账户、通知、通用、网关、数据等系统设置收进单独的「设置」一行里。
 */
export function SettingsView({ active = true }: { active?: boolean }) {
  const { navTabs } = useStore()
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [page, setPage] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [enteredFromMenu, setEnteredFromMenu] = useState(false)

  const goBack = () => {
    if (page) {
      setPage(null)
      return
    }
    if (categoryId && categoryId !== SETTINGS_MENU_ID && enteredFromMenu) {
      setCategoryId(SETTINGS_MENU_ID)
      return
    }
    setCategoryId(null)
  }

  // Android 硬件返回键：子页 → 分类页（或设置目录）→ 外层功能页
  useBackLayer(active && Boolean(categoryId || page), goBack)

  if (categoryId === SETTINGS_MENU_ID && !page) {
    return (
      <CommonScaffold title={t('设置')} keepDockSpace onBack={() => setCategoryId(null)}>
        <ListGroup>
          {SETTINGS_CATEGORIES.filter(cat => !['navigation', 'system', 'about'].includes(cat.id)).map(cat => (
            <ListItem
              key={cat.id}
              icon={cat.icon}
              iconTone={cat.iconTone}
              title={t(cat.label)}
              chevron
              onClick={() => {
                setEnteredFromMenu(true)
                setCategoryId(cat.id)
                setPage(null)
              }}
            />
          ))}
        </ListGroup>
      </CommonScaffold>
    )
  }

  if (categoryId) {
    const cat = getSettingsCategory(categoryId)
    return (
      <CommonScaffold
        title={page ? t(SUBPAGE_TITLES[page] || cat.label) : t(cat.label)}
        keepDockSpace
        onBack={goBack}
      >
        {page
          ? renderCategorySubPage(page, cat, () => setPage(null))
          : renderCategoryOverview(categoryId, setPage, goBack)}
      </CommonScaffold>
    )
  }

  const q = query.trim().toLowerCase()
  const matches = q
    ? SETTINGS_SEARCH_INDEX.filter(item => {
        const cat = getSettingsCategory(item.categoryId)
        return `${item.title} ${item.keywords} ${cat.label}`.toLowerCase().includes(q)
      })
    : []

  const openSearchItem = (item: (typeof SETTINGS_SEARCH_INDEX)[number]) => {
    if (item.tab) {
      setQuery('')
      store.setTab(item.tab as TabId)
      return
    }
    if (item.sheet) {
      setQuery('')
      store.openSheet({ kind: item.sheet } as SheetState)
      return
    }
    setEnteredFromMenu(false)
    setCategoryId(item.categoryId)
    setPage(item.page ?? null)
  }

  return (
    <CommonScaffold title={t('设置')}>
      <SearchField value={query} onChange={setQuery} placeholder={t('搜索功能或设置…')} />
      {q ? (
        matches.length ? (
          <ListGroup>
            {matches.map(item => {
              const cat = getSettingsCategory(item.categoryId)
              return (
                <ListItem
                  key={`${item.categoryId}:${item.page || item.sheet || item.tab || item.title}`}
                  icon={cat.icon}
                  iconTone={cat.iconTone}
                  title={t(item.title)}
                  subtitle={t(cat.label)}
                  chevron
                  onClick={() => openSearchItem(item)}
                />
              )
            })}
          </ListGroup>
        ) : (
          <div style={{ padding: '10px 4px', fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
            没有找到与「{query.trim()}」匹配的项
          </div>
        )
      ) : (
        <>
          <ListGroup>
            {FEATURE_TAB_ORDER.map(id => {
              const meta = getTabMeta(id)
              const pinned = navTabs.includes(id)
              return (
                <ListItem
                  key={id}
                  icon={meta.icon}
                  iconTone={FEATURE_TAB_TONES[id]}
                  title={t(meta.label)}
                  subtitle={t(meta.subtitle)}
                  trailing={
                    pinned ? <span style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>{t('底部栏')}</span> : undefined
                  }
                  chevron
                  onClick={() => store.setTab(id)}
                />
              )
            })}
            <ListItem
              icon='sliders'
              iconTone='violet'
              title={t('自定义底部导航栏')}
              subtitle={t('已固定 {n} 项，调整顺序与标签', { n: navTabs.length })}
              chevron
              onClick={() => store.openSheet({ kind: 'nav-customizer' })}
            />
          </ListGroup>

          <ListGroup>
            <ListItem
              icon='sliders'
              iconTone='blue'
              title={t('设置')}
              subtitle={t('账户、通知、通用、显示、网关、代理、安全与数据')}
              chevron
              onClick={() => {
                setEnteredFromMenu(true)
                setCategoryId(SETTINGS_MENU_ID)
                setPage(null)
              }}
            />
          </ListGroup>

          <ListGroup>
            {SETTINGS_CATEGORIES.filter(cat => cat.id === 'system' || cat.id === 'about').map(cat => (
              <ListItem
                key={cat.id}
                icon={cat.icon}
                iconTone={cat.iconTone}
                title={t(cat.label)}
                chevron
                onClick={() => {
                  setEnteredFromMenu(false)
                  setCategoryId(cat.id)
                  setPage(null)
                }}
              />
            ))}
          </ListGroup>
        </>
      )}
    </CommonScaffold>
  )
}
