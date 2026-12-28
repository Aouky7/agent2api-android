import { t } from '../../core/i18n'
import type { ScriptPackage, ScriptRecommendation, ScriptUpdate } from '../../core/api-plugins'
import { BottomSheet, CommonSwitch, TonalChip } from '../../ui/components'
import {
  scriptPluginDescription,
  scriptPluginName,
  scriptSourceLabel,
  updateLabel,
} from '../../../../ui-shared/plugins-script-display'
import { pluginIcon, type BusyState } from './PluginSheets'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className='fc-plugin-kv'>
      <span className='fc-plugin-kv-label'>{label}</span>
      <span className='fc-plugin-kv-value'>{children}</span>
    </div>
  )
}

/** 已安装的 Magpie 脚本插件详情。 */
export function ScriptDetailSheet({
  pack,
  recommendation,
  update,
  busy,
  onClose,
  onToggle,
  onUpdate,
  onReload,
  onRemove,
  onProviderToggle,
}: {
  pack: ScriptPackage
  recommendation?: ScriptRecommendation
  update?: ScriptUpdate
  busy: BusyState
  onClose: () => void
  onToggle: (enabled: boolean) => void
  onUpdate: () => void
  onReload: () => void
  onRemove: () => void
  onProviderToggle: (provider: string, enabled: boolean) => void
}) {
  const disabled = Boolean(busy)
  const matched = recommendation ? [recommendation] : []
  const name = scriptPluginName(pack, matched, t)
  const description = scriptPluginDescription(pack, matched, t)
  const sourceLabel = scriptSourceLabel(pack, t)
  const providers = pack.providers || []
  return (
    <BottomSheet
      open
      title={name}
      onClose={onClose}
      footer={
        <>
          {update ? (
            <button type='button' className='fc-btn is-primary' style={{ flex: 1 }} disabled={disabled} onClick={onUpdate}>
              {t('更新')}
            </button>
          ) : null}
          <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={disabled || !pack.enabled} onClick={onReload}>
            {t('重载')}
          </button>
          <button type='button' className='fc-btn is-danger' style={{ flex: 1 }} disabled={disabled} onClick={onRemove}>
            {t('卸载')}
          </button>
        </>
      }
    >
      <div className='fc-plugin-detail-head'>
        {pluginIcon({ icon: pack.icon || null, name, id: pack.id }, 48)}
        <div className='fc-plugin-detail-title'>
          <strong>{name}</strong>
          <span>{t('版本 {version}', { version: pack.version || '—' })}</span>
        </div>
      </div>

      {description ? <p className='fc-plugin-desc'>{description}</p> : null}

      <div className='fc-plugin-chips'>
        <TonalChip tone='primary'>{sourceLabel}</TonalChip>
        <TonalChip tone={pack.enabled ? 'success' : 'neutral'}>
          {pack.enabled ? t('已启用') : t('已停用')}
        </TonalChip>
        {update ? <TonalChip tone='warning'>{updateLabel(update, t)}</TonalChip> : null}
        {pack.running ? <TonalChip tone='success'>{t('运行中')}</TonalChip> : null}
        {pack.error ? <TonalChip tone='danger'>{t('异常')}</TonalChip> : null}
      </div>

      <div className='fc-plugin-provider-row'>
        <div className='fc-plugin-provider-name'>
          <strong>{t('启用插件')}</strong>
          <span>{t('关闭后不会加载该脚本插件提供的提供商')}</span>
        </div>
        <CommonSwitch checked={pack.enabled} disabled={disabled} onChange={onToggle} />
      </div>

      <div className='fc-plugin-kv-list'>
        <Row label={t('标识')}>{pack.id}</Row>
        <Row label={t('来源')}>{sourceLabel}</Row>
        {pack.repository ? (
          <Row label={t('仓库')}>
            <a href={pack.repositoryUrl || `https://github.com/${pack.repository}`} target='_blank' rel='noreferrer'>
              {pack.repository}
            </a>
          </Row>
        ) : null}
        {typeof pack.downloads === 'number' ? <Row label={t('下载量')}>{pack.downloads}</Row> : null}
        {typeof pack.stars === 'number' ? <Row label={t('星标')}>{pack.stars}</Row> : null}
      </div>

      {pack.error || pack.startup?.error ? (
        <div className='fc-plugin-error'>{pack.error || pack.startup?.error}</div>
      ) : null}

      {providers.length ? (
        <div className='fc-plugin-section'>
          <div className='fc-plugin-section-title'>{t('提供商')}</div>
          <div className='fc-plugin-provider-list'>
            {providers.map(provider => (
              <div key={provider.id || provider.label || ''} className='fc-plugin-provider-row'>
                <div className='fc-plugin-provider-name'>
                  <strong>{provider.label || provider.id}</strong>
                  <span>{provider.loaded ? t('已加载') : t('未加载')}</span>
                </div>
                <CommonSwitch
                  checked={provider.enabled !== false}
                  disabled={disabled}
                  onChange={next => onProviderToggle(String(provider.id || ''), next)}
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className='fc-plugin-note'>
        {t('脚本不是安全沙箱，可以访问网关所在手机的文件和网络。只安装你信任的来源。')}
      </div>
    </BottomSheet>
  )
}

/** 安装 / 更新 Magpie 脚本插件前的确认。 */
export function ScriptInstallConfirmSheet({
  label,
  source,
  version,
  updating,
  busy,
  onClose,
  onConfirm,
}: {
  label: string
  source: string
  version: string
  updating: boolean
  busy: BusyState
  onClose: () => void
  onConfirm: () => void
}) {
  const disabled = Boolean(busy)
  return (
    <BottomSheet
      open
      title={updating ? t('确认更新脚本插件') : t('确认安装脚本插件')}
      onClose={disabled ? () => undefined : onClose}
      footer={
        <>
          <button type='button' className='fc-btn' style={{ flex: 1 }} disabled={disabled} onClick={onClose}>
            {t('取消')}
          </button>
          <button type='button' className='fc-btn is-primary' style={{ flex: 1 }} disabled={disabled} onClick={onConfirm}>
            {disabled
              ? (updating ? t('正在更新…') : t('正在安装…'))
              : (updating ? t('了解并更新') : t('了解并安装'))}
          </button>
        </>
      }
    >
      <div className='fc-plugin-detail-title'>
        <strong>{label || source}</strong>
        {version ? <span>{version}</span> : null}
      </div>
      <div className='fc-plugin-note'>{source}</div>
      <div className='fc-plugin-note'>
        {t('脚本不是安全沙箱，可以访问网关所在手机的文件和网络。不要安装来历不明的插件。')}
      </div>
      <div className='fc-plugin-desc'>
        {t('Magpie 官方和社区插件均通过兼容方式接入 Agent2API，不保证 100% 可用。登录、模型调用、模型列表、余额查询和签到等功能可能因插件实现或上游变化而不可用。')}
      </div>
      <div className='fc-plugin-note'>
        {t('我信任此插件来源，并允许它在网关上运行。')}
      </div>
    </BottomSheet>
  )
}
