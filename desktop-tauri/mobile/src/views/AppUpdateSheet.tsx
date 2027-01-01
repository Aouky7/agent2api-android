import { useEffect, useRef, useState } from 'react'
import { probe } from '../core/client'
import { formatBytes } from '../core/format'
import { nativePlatform, openExternalUrl, serverIdentity } from '../core/servers'
import { store, useStore } from '../core/store'
import {
  APP_VERSION,
  fetchReleaseNotes,
  type ReleaseNoteItem,
  PUBLIC_UPDATE_MIRRORS,
  cancelApkDownload,
  canSelfUpdate,
  checkMobileUpdate,
  downloadApk,
  getUpdateChannelConfig,
  hasDownloadedApk,
  installDownloadedApk,
  normalizeMirrorPrefix,
  resolveUpdatePageUrl,
  saveUpdateChannelConfig,
  type DownloadProgress,
  type MobileUpdateInfo,
  type UpdateChannel,
  type UpdateChannelConfig,
} from '../core/updater'
import {
  BottomSheet,
  CommonCard,
  ListGroup,
  ListItem,
  SectionHeader,
  TonalChip,
} from '../ui/components'
import { GlyphIcon } from '../ui/icons'
import { PickerSheet, PickerTrigger, type PickerOption } from '../ui/pickers'

type UpdatePhase = 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'downloaded'

