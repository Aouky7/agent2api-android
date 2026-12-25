import { useEffect, useState } from 'react'
import { probe } from '../core/client'
import { nativePlatform, openExternalUrl, serverIdentity } from '../core/servers'
import { store, useStore } from '../core/store'
import {
  APP_VERSION,
  cancelApkDownload,
  canSelfUpdate,
  checkMobileUpdate,
  downloadApk,
  hasDownloadedApk,
  installDownloadedApk,
  resolveUpdatePageUrl,
  type DownloadProgress,
  type MobileUpdateInfo,
} from '../core/updater'
import { BottomSheet, CommonCard, TonalChip } from '../ui/components'
import { GlyphIcon } from '../ui/icons'

type UpdatePhase = 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'downloaded'

/** 「设置 → 应用更新」：版本信息、检查更新、下载与覆盖安装。 */
export function AppUpdateSheet({ onClose }: { onClose: () => void }) {
  const { mobileUpdate, server } = useStore()
  const platform = nativePlatform()
  const selfUpdate = canSelfUpdate()

  const [updatePhase, setUpdatePhase] = useState<UpdatePhase>('idle')
  const [updateInfo, setUpdateInfo] = useState<MobileUpdateInfo | null>(mobileUpdate ?? null)
  const [dlProgress, setDlProgress] = useState<DownloadProgress | null>(null)
  const [updateErr, setUpdateErr] = useState('')
  const [gatewayVer, setGatewayVer] = useState('')

  useEffect(() => {
    void hasDownloadedApk().then(res => {
      if (res.exists) setUpdatePhase('downloaded')
    })
  }, [])

  useEffect(() => {
    if (!mobileUpdate) {
      setUpdateInfo(null)
      setUpdatePhase(prev => (prev === 'available' || prev === 'latest' ? 'idle' : prev))
      return
    }
    setUpdateInfo(mobileUpdate)
    setUpdatePhase(prev => {
      if (prev === 'downloading' || prev === 'downloaded' || prev === 'checking') return prev
      if (mobileUpdate.hasUpdate === true) return 'available'
      if (mobileUpdate.hasUpdate === false) return 'latest'
      return prev
    })
  }, [mobileUpdate])

  useEffect(() => {
    const controller = new AbortController()
    const id = serverIdentity()
    if (!server?.base) return
    probe(server.base)
      .then(res => {
        if (serverIdentity() === id && res.version) setGatewayVer(res.version)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [server?.base])

  const updatePageUrl = resolveUpdatePageUrl(updateInfo?.pageUrl, {
    platform,
    version: updateInfo?.latestVersion,
    prerelease: updateInfo?.prerelease,
  })
  const hasDirectIpa = platform === 'ios' && Boolean(updateInfo?.asset?.url)

  const handleCheckAppUpdate = async () => {
    if (updatePhase === 'checking' || updatePhase === 'downloading') return
    const prevPhase = updatePhase
    const prevVersion = updateInfo?.latestVersion ?? null
    setUpdatePhase('checking')
    setUpdateErr('')
    try {
      const res = await checkMobileUpdate()
      setUpdateInfo(res)
      store.setMobileUpdate(res)
      if (res.hasUpdate === true) {
        const keepDownloaded =
          prevPhase === 'downloaded' &&
          Boolean(prevVersion && res.latestVersion && res.latestVersion === prevVersion)
        setUpdatePhase(keepDownloaded ? 'downloaded' : 'available')
        if (prevVersion && res.latestVersion && res.latestVersion !== prevVersion) {
          store.toast(`已发现更新版本 ${res.latestVersion}`, 'success')
        } else if (
          (prevPhase === 'available' || prevPhase === 'downloaded') &&
          res.latestVersion &&
          res.latestVersion === prevVersion
        ) {
          store.toast('已是当前最新可更新版本', 'info')
        }
      } else if (res.hasUpdate === false) {
        setUpdatePhase('latest')
        store.toast('当前已是最新版本', 'success')
      } else {
        setUpdatePhase('idle')
        store.toast('暂未发现适配当前设备的安装包', 'info')
      }
    } catch (err) {
      setUpdateErr(err instanceof Error ? err.message : '检查更新失败')
      setUpdatePhase(prevPhase)
    }
  }

  const handleOpenExternalUpdate = () => {
    const target = hasDirectIpa ? updateInfo?.asset?.url : updatePageUrl
    void openExternalUrl(target || updatePageUrl)
  }

  const handleDownloadApk = async () => {
    const url = updateInfo?.asset?.url
    if (!url) {
      void openExternalUrl(resolveUpdatePageUrl(updateInfo?.pageUrl))
      return
    }
    setUpdatePhase('downloading')
    setUpdateErr('')
    setDlProgress({ received: 0, total: updateInfo.asset?.size || 0, percent: -1 })
    try {
      await downloadApk(url, p => setDlProgress(p), {
        sha256: updateInfo?.asset?.sha256,
        size: updateInfo?.asset?.size,
      })
      setUpdatePhase('downloaded')
      store.toast('新版本安装包下载完成', 'success')
    } catch (err) {
      setUpdateErr(err instanceof Error ? err.message : '下载失败')
      setUpdatePhase('available')
    } finally {
      setDlProgress(null)
    }
  }

  const handleInstallApk = async () => {
    setUpdateErr('')
    try {
      const res = await installDownloadedApk()
      if (res === 'needs_permission') {
        store.toast('请授予「安装未知来源应用」权限后再次点击安装', 'info')
      } else {
        store.toast('正在打开系统安装器…', 'success')
      }
    } catch (err) {
      setUpdateErr(err instanceof Error ? err.message : '安装失败')
      const cached = await hasDownloadedApk()
      if (!cached.exists) {
        setUpdatePhase(updateInfo?.hasUpdate === true ? 'available' : 'idle')
      }
    }
  }

  const chip =
    updatePhase === 'available'
      ? { label: '发现新版本', tone: 'primary' as const }
      : updatePhase === 'downloaded'
        ? { label: '待安装', tone: 'primary' as const }
        : updatePhase === 'latest'
          ? { label: '已是最新', tone: 'success' as const }
          : updatePhase === 'checking'
            ? { label: '检查中', tone: 'neutral' as const }
            : null

  const actionButtons = (() => {
    if (updatePhase === 'downloading') {
      return (
        <button
          type='button'
          className='fc-btn is-pill'
          onClick={async () => {
            await cancelApkDownload()
            setUpdatePhase('available')
            setDlProgress(null)
          }}
        >
          取消下载
        </button>
      )
    }
    if (updatePhase === 'downloaded') {
      return (
        <>
          <button type='button' className='fc-btn is-tonal is-pill' onClick={handleCheckAppUpdate}>
            重新检查
          </button>
          <button
            type='button'
            className='fc-btn is-primary is-pill'
            style={{ flex: 1 }}
            onClick={handleInstallApk}
          >
            安装新版本
          </button>
        </>
      )
    }
    if (updatePhase === 'available') {
      return (
        <>
          <button type='button' className='fc-btn is-tonal is-pill' onClick={handleCheckAppUpdate}>
            重新检查
          </button>
          <button
            type='button'
            className='fc-btn is-primary is-pill'
            style={{ flex: 1 }}
            onClick={selfUpdate ? handleDownloadApk : handleOpenExternalUpdate}
          >
            {selfUpdate ? '立即更新' : hasDirectIpa ? '下载 IPA' : '官网下载'}
          </button>
        </>
      )
    }
    return (
      <button
        type='button'
        className='fc-btn is-tonal is-pill'
        style={{ width: '100%' }}
        disabled={updatePhase === 'checking'}
        onClick={handleCheckAppUpdate}
      >
        {updatePhase === 'checking' ? '检查中…' : updatePhase === 'latest' ? '重新检查更新' : '检查更新'}
      </button>
    )
  })()

  return (
    <BottomSheet open title='应用更新' onClose={onClose}>
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className='fc-icon-badge'>
            <GlyphIcon name='bolt' size={18} />
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>移动端 v{APP_VERSION}</span>
              {chip ? <TonalChip tone={chip.tone}>{chip.label}</TonalChip> : null}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)', marginTop: 3 }}>
              {gatewayVer ? `网关服务端 v${gatewayVer}` : '本地网关版 · 检查发布库最新版本'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{actionButtons}</div>

        {updatePhase === 'downloading' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div
              style={{
                height: 6,
                borderRadius: 999,
                background: 'var(--fc-inset)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${Math.max(5, dlProgress?.percent ?? 15)}%`,
                  background: 'var(--fc-primary)',
                  transition: 'width 180ms ease',
                }}
              />
            </div>
            <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>
              {dlProgress && dlProgress.percent >= 0
                ? `正在下载安装包 (${dlProgress.percent}%)…`
                : '正在下载安装包…'}
            </div>
          </div>
        ) : null}

        {updatePhase === 'available' && platform === 'ios' ? (
          <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)', lineHeight: 1.5 }}>
            未签名 IPA，下载后需通过 AltStore / SideStore 或自签名安装。
            {hasDirectIpa ? (
              <button
                type='button'
                className='fc-btn is-tonal is-sm is-pill'
                style={{ marginLeft: 8 }}
                onClick={() => void openExternalUrl(updatePageUrl)}
              >
                官网下载页
              </button>
            ) : null}
          </div>
        ) : null}

        {updateInfo?.notes && (updatePhase === 'available' || updatePhase === 'downloaded') ? (
          <div
            className='fc-inner-block'
            style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}
          >
            {updateInfo.notes}
          </div>
        ) : null}

        {updateErr ? (
          <div style={{ fontSize: 12.5, color: 'var(--fc-danger)' }}>{updateErr}</div>
        ) : null}
      </CommonCard>

      <div
        style={{
          padding: '0 4px',
          fontSize: 12.5,
          lineHeight: 1.6,
          color: 'var(--fc-text-tertiary)',
        }}
      >
        本地网关版读取本仓库 GitHub Release 检查更新；安装包在 App 内下载并交给系统覆盖安装，数据保留。
        首次安装此版本需手动装一次，之后即可在 App 内更新。
      </div>
    </BottomSheet>
  )
}
