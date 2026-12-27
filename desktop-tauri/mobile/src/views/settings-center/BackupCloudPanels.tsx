import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CLOUD_WEBDAV_PRESETS,
  S3_URL_STYLE_OPTIONS,
  cloudFormFromView,
  cloudPayloadOf,
  cloudSyncDownload,
  cloudSyncUpload,
  exportDatabaseToDevice,
  fetchBackupProgress,
  fetchCloudRemote,
  fetchCloudSync,
  importCloudSyncKey,
  saveCloudSync,
  testCloudSync,
  type BackupDownloadResult,
  type BackupProgress,
  type BackupRestoreResult,
  type CloudForm,
  type CloudRemoteInfo,
  type CloudSyncView,
  importDatabaseFromFile as uploadDbFile,
} from '../../core/api-proxy-backup-cloud'
import { store } from '../../core/store'
import { CommonCard, CommonSwitch, SectionHeader, SegmentedControl, TonalChip } from '../../ui/components'
import { SheetLoadState } from '../web-settings/shared'

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/* ─── 整库备份与恢复 ─────────────────────────────────── */

export function BackupRestorePanel() {
  const [includeLogs, setIncludeLogs] = useState(true)
  const [password, setPassword] = useState('')
  const [repeatPassword, setRepeatPassword] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportResult, setExportResult] = useState<BackupDownloadResult | null>(null)

  const [file, setFile] = useState<File | null>(null)
  const [fileInputKey, setFileInputKey] = useState(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [restorePassword, setRestorePassword] = useState('')
  const [confirmChecked, setConfirmChecked] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [progress, setProgress] = useState<BackupProgress | null>(null)
  const [restoreResult, setRestoreResult] = useState<BackupRestoreResult | null>(null)
  const [restoreError, setRestoreError] = useState('')

  useEffect(() => {
    if (!restoring) return undefined
    let stopped = false
    const timer = window.setInterval(() => {
      fetchBackupProgress()
        .then(p => {
          if (!stopped) setProgress(p)
        })
        .catch(() => {})
    }, 800)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [restoring])

  const runExport = async () => {
    if (exporting) return
    if (Array.from(password).length < 12) {
      store.toast('备份密码至少需要 12 个字符（用于加密备份文件）', 'danger')
      return
    }
    if (new TextEncoder().encode(password).length > 1024) {
      store.toast('备份密码长度超出上限（1024 字节）', 'danger')
      return
    }
    if (password !== repeatPassword) {
      store.toast('两次输入的备份密码不一致', 'danger')
      return
    }
    setExporting(true)
    setExportResult(null)
    try {
      const res = await exportDatabaseToDevice(includeLogs, password)
      if (!res.saved) {
        store.toast('已取消保存备份文件')
        return
      }
      setExportResult(res)
      setPassword('')
      setRepeatPassword('')
      store.toast('加密备份已保存到手机', 'success')
    } catch (e) {
      store.toast(`导出失败：${errMsg(e)}`, 'danger')
    } finally {
      setExporting(false)
    }
  }

  const runRestore = async () => {
    if (restoring || !file || !confirmChecked) return
    setRestoring(true)
    setRestoreResult(null)
    setRestoreError('')
    setProgress(null)
    try {
      const res = await uploadDbFile(restorePassword, file)
      setRestoreResult(res)
      setFile(null)
      setFileInputKey(k => k + 1)
      setRestorePassword('')
      setConfirmChecked(false)
      store.toast('数据库恢复完成', 'success')
      // 恢复后旧面板 access 令牌会被服务端清空，401 属预期，静默处理
      void store.refresh(true).catch(() => {})
    } catch (e) {
      setRestoreError(errMsg(e))
      store.toast(`恢复失败：${errMsg(e)}`, 'danger')
    } finally {
      setRestoring(false)
      setProgress(null)
    }
  }

  const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MB`

  return (
    <>
      <SectionHeader title='整库备份（导出加密文件）' />
      <CommonCard>
        <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.6, color: 'var(--fc-text-secondary)' }}>
          导出为加密的 <code>.a2ab</code> 备份文件（含账号、配置与加密密钥），可保存到手机 Download 目录或传到其它设备。
        </p>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>包含历史请求日志（关闭则导出精简包）</span>
          <CommonSwitch checked={includeLogs} disabled={exporting} onChange={setIncludeLogs} />
        </div>
        <input
          type='password'
          className='fc-input'
          placeholder='设置备份密码（至少 12 位）'
          autoComplete='new-password'
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
        <input
          type='password'
          className='fc-input'
          placeholder='再次输入备份密码确认'
          autoComplete='new-password'
          value={repeatPassword}
          onChange={e => setRepeatPassword(e.target.value)}
        />
        <button type='button' className='fc-btn is-primary is-pill' style={{ width: '100%' }} disabled={exporting || restoring} onClick={() => void runExport()}>
          {exporting ? '正在加密并生成备份…' : '导出加密备份到手机'}
        </button>
        {exportResult ? (
          <div style={{ padding: '10px 12px', borderRadius: 12, background: 'rgba(22,163,74,0.1)', fontSize: 12.5, lineHeight: 1.6 }}>
            <div style={{ fontWeight: 700, color: 'var(--fc-success, #16a34a)' }}>备份导出成功</div>
            <div className='fc-mono' style={{ wordBreak: 'break-all' }}>{exportResult.filename}</div>
            <div style={{ color: 'var(--fc-text-secondary)' }}>
              大小 {mb(exportResult.bytes)}{exportResult.tables.length ? ` · 共 ${exportResult.tables.length} 张表` : ''}
            </div>
            {exportResult.path ? (
              <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)', marginTop: 4 }}>保存位置：{exportResult.path}</div>
            ) : null}
          </div>
        ) : null}
      </CommonCard>

      <SectionHeader title='整库恢复（从备份文件覆盖）' />
      <CommonCard>
        <div style={{ fontSize: 12.5, lineHeight: 1.65, color: 'var(--fc-danger)', fontWeight: 600 }}>
          恢复会用备份内容替换本机当前数据库。服务端在替换前会自动生成一份安全备份；恢复完成后旧的登录令牌会被清空，App 可能提示重新登录，属正常现象。
        </div>
        <input
          key={fileInputKey}
          ref={fileInputRef}
          type='file'
          accept='.a2ab,.sql,application/octet-stream'
          disabled={restoring || exporting}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden', pointerEvents: 'none' }}
          aria-hidden='true'
          tabIndex={-1}
          onChange={e => {
            setFile(e.target.files?.[0] || null)
            setRestoreResult(null)
            setRestoreError('')
            setConfirmChecked(false)
          }}
        />
        <button
          type='button'
          className='fc-btn is-tonal is-pill'
          style={{ width: '100%' }}
          disabled={restoring || exporting}
          onClick={() => fileInputRef.current?.click()}
        >
          {file ? '重新选择备份文件' : '选择备份文件（.a2ab / .sql）'}
        </button>
        {file ? (
          <div style={{ padding: '8px 10px', borderRadius: 10, background: 'var(--fc-block)', fontSize: 12.5 }}>
            已选择：<b>{file.name}</b>（{mb(file.size)}）
          </div>
        ) : null}
        <input
          type='password'
          className='fc-input'
          placeholder='备份密码（加密备份必填，旧 SQL 备份可留空）'
          autoComplete='off'
          disabled={restoring}
          value={restorePassword}
          onChange={e => setRestorePassword(e.target.value)}
        />
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, lineHeight: 1.5 }}>
          <input
            type='checkbox'
            checked={confirmChecked}
            disabled={restoring || !file}
            onChange={e => setConfirmChecked(e.target.checked)}
            style={{ marginTop: 3 }}
          />
          <span>我已备份好需要保留的数据，确认用所选备份文件覆盖当前数据库</span>
        </label>

        {restoring ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>
              {progress?.phase || '正在上传并恢复数据库…'}
              {progress && progress.percent > 0 ? ` · ${Math.round(progress.percent)}%` : ''}
            </div>
            <div style={{ height: 6, borderRadius: 99, background: 'var(--fc-block)', overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: `${progress && progress.percent > 0 ? progress.percent : 25}%`,
                  background: 'var(--fc-primary)',
                  transition: 'width 250ms ease',
                }}
              />
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)' }}>恢复期间请保持当前页面打开，不要退出 App。</div>
          </div>
        ) : null}

        <button
          type='button'
          className='fc-btn is-primary is-pill'
          style={{ width: '100%' }}
          disabled={restoring || exporting || !file || !confirmChecked}
          onClick={() => void runRestore()}
        >
          {restoring ? '正在恢复数据库…' : '上传备份并开始恢复'}
        </button>

        {restoreResult ? (
          <div style={{ padding: '10px 12px', borderRadius: 12, background: 'rgba(22,163,74,0.1)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--fc-success, #16a34a)' }}>
              恢复完成，共恢复 {restoreResult.tables?.length ?? 0} 张表
            </div>
            {restoreResult.safetyBackup ? (
              <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>替换前的数据已自动备份为：{restoreResult.safetyBackup}</div>
            ) : null}
            {restoreResult.warning ? (
              <div style={{ fontSize: 12.5, color: 'var(--fc-danger)', fontWeight: 600, lineHeight: 1.5 }}>注意：{restoreResult.warning}</div>
            ) : null}
            <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>若后续请求提示未登录，请用管理员账号密码重新登录一次。</div>
          </div>
        ) : null}
        {restoreError ? (
          <div style={{ fontSize: 12.5, color: 'var(--fc-danger)', lineHeight: 1.5 }}>上次恢复失败：{restoreError}</div>
        ) : null}
      </CommonCard>
    </>
  )
}

/* ─── 云同步（WebDAV / S3） ───────────────────────────── */

export function CloudSyncPanel() {
  const [view, setView] = useState<CloudSyncView | null>(null)
  const [form, setForm] = useState<CloudForm | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [testResult, setTestResult] = useState('')
  const [remote, setRemote] = useState<CloudRemoteInfo | null>(null)
  const [confirmUpload, setConfirmUpload] = useState(false)
  const [confirmDownload, setConfirmDownload] = useState(false)
  const [keyPassword, setKeyPassword] = useState('')
  const [needKey, setNeedKey] = useState(false)
  const [actionNote, setActionNote] = useState('')

  const applyView = useCallback((next: CloudSyncView) => {
    setView(next)
    setForm(cloudFormFromView(next))
    setConfirmUpload(false)
    setConfirmDownload(false)
  }, [])

  const load = useCallback(() => {
    setLoading(true)
    setError('')
    fetchCloudSync()
      .then(applyView)
      .catch(e => setError(errMsg(e)))
      .finally(() => setLoading(false))
  }, [applyView])

  useEffect(() => {
    load()
  }, [load])

  const patch = (p: Partial<CloudForm>) => {
    setForm(prev => (prev ? { ...prev, ...p } : prev))
    setConfirmUpload(false)
    setConfirmDownload(false)
  }

  const runSave = async () => {
    if (!form || busy) return
    setBusy('save')
    try {
      const saved = await saveCloudSync(cloudPayloadOf(form))
      applyView(saved)
      store.toast('云同步配置已保存', 'success')
    } catch (e) {
      store.toast(`保存失败：${errMsg(e)}`, 'danger')
    } finally {
      setBusy('')
    }
  }

  const runTest = async () => {
    if (!form || busy) return
    setBusy('test')
    setTestResult('')
    try {
      const res = await testCloudSync(cloudPayloadOf(form))
      const clean = JSON.stringify(res, (k, v) => (/password|secret|token/i.test(k) ? '***' : v), 2)
      const path = typeof res?.remotePath === 'string' ? res.remotePath : ''
      setTestResult(`连接成功${path ? `，远端目录：${path}` : ''}${clean && clean !== '{}' ? `\n${clean}` : ''}`)
      store.toast('云存储连接测试成功', 'success')
    } catch (e) {
      setTestResult(`连接失败：${errMsg(e)}`)
      store.toast(`连接测试失败：${errMsg(e)}`, 'danger')
    } finally {
      setBusy('')
    }
  }

  const inspectRemote = async () => {
    setBusy('remote')
    setActionNote('')
    try {
      const info = await fetchCloudRemote()
      setRemote(info)
      if (!info.empty) {
        setNeedKey(Boolean(info.keyRequired))
        setConfirmDownload(info.compatible !== false && !info.keyRequired)
      }
    } catch (e) {
      store.toast(`读取远端快照失败：${errMsg(e)}`, 'danger')
    } finally {
      setBusy('')
    }
  }

  const doUpload = async () => {
    if (!confirmUpload) {
      setConfirmUpload(true)
      return
    }
    setBusy('upload')
    setActionNote('')
    try {
      const res = await cloudSyncUpload()
      setConfirmUpload(false)
      setActionNote(`上传成功${res?.bytes ? `（约 ${Math.round(res.bytes / 1024)} KB）` : ''}，远端快照已更新。`)
      store.toast('已上传到云端', 'success')
    } catch (e) {
      store.toast(`上传失败：${errMsg(e)}`, 'danger')
    } finally {
      setBusy('')
    }
  }

  const doDownload = async () => {
    if (!confirmDownload) return
    setBusy('download')
    try {
      const res = await cloudSyncDownload()
      setConfirmDownload(false)
      setNeedKey(false)
      setActionNote(`已从云端恢复（来源设备：${res?.deviceName || '未知'}）${res?.safetyBackup ? `，本机原数据已备份为 ${res.safetyBackup}` : ''}。`)
      store.toast('已从云端恢复', 'success')
      void store.refresh(true).catch(() => {})
    } catch (e) {
      store.toast(`下载失败：${errMsg(e)}`, 'danger')
    } finally {
      setBusy('')
    }
  }

  const doImportKey = async () => {
    if (!keyPassword || busy) return
    setBusy('key')
    try {
      await importCloudSyncKey(keyPassword)
      setKeyPassword('')
      setNeedKey(false)
      setConfirmDownload(true)
      store.toast('同步密钥已导入，现在可以继续从云端下载', 'success')
    } catch (e) {
      store.toast(`导入密钥失败：${errMsg(e)}`, 'danger')
    } finally {
      setBusy('')
    }
  }

  const textField = (
    label: string,
    key: keyof CloudForm,
    opts?: { placeholder?: string; password?: boolean; type?: string },
  ) =>
    form ? (
      <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fc-text-secondary)' }}>{label}</span>
        <input
          type={opts?.password ? 'password' : opts?.type || 'text'}
          className='fc-input'
          autoCapitalize='off'
          autoCorrect='off'
          placeholder={opts?.placeholder || ''}
          value={String(form[key] ?? '')}
          onChange={e =>
            patch({
              [key]: opts?.type === 'number' ? Number(e.target.value) || 0 : e.target.value,
            } as Partial<CloudForm>)
          }
        />
      </div>
    ) : null

  const lastSyncText = view?.status?.lastSyncAt
    ? new Date(view.status.lastSyncAt).toLocaleString()
    : view?.status?.lastUploadAt
      ? new Date(view.status.lastUploadAt).toLocaleString()
      : '尚未同步过'

  return view && form ? (
    <>
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>同步状态</span>
          <TonalChip tone={view.enabled ? (view.status?.lastError ? 'danger' : 'success') : 'neutral'}>
            {view.enabled ? (view.status?.lastError ? '同步异常' : '已启用') : '未启用'}
          </TonalChip>
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>最近同步：{lastSyncText}</div>
        {view.status?.lastAction ? <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>最近动作：{view.status.lastAction}</div> : null}
        {view.status?.lastError ? (
          <div style={{ fontSize: 12.5, color: 'var(--fc-danger)', lineHeight: 1.5 }}>
            最近错误：{view.status.lastError}
            {view.status.lastErrorSource ? `（${view.status.lastErrorSource}）` : ''}
          </div>
        ) : null}
      </CommonCard>

      <SectionHeader title='存储服务（二选一）' />
      <SegmentedControl
        options={[
          { id: 'webdav', label: 'WebDAV（网盘 / NAS）' },
          { id: 's3', label: 'S3 对象存储' },
        ]}
        value={form.provider}
        onChange={next => patch({ provider: next })}
      />

      {form.provider === 'webdav' ? (
        <CommonCard>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {CLOUD_WEBDAV_PRESETS.map(p => (
              <button
                key={p.label}
                type='button'
                className='fc-btn is-tonal is-sm is-pill'
                onClick={() => patch({ webdavBaseUrl: p.baseUrl })}
              >
                {p.label}模板
              </button>
            ))}
          </div>
          {textField('WebDAV 地址', 'webdavBaseUrl', { placeholder: 'https://dav.example.com/dav/agent2api/' })}
          {textField('用户名', 'webdavUsername')}
          {textField('密码', 'webdavPassword', {
            password: true,
            placeholder: view.webdav?.hasPassword ? '已保存密码，留空则沿用' : '密码或第三方应用密码',
          })}
          {textField('自定义 User-Agent（可选）', 'webdavUserAgent')}
        </CommonCard>
      ) : (
        <CommonCard>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button type='button' className='fc-btn is-tonal is-sm is-pill' onClick={() => patch({ s3Region: 'auto', s3UrlStyle: 'virtual_host' })}>
              Cloudflare R2 模板
            </button>
            <button type='button' className='fc-btn is-tonal is-sm is-pill' onClick={() => patch({ s3Region: 'us-east-1', s3UrlStyle: 'path' })}>
              MinIO / 自建模板
            </button>
          </div>
          {textField('Endpoint 地址（AWS 可留空）', 's3Endpoint', { placeholder: 'https://<账户ID>.r2.cloudflarestorage.com' })}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {textField('Region', 's3Region', { placeholder: 'us-east-1 / auto' })}
            {textField('Bucket 桶名', 's3Bucket')}
          </div>
          {textField('Access Key ID', 's3AccessKeyId')}
          {textField('Secret Access Key', 's3SecretAccessKey', {
            password: true,
            placeholder: view.s3?.hasSecretKey ? '已保存密钥，留空则沿用' : 'Secret Key',
          })}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fc-text-secondary)' }}>URL 风格</span>
            <select className='fc-input' value={form.s3UrlStyle} onChange={e => patch({ s3UrlStyle: e.target.value })}>
              {S3_URL_STYLE_OPTIONS.map(o => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          {textField('自定义 User-Agent（可选）', 's3UserAgent')}
        </CommonCard>
      )}

      <SectionHeader title='同步行为' />
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>启用云同步</span>
          <CommonSwitch checked={form.enabled} onChange={next => patch({ enabled: next })} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>自动同步</span>
          <CommonSwitch checked={form.autoSync} onChange={next => patch({ autoSync: next })} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {textField('自动同步间隔（分钟）', 'autoSyncIntervalMinutes', { type: 'number' })}
          {textField('同步档案标识 (profile)', 'profile', { placeholder: 'default' })}
        </div>
        {textField('远端根目录 (remoteRoot)', 'remoteRoot', { placeholder: 'agent2api' })}
        {textField('同步密码（密钥加密密码）', 'syncPassword', {
          password: true,
          placeholder: view.hasSyncPassword ? '已设置同步密码，留空则沿用' : '用于同步账号密钥的加密密码',
        })}
        <p style={{ margin: 0, fontSize: 11.5, lineHeight: 1.55, color: 'var(--fc-text-tertiary)' }}>
          账号等敏感数据用「同步密码」加密后上传，远端服务商看不到明文；WebDAV 密码与 S3 密钥留空表示沿用已保存值。
        </p>
      </CommonCard>

      {testResult ? (
        <CommonCard>
          <pre className='fc-mono' style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 11.5, lineHeight: 1.5 }}>
            {testResult}
          </pre>
        </CommonCard>
      ) : null}
      {actionNote ? (
        <div style={{ padding: '10px 12px', borderRadius: 12, background: 'rgba(22,163,74,0.1)', fontSize: 12.5, lineHeight: 1.5 }}>
          {actionNote}
        </div>
      ) : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <button type='button' className='fc-btn is-primary is-pill' style={{ width: '100%' }} disabled={Boolean(busy)} onClick={() => void runSave()}>
          {busy === 'save' ? '保存中…' : '保存云同步配置'}
        </button>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button type='button' className='fc-btn is-tonal is-pill' disabled={Boolean(busy)} onClick={() => void runTest()}>
            {busy === 'test' ? '测试中…' : '测试连接'}
          </button>
          <button type='button' className='fc-btn is-tonal is-pill' disabled={Boolean(busy)} onClick={() => void inspectRemote()}>
            {busy === 'remote' ? '查询中…' : '查看远端快照'}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button type='button' className='fc-btn is-tonal is-pill' disabled={Boolean(busy)} onClick={() => void doUpload()}>
            {busy === 'upload' ? '上传中…' : confirmUpload ? '确认覆盖远端并上传' : '上传到云端'}
          </button>
          <button
            type='button'
            className='fc-btn is-tonal is-pill'
            style={{ color: confirmDownload ? 'var(--fc-danger)' : undefined }}
            disabled={Boolean(busy)}
            onClick={() => void inspectRemote()}
          >
            {busy === 'download' ? '恢复中…' : '从云端下载'}
          </button>
        </div>

        {confirmUpload ? (
          <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>「上传到云端」将用本机当前数据覆盖远端快照，再次点击上方按钮确认。</div>
        ) : null}

        {needKey ? (
          <CommonCard>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>远端快照使用了另一把加密密钥</div>
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--fc-text-secondary)' }}>
              请输入原机器上的「同步密码」导入密钥后才能解密恢复。{remote?.hasKeyArtifact === false ? '（注意：远端快照缺少密钥文件，可能无法在本机解密。）' : ''}
            </p>
            <input
              type='password'
              className='fc-input'
              placeholder='输入原机器的同步密码'
              value={keyPassword}
              onChange={e => setKeyPassword(e.target.value)}
            />
            <button type='button' className='fc-btn is-primary is-pill' disabled={Boolean(busy) || !keyPassword} onClick={() => void doImportKey()}>
              {busy === 'key' ? '导入中…' : '导入密钥'}
            </button>
          </CommonCard>
        ) : null}

        {confirmDownload ? (
          <CommonCard>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--fc-danger)' }}>确认用云端快照覆盖本机？</div>
            {remote && !remote.empty ? (
              <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)', lineHeight: 1.5 }}>
                远端来源：{remote.deviceName || '未知设备'} · 应用版本 {remote.appVersion || remote.version || '-'} · {remote.createdAt || ''}
              </div>
            ) : null}
            {remote?.compatible === false ? (
              <div style={{ fontSize: 12, color: 'var(--fc-danger)' }}>{remote.incompatibleReason || '远端快照版本不兼容'}</div>
            ) : null}
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--fc-text-secondary)' }}>
              下载会用云端快照替换本机账号与相关配置，服务端会在替换前自动备份本机现有数据。
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type='button' className='fc-btn is-tonal is-pill' style={{ flex: 1 }} disabled={Boolean(busy)} onClick={() => setConfirmDownload(false)}>
                取消
              </button>
              <button type='button' className='fc-btn is-primary is-pill' style={{ flex: 2 }} disabled={Boolean(busy)} onClick={() => void doDownload()}>
                {busy === 'download' ? '正在下载恢复…' : '确认覆盖本机并恢复'}
              </button>
            </div>
          </CommonCard>
        ) : null}

        {remote ? (
          <CommonCard>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>远端快照信息</div>
            {remote.empty ? (
              <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>远端还没有上传过快照。</div>
            ) : (
              <div style={{ fontSize: 12, lineHeight: 1.65, color: 'var(--fc-text-secondary)' }}>
                <div>路径：{remote.remotePath || '-'}</div>
                <div>设备：{remote.deviceName || '-'} · 版本：{remote.appVersion || '-'}</div>
                <div>时间：{remote.createdAt || '-'}</div>
                <div>兼容性：{remote.compatible === false ? `不兼容（${remote.incompatibleReason || ''}）` : '兼容'}</div>
              </div>
            )}
          </CommonCard>
        ) : null}
      </div>
    </>
  ) : (
    <SheetLoadState loading={loading} error={error} onRetry={load} />
  )
}