function formatEta(seconds: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return ''
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} 秒`
  const total = Math.round(seconds)
  return `${Math.floor(total / 60)} 分 ${total % 60} 秒`
}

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
  const [channelCfg, setChannelCfg] = useState<UpdateChannelConfig>(() => getUpdateChannelConfig())
  const [channelPickerOpen, setChannelPickerOpen] = useState(false)
  const [mirrorDraft, setMirrorDraft] = useState(channelCfg.mirror)
  const [mirrorErr, setMirrorErr] = useState('')
  const [dlSpeed, setDlSpeed] = useState<{ bps: number; eta: number | null } | null>(null)
  const [dlAttempt, setDlAttempt] = useState('')
  const [dlResumedFrom, setDlResumedFrom] = useState(0)
  const mountedRef = useRef(true)
  const cancelledByUserRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    void hasDownloadedApk().then(res => {
      if (mountedRef.current && res.exists) setUpdatePhase('downloaded')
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
    cancelledByUserRef.current = false
    setUpdatePhase('downloading')
    setUpdateErr('')
    setDlProgress({ received: 0, total: updateInfo.asset?.size || 0, percent: 0 })
    setDlSpeed(null)
    setDlAttempt('')
    setDlResumedFrom(0)
    let sample = { at: 0, received: 0 }
    try {
      await downloadApk(
        url,
        p => {
          if (!mountedRef.current || cancelledByUserRef.current) return
          setDlProgress(p)
          if (typeof p.resumedFrom === 'number' && p.resumedFrom > 0) setDlResumedFrom(p.resumedFrom)
          const now = Date.now()
          if (sample.at === 0) {
            sample = { at: now, received: p.received }
            return
          }
          const elapsed = (now - sample.at) / 1000
          if (elapsed >= 0.4) {
            const bps = (p.received - sample.received) / elapsed
            if (Number.isFinite(bps) && bps > 0) {
              setDlSpeed({ bps, eta: p.total > p.received ? (p.total - p.received) / bps : 0 })
            }
            sample = { at: now, received: p.received }
          }
        },
        { sha256: updateInfo?.asset?.sha256, size: updateInfo.asset?.size },
        {
          config: channelCfg,
          onAttempt: info => {
            if (!mountedRef.current || cancelledByUserRef.current) return
            // 换线路后速度/续传提示重新开始计
            setDlAttempt(info.label)
            setDlSpeed(null)
            setDlResumedFrom(0)
            // 等这次尝试的第一条进度事件到来再开始采样（续传时首条可能直接从 offset 开始）
            sample = { at: 0, received: 0 }
          },
        },
      )
      if (!mountedRef.current || cancelledByUserRef.current) return
      setUpdatePhase('downloaded')
      store.toast('新版本安装包下载完成', 'success')
    } catch (err) {
      if (!mountedRef.current) return
      const msg = err instanceof Error ? err.message : ''
      if (cancelledByUserRef.current || /已取消/.test(msg)) {
        setUpdateErr('')
      } else {
        setUpdateErr(msg || '下载失败')
      }
      setUpdatePhase('available')
    } finally {
      if (mountedRef.current) {
        setDlProgress(null)
        setDlSpeed(null)
        setDlAttempt('')
        setDlResumedFrom(0)
      }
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

  const publicMirrorText = PUBLIC_UPDATE_MIRRORS.map(item => item.label).join(' → ')
  const channelOptions: PickerOption<UpdateChannel>[] = [
    { value: 'direct', label: '直连 GitHub', subtitle: '默认 · 手机直接访问 GitHub，不经过第三方' },
    {
      value: 'mirror',
      label: '公共镜像',
      subtitle: `依次尝试 ${publicMirrorText}，失败回退直连`,
    },
    { value: 'custom', label: '自定义镜像', subtitle: '使用自己的 GitHub 反代前缀（仅 HTTPS）' },
  ]
  const channelLabel = channelOptions.find(o => o.value === channelCfg.channel)?.label || '直连 GitHub'
  const customMirrorPrefix =
    channelCfg.channel === 'custom' ? normalizeMirrorPrefix(channelCfg.mirror) : null
  let customMirrorHost = ''
  if (customMirrorPrefix) {
    try {
      customMirrorHost = new URL(customMirrorPrefix).host
    } catch {
      customMirrorHost = customMirrorPrefix
    }
  }
  const channelSummary =
    channelCfg.channel === 'direct'
      ? '直连 GitHub 下载安装包（默认）'
      : channelCfg.channel === 'mirror'
        ? `公共镜像：${publicMirrorText}；失败回退直连`
        : customMirrorPrefix
          ? `自定义：${customMirrorHost}；失败回退直连`
          : '尚未保存有效的镜像地址——下载会回退直连'

  const selectChannel = (next: UpdateChannel) => {
    setChannelPickerOpen(false)
    if (next === channelCfg.channel) return
    const nextConfig: UpdateChannelConfig = { channel: next, mirror: channelCfg.mirror }
    saveUpdateChannelConfig(nextConfig)
    setChannelCfg(nextConfig)
    if (next === 'custom') {
      setMirrorDraft(nextConfig.mirror)
      setMirrorErr('')
    }
  }

  const saveCustomMirror = () => {
    const normalized = normalizeMirrorPrefix(mirrorDraft)
    if (!normalized) {
      setMirrorErr('请输入以 https:// 开头的镜像前缀，不能带账号、查询参数或 #')
      return
    }
    const nextConfig: UpdateChannelConfig = { channel: 'custom', mirror: normalized }
    saveUpdateChannelConfig(nextConfig)
    setChannelCfg(nextConfig)
    setMirrorDraft(normalized)
    setMirrorErr('')
    store.toast('下载镜像已保存', 'success')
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
            cancelledByUserRef.current = true
            if (mountedRef.current) {
              setUpdatePhase('available')
              setDlProgress(null)
              setDlSpeed(null)
              setDlAttempt('')
              setDlResumedFrom(0)
              setUpdateErr('')
            }
            await cancelApkDownload()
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
    <>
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
                ? `正在下载 ${dlProgress.percent}% · ${formatBytes(dlProgress.received)} / ${formatBytes(dlProgress.total)}`
                : '正在下载安装包…'}
            </div>
            {dlSpeed ? (
              <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>
                {`${formatBytes(dlSpeed.bps)}/s${dlSpeed.eta ? ` · 剩余约 ${formatEta(dlSpeed.eta)}` : ''}`}
              </div>
            ) : null}
            {dlAttempt || dlResumedFrom > 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>
                {`线路：${dlAttempt || '—'}${dlResumedFrom > 0 ? ` · 已续传 ${formatBytes(dlResumedFrom)}` : ''}`}
              </div>
            ) : null}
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

      <ReleaseNotesSection />

      <SectionHeader title='下载设置' />
      <ListGroup>
        <ListItem
          icon='arrow-down'
          iconTone='blue'
          title='下载通道'
          subtitle={channelSummary}
          trailing={
            <PickerTrigger
              inList
              valueLabel={channelLabel}
              disabled={updatePhase === 'downloading'}
              onClick={() => setChannelPickerOpen(true)}
            />
          }
        />
        {channelCfg.channel === 'custom' ? (
          <div
            style={{
              padding: '10px 14px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <input
              type='text'
              className='fc-input fc-mono'
              value={mirrorDraft}
              onChange={e => {
                setMirrorDraft(e.target.value)
                setMirrorErr('')
              }}
              placeholder='https://mirror.example/'
              disabled={updatePhase === 'downloading'}
              spellCheck={false}
              autoCapitalize='off'
              autoCorrect='off'
            />
            {mirrorErr ? (
              <div style={{ fontSize: 12, color: 'var(--fc-danger)' }}>{mirrorErr}</div>
            ) : null}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                type='button'
                className='fc-btn is-tonal is-sm is-pill'
                disabled={
                  updatePhase === 'downloading' || mirrorDraft.trim() === channelCfg.mirror
                }
                onClick={saveCustomMirror}
              >
                保存镜像
              </button>
              <span style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>
                仅 HTTPS 前缀
              </span>
            </div>
          </div>
        ) : null}
      </ListGroup>

      </BottomSheet>

      <PickerSheet
        open={channelPickerOpen}
        title='下载通道'
        options={channelOptions}
        value={channelCfg.channel}
        onSelect={next => selectChannel(next)}
        onClose={() => setChannelPickerOpen(false)}
      />
    </>
  )
}


/** 「更新日志」板块：列出本仓库最近几个 Release 的更新说明。 */
function ReleaseNotesSection() {
  const [items, setItems] = useState<ReleaseNoteItem[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    fetchReleaseNotes(8)
      .then(list => {
        if (!cancelled) setItems(list)
      })
      .catch(err => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [reloadTick])

  return (
    <>
      <SectionHeader title='更新日志' />
      <CommonCard>
        {loading ? (
          <div style={{ fontSize: 12.5, color: 'var(--fc-text-tertiary)' }}>正在加载更新日志…</div>
        ) : error ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span style={{ fontSize: 12, color: 'var(--fc-danger)' }}>{error}</span>
            <button
              type='button'
              className='fc-btn is-tonal is-sm is-pill'
              onClick={() => setReloadTick(n => n + 1)}
            >
              重试
            </button>
          </div>
        ) : !items || items.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--fc-text-tertiary)' }}>暂无更新日志</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {items.map((item, index) => (
              <div
                key={item.tag}
                style={{
                  paddingTop: index === 0 ? 0 : 14,
                  marginTop: index === 0 ? 0 : 14,
                  borderTop: index === 0 ? 'none' : '1px solid var(--fc-line)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--fc-text)' }}>{item.tag}</span>
                    <button
                      type='button'
                      className='fc-btn is-tonal is-sm is-pill'
                      onClick={() => void openExternalUrl(item.htmlUrl)}
                    >
                      完整说明
                    </button>
                  </div>
                  {item.date ? (
                    <span style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>{item.date}</span>
                  ) : null}
                </div>
                <div
                  style={{
                    marginTop: 8,
                    fontSize: 12.5,
                    lineHeight: 1.65,
                    color: 'var(--fc-text-secondary)',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {item.body || '本次发布未附更新说明'}
                </div>
              </div>
            ))}
          </div>
        )}
      </CommonCard>
    </>
  )
}
