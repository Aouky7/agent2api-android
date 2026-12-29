import { useState } from 'react'
import { useBackLayer } from '../core/back-layers'
import { t } from '../core/i18n'
import { store, type SheetState, type TabId } from '../core/store'
import { CommonScaffold, ListGroup, ListItem, SearchField } from '../ui/components'
import {
  SETTINGS_CATEGORIES,
  SETTINGS_SEARCH_INDEX,
  SUBPAGE_TITLES,
  getSettingsCategory,
} from './settings-center/catalog'
import { renderCategoryOverview, renderCategorySubPage } from './settings-center/SettingsCategoryViews'

/**
 * 「设置」标签页 = 整个页面的原生设置中心。
 *
 * 三级整页导航（不再是弹窗或页面下半截的嵌入块）：
 *   1. 目录页：搜索框 + Web 设置式纯图标分类行（账户 / 通知 / 通用 / 显示 / 网关 /
 *      代理 / 安全 / 数据 / 功能导航 / 版本信息 / 关于与更新）；
 *   2. 分类页：点分类整页进入，顶栏带返回箭头，分类内各项就地交互或继续进入子页；
 *   3. 子页：整页打开具体设置（提示词规则、备份恢复、云同步等），返回回到所属分类。
 *
 * 原设置页的「网关 / 功能导航 / 外观与偏好 / 运行与计费 / 通知与安全 / 日志与数据 /
 * 应用」等分组功能已全部归入对应的分类，同一功能只保留一处入口。
 */
export function SettingsView({ active: _active = true }: { active?: boolean }) {
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [page, setPage] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  // Android 硬件返回键：子页 → 分类页 → 设置目录页（后注册的层先响应）
  useBackLayer(Boolean(categoryId), () => {
    setPage(null)
    setCategoryId(null)
  })
  useBackLayer(Boolean(page), () => setPage(null))

  if (categoryId) {
    const cat = getSettingsCategory(categoryId)
    return (
      <CommonScaffold
        title={page ? t(SUBPAGE_TITLES[page] || cat.label) : t(cat.label)}
        keepDockSpace
        onBack={
          page
            ? () => setPage(null)
            : () => {
                setPage(null)
                setCategoryId(null)
              }
        }
      >
        {page
          ? renderCategorySubPage(page, cat, () => setPage(null))
          : renderCategoryOverview(categoryId, setPage, () => {
              setPage(null)
              setCategoryId(null)
            })}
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
    setCategoryId(item.categoryId)
    setPage(item.page ?? null)
  }

  return (
    <CommonScaffold title={t('设置')}>
      <SearchField value={query} onChange={setQuery} placeholder={t('搜索设置…')} />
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
            没有找到与「{query.trim()}」匹配的设置
          </div>
        )
      ) : (
        <ListGroup>
          {SETTINGS_CATEGORIES.map(cat => (
            <ListItem
              key={cat.id}
              icon={cat.icon}
              iconTone={cat.iconTone}
              title={t(cat.label)}
              chevron
              onClick={() => {
                setCategoryId(cat.id)
                setPage(null)
              }}
            />
          ))}
        </ListGroup>
      )}
    </CommonScaffold>
  )
}
