import { useEffect, useRef, useState } from 'react'
import { localeOptions, rawLocale, setLocale, t } from '../core/i18n'
import { isChineseUnits, type UnitsPreference } from '../core/units'
import { store, useStore, type ThemeMode } from '../core/store'
import { useLoginNoAutoOpen } from '../../../ui-shared/login-browser-prefs'
import {
  BottomSheet,
  CommonCard,
  CommonSwitch,
  ListGroup,
  ListItem,
  SegmentedControl,
} from '../ui/components'
import { GlyphIcon } from '../ui/icons'
import { PickerSheet, PickerTrigger, type PickerOption } from '../ui/pickers'

const THEME_OPTIONS: ReadonlyArray<{ id: ThemeMode; label: string }> = [
  { id: 'system', label: '跟随系统' },
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
]

const UNITS_OPTIONS: ReadonlyArray<PickerOption<UnitsPreference>> = [
  { value: 'auto', label: '跟随设置', subtitle: '按网关语言决定：中文用 万 / 亿，英文用 k / M / B' },
  { value: 'zh', label: '万 / 亿', subtitle: '大数字统一按万、亿显示' },
  { value: 'en', label: 'k / M / B', subtitle: '大数字统一按 k、M、B 显示' },
]

/** 「设置 → 外观与偏好」：主题、语言、数据单位、浏览器打开方式；支持从设置页对应行定位进入。 */
export function AppearanceSheet({
  focus,
  onClose,
}: {
  focus?: 'theme' | 'language' | 'units'
  onClose: () => void
}) {
  const { theme, unitsPref } = useStore()
  const [loginNoAutoOpen, setLoginNoAutoOpen] = useLoginNoAutoOpen()
  const [langPickerOpen, setLangPickerOpen] = useState(focus === 'language')
  const [unitsPickerOpen, setUnitsPickerOpen] = useState(focus === 'units')
  const themeCardRef = useRef<HTMLDivElement | null>(null)
  const [themeHighlight, setThemeHighlight] = useState(focus === 'theme')

  useEffect(() => {
    if (focus !== 'theme') return undefined
    const timer = window.setTimeout(() => {
      themeCardRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }, 80)
    const fade = window.setTimeout(() => setThemeHighlight(false), 1800)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(fade)
    }
  }, [focus])

  const currentLocale = rawLocale()
  const localeList: PickerOption[] = [
    { value: 'auto', label: t('跟随系统') },
    ...localeOptions().map(item => ({ value: item.code, label: item.label })),
  ]
  const currentLocaleLabel = localeList.find(o => o.value === currentLocale)?.label || t('跟随系统')
  const unitsLabel = UNITS_OPTIONS.find(o => o.value === unitsPref)?.label || t('跟随设置')
  const chineseActive = isChineseUnits()
  const unitsSubtitle =
    unitsPref === 'auto'
      ? `跟随网关设置 · 当前按 ${chineseActive ? '万 / 亿' : 'k / M / B'} 显示`
      : unitsLabel

  return (
    <BottomSheet open title={t('外观与偏好')} onClose={onClose}>
      <div
        ref={themeCardRef}
        style={{
          borderRadius: 16,
          transition: 'box-shadow 200ms ease',
          boxShadow: themeHighlight ? '0 0 0 2px var(--fc-primary, #2563eb)' : 'none',
        }}
      >
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className='fc-list-icon-well tone-violet'>
            <GlyphIcon name='moon' size={18} />
          </span>
          <span style={{ fontSize: 14.5, fontWeight: 600 }}>{t('界面主题')}</span>
        </div>
        <SegmentedControl
          inCard
          options={THEME_OPTIONS}
          value={theme}
          onChange={next => store.setTheme(next)}
        />
      </CommonCard>
      </div>

      <ListGroup>
        <ListItem
          icon='globe'
          iconTone='blue'
          title={t('界面语言')}
          trailing={
            <PickerTrigger
              inList
              valueLabel={currentLocaleLabel}
              onClick={() => setLangPickerOpen(true)}
              ariaLabel={t('界面语言')}
            />
          }
        />
        <ListItem
          icon='database'
          iconTone='amber'
          title={t('数据单位')}
          subtitle={unitsSubtitle}
          trailing={
            <PickerTrigger
              inList
              valueLabel={unitsLabel}
              onClick={() => setUnitsPickerOpen(true)}
              ariaLabel={t('数据单位')}
            />
          }
        />
        <ListItem
          icon='link'
          title={t('使用系统浏览器时不自动打开')}
          subtitle={t('仅生成只读授权链接供复制，不自动跳转浏览器')}
          trailing={<CommonSwitch checked={loginNoAutoOpen} onChange={setLoginNoAutoOpen} />}
        />
      </ListGroup>

      <PickerSheet
        open={langPickerOpen}
        title={t('选择界面语言')}
        options={localeList}
        value={currentLocale}
        onSelect={next => setLocale(next)}
        onClose={() => setLangPickerOpen(false)}
      />
      <PickerSheet
        open={unitsPickerOpen}
        title={t('数据单位')}
        options={UNITS_OPTIONS}
        value={unitsPref}
        onSelect={next => store.setUnitsPref(next as UnitsPreference)}
        onClose={() => setUnitsPickerOpen(false)}
      />
    </BottomSheet>
  )
}
