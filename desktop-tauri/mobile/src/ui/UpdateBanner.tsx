import { t } from '../core/i18n'
import { store, useStore } from '../core/store'

/**
 * 顶部更新提示条：本地网关版发现新版本（来自我们自己的发布库）时显示。
 * 点它跳到「设置 → 应用更新」，那里有版本说明与「立即更新」。
 * 只负责提示，不在这里触发下载 —— 下载/安装流程都在设置页里。
 */
export function UpdateBanner() {
  const { packaged, mobileUpdate } = useStore()
  if (!packaged || !mobileUpdate || mobileUpdate.hasUpdate !== true) return null
  const version = String(mobileUpdate.latestVersion || '').replace(/^v/i, '')
  return (
    <div className='fc-update-banner-wrap' role='status' aria-live='polite'>
      <button
        type='button'
        className='fc-update-banner'
        title={t('打开设置 → 应用更新')}
        onClick={() => store.setTab('settings')}
      >
        <span className='fc-update-badge' aria-hidden='true'>
          ↑
        </span>
        <span className='fc-update-text'>
          {t('发现新版本')}
          {version ? ` ${version}` : ''}
        </span>
        <span className='fc-update-go'>{t('去更新')}</span>
      </button>
    </div>
  )
}
