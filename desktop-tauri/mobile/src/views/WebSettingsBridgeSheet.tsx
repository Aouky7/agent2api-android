import { useState } from 'react'
import { t } from '../core/i18n'
import { store, useStore } from '../core/store'
import {
  WEB_SETTINGS_CATEGORIES,
  canNativeWebBridge,
  openWebSettingsBridge,
  openWebSettingsInBrowser,
} from '../core/web-bridge'
import { BottomSheet, CommonCard, ListGroup, ListItem, SectionHeader, TonalChip } from '../ui/components'
import { GlyphIcon } from '../ui/icons'

/**
 * 「Web 面板设置」桥接页：把 Web 设置界面内的各分类功能一列行完整罗列出来。
 * 点击任意一行，通过原生 WebView 免登直达 Web 设置对应分类；也可打开首页或在系统浏览器查看。
 */
export function WebSettingsBridgeSheet({ onClose }: { onClose: () => void }) {
  useStore()
  const nativeBridge = canNativeWebBridge()
  const [openingId, setOpeningId] = useState<string | null>(null)
  const serverBase = store.getState().server?.base || ''

  const openCategory = async (id: string, label: string) => {
    if (openingId) return
    setOpeningId(id)
    try {
      await openWebSettingsBridge({
        category: id,
        title: label ? `${t('Web 设置')} · ${t(label)}` : t('Web 面板设置'),
      })
    } finally {
      setOpeningId(null)
    }
  }

  return (
    <BottomSheet
      open
      fullScreen
      title={t('Web 面板设置')}
      onClose={onClose}
    >
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <span className='fc-icon-badge'>
            <GlyphIcon name='globe' size={20} />
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 15, fontWeight: 700 }}>{t('桥接网页版完整设置')}</span>
              <TonalChip tone={nativeBridge ? 'success' : 'neutral'}>
                {nativeBridge ? t('免登直达') : t('浏览器模式')}
              </TonalChip>
            </div>
            <p style={{ margin: '6px 0 0', fontSize: 12.5, lineHeight: 1.6, color: 'var(--fc-text-secondary)' }}>
              {nativeBridge
                ? t('使用当前网关登录状态在内嵌网页中打开官方设置界面，自动定位到所选分类；关闭页面时自动同步续期后的登录令牌。')
                : t('当前环境不支持内嵌网页桥接，点击分类将在系统浏览器中打开网关面板（可能需要登录）。')}
            </p>
            {serverBase ? (
              <div className='fc-mono' style={{ marginTop: 8, fontSize: 11.5, color: 'var(--fc-text-tertiary)', wordBreak: 'break-all' }}>
                {serverBase}
              </div>
            ) : null}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button
            type='button'
            className='fc-btn is-primary is-pill'
            style={{ flex: 1 }}
            disabled={Boolean(openingId)}
            onClick={() => void openCategory('', '')}
          >
            {t('打开 Web 设置首页')}
          </button>
          <button
            type='button'
            className='fc-btn is-tonal is-pill'
            onClick={() => void openWebSettingsInBrowser()}
          >
            <GlyphIcon name='link' size={14} />
            <span>{t('在浏览器打开')}</span>
          </button>
        </div>
      </CommonCard>

      <SectionHeader
        title={t('Web 设置功能分类')}
        trailing={<span style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>{t('共 {n} 类', { n: WEB_SETTINGS_CATEGORIES.length })}</span>}
      />
      <ListGroup>
        {WEB_SETTINGS_CATEGORIES.map(item => (
          <ListItem
            key={item.id}
            icon={item.icon}
            iconTone={item.iconTone}
            title={t(item.label)}
            subtitle={t(item.subtitle)}
            chevron
            onClick={() => void openCategory(item.id, item.label)}
          />
        ))}
      </ListGroup>
    </BottomSheet>
  )
}
