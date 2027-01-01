import { useState } from 'react'
import wechatQr from '../assets/support-wechat.png'
import alipayQr from '../assets/support-alipay.jpg'
import { BottomSheet, CommonCard, ConnectedButtonGroup } from '../ui/components'
import { t } from '../core/i18n'

type SupportMethod = 'wechat' | 'alipay'

const METHODS: Array<{ id: SupportMethod; label: string }> = [
  { id: 'wechat', label: t('微信赞赏') },
  { id: 'alipay', label: t('支付宝') },
]

/**
 * App 原生「支持作者」弹窗：仅展示安卓本地网关版维护者本人的收款码（内嵌本地图片）。
 * 与 Web 管理面板保持上游官方收款码互不影响。
 */
export function SupportAuthorSheet({ onClose }: { onClose: () => void }) {
  const [method, setMethod] = useState<SupportMethod>('wechat')
  const isWechat = method === 'wechat'
  const src = isWechat ? wechatQr : alipayQr
  const label = isWechat ? t('微信赞赏码') : t('支付宝收款码')

  return (
    <BottomSheet open title={t('支持作者')} onClose={onClose}>
      <ConnectedButtonGroup options={METHODS} value={method} onChange={next => setMethod(next as SupportMethod)} />
      <CommonCard>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--fc-text)' }}>{label}</div>
          <div
            style={{
              width: '100%',
              maxWidth: 320,
              background: '#ffffff',
              borderRadius: 16,
              padding: 10,
              boxSizing: 'border-box',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <img
              src={src}
              alt={label}
              style={{ width: '100%', maxHeight: '50vh', objectFit: 'contain', display: 'block' }}
            />
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)', textAlign: 'center', lineHeight: 1.6 }}>
            {t('感谢支持安卓本地网关版的维护与更新。赞赏完全自愿，不解锁任何功能，也不影响正常使用。')}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', textAlign: 'center' }}>
            {t('可用另一台设备扫码，或截图后通过相册识别二维码')}
          </div>
        </div>
      </CommonCard>
    </BottomSheet>
  )
}
