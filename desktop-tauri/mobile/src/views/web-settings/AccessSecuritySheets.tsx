import { useState } from 'react'
import {
  banIpAddress,
  changePanelUsername,
  fetchIpBlacklist,
  fetchIpWhitelist,
  saveIpBlacklistSettings,
  saveIpWhitelistSettings,
  addIpWhitelistEntry,
  removeIpWhitelistEntry,
  clearIpWhitelist,
  unbanIpAddress,
  type IpBanScope,
  type IpBlacklistSettings,
  type IpBlacklistSnapshot,
  type IpWhitelistSettings,
  type IpWhitelistSnapshot,
} from '../../core/api-web-settings'
import { store, useStore } from '../../core/store'
import { InlinePicker } from '../models/shared'
import { CommonCard, CommonSwitch, ListGroup, ListItem, SectionHeader, SegmentedControl, TonalChip } from '../../ui/components'
import { SheetFooterButton, SheetLoadState, SheetShell, parseIntInRange, useSheetData } from './shared'

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function formatRemaining(seconds?: number | null): string {
  if (seconds === null || seconds === undefined) return '永久'
  if (seconds <= 0) return '即将解除'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  if (h > 0) return m > 0 ? `剩余 ${h} 小时 ${m} 分` : `剩余 ${h} 小时`
  if (m > 0) return s > 0 ? `剩余 ${m} 分 ${s} 秒` : `剩余 ${m} 分钟`
  return `剩余 ${s} 秒`
}

/* ─── 登录保护与 IP 黑名单 ───────────────────────────── */

export function IpBlacklistSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const { data, setData, loading, error, reload } = useSheetData<IpBlacklistSnapshot>(fetchIpBlacklist)
  const [busy, setBusy] = useState(false)
  const [maxIn, setMaxIn] = useState<string | null>(null)
  const [minIn, setMinIn] = useState<string | null>(null)
  const [manualIp, setManualIp] = useState('')
  const [manualDur, setManualDur] = useState('60')
  const [manualReason, setManualReason] = useState('')

  const updateSetting = async (patch: Partial<IpBlacklistSettings>) => {
    if (!data || busy) return
    const prev = data
    setData({ ...data, settings: { ...data.settings, ...patch } })
    setBusy(true)
    try {
      setData(await saveIpBlacklistSettings(patch))
      store.toast('IP 防护设置已保存', 'success')
    } catch (e) {
      setData(prev)
      store.toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const saveNumbers = async () => {
    if (!data || busy) return
    try {
      const maxFailures = parseIntInRange(maxIn ?? String(data.settings.maxFailures), 1, 100, '连续失败阈值')
      const banMinutes = parseIntInRange(minIn ?? String(data.settings.banMinutes), 1, 43200, '基础封禁时长')
      setBusy(true)
      setData(await saveIpBlacklistSettings({ maxFailures, banMinutes }))
      setMaxIn(null)
      setMinIn(null)
      store.toast('防爆破阈值已保存', 'success')
    } catch (e) {
      store.toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const doBan = async () => {
    if (!data || busy) return
    const ip = manualIp.trim()
    if (!ip) {
      store.toast('请输入需要封禁的 IP 地址', 'danger')
      return
    }
    if (data.clientIp && ip === data.clientIp) {
      store.toast('该 IP 正是当前连接网关所用的来源 IP，封禁后可能把自己锁在门外，请核对后再操作', 'danger')
      return
    }
    const minutesMap: Record<string, number | null> = {
      '5': 5,
      '15': 15,
      '60': 60,
      '1440': 1440,
      '0': null,
    }
    setBusy(true)
    try {
      setData(await banIpAddress({ ip, durationMinutes: minutesMap[manualDur] ?? 60, reason: manualReason.trim() || undefined }))
      setManualIp('')
      setManualReason('')
      store.toast(`已封禁 IP：${ip}`, 'success')
    } catch (e) {
      store.toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const doUnban = async (ip: string) => {
    if (busy) return
    setBusy(true)
    try {
      setData(await unbanIpAddress(ip))
      store.toast(`已解除封禁：${ip}`, 'success')
    } catch (e) {
      store.toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const s = data?.settings

  return (
    <SheetShell
      embedded={embedded}
      title='登录保护与 IP 黑名单'
      onClose={onClose}
      footer={<SheetFooterButton busy={busy} disabled={!data} onClick={() => void saveNumbers()} label='保存失败阈值与封禁时长' />}
    >
      {data && s ? (
        <>
          <CommonCard>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                当前来源 IP：<b className='fc-mono' style={{ color: 'var(--fc-text)' }}>{data.clientIp || '未知'}</b>
              </span>
              <TonalChip tone={data.entries.length ? 'warning' : 'success'}>已封禁 {data.entries.length} 个</TonalChip>
            </div>
          </CommonCard>

          <SectionHeader title='自动封禁策略' />
          <ListGroup>
            <ListItem
              icon='shield'
              iconTone='green'
              title='启用登录防爆破封禁'
              subtitle='连续登录失败达到阈值后自动封禁来源 IP'
              trailing={
                <CommonSwitch checked={s.enabled} disabled={busy} onChange={next => void updateSetting({ enabled: next })} />
              }
            />
            <ListItem
              icon='shield'
              iconTone='blue'
              title='豁免本机回环地址'
              subtitle='不封禁 127.0.0.1 / ::1，避免本机网关把自己锁在管理面板外'
              trailing={
                <CommonSwitch
                  checked={s.exemptLoopback}
                  disabled={busy}
                  onChange={next => void updateSetting({ exemptLoopback: next })}
                />
              }
            />
            <ListItem
              icon='repeat'
              iconTone='amber'
              title='递增封禁时长'
              subtitle={`24 小时内反复触发按倍数延长封禁（封顶 ${data.progressiveCapMinutes || 1440} 分钟）`}
              trailing={
                <CommonSwitch
                  checked={s.progressive}
                  disabled={busy}
                  onChange={next => void updateSetting({ progressive: next })}
                />
              }
            />
          </ListGroup>

          <SectionHeader title='封禁范围' />
          <SegmentedControl<IpBanScope>
            inCard
            options={[
              { id: 'panel', label: '仅管理面板' },
              { id: 'all', label: '全部接口（含模型调用）' },
            ]}
            value={s.scope}
            onChange={next => void updateSetting({ scope: next })}
          />

          <SectionHeader title='阈值设置' />
          <CommonCard>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ fontSize: 13.5, fontWeight: 600 }}>连续失败阈值（1–100 次）</span>
                <input
                  type='number'
                  className='fc-input'
                  style={{ width: 110, textAlign: 'right' }}
                  value={maxIn ?? String(s.maxFailures)}
                  onChange={e => setMaxIn(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ fontSize: 13.5, fontWeight: 600 }}>基础封禁分钟（1–43200）</span>
                <input
                  type='number'
                  className='fc-input'
                  style={{ width: 110, textAlign: 'right' }}
                  value={minIn ?? String(s.banMinutes)}
                  onChange={e => setMinIn(e.target.value)}
                />
              </div>
            </div>
          </CommonCard>

          <SectionHeader title='手动封禁 IP' />
          <CommonCard>
            <input
              className='fc-input'
              placeholder='输入要封禁的 IP 地址'
              value={manualIp}
              onChange={e => setManualIp(e.target.value)}
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 8 }}>
              <select className='fc-input' value={manualDur} onChange={e => setManualDur(e.target.value)}>
                <option value='5'>封禁 5 分钟</option>
                <option value='15'>封禁 15 分钟</option>
                <option value='60'>封禁 1 小时</option>
                <option value='1440'>封禁 24 小时</option>
                <option value='0'>永久封禁</option>
              </select>
              <input
                className='fc-input'
                placeholder='原因（选填）'
                value={manualReason}
                onChange={e => setManualReason(e.target.value)}
              />
            </div>
            <button
              type='button'
              className='fc-btn is-tonal is-pill'
              style={{ width: '100%' }}
              disabled={busy || !manualIp.trim()}
              onClick={() => void doBan()}
            >
              封禁该 IP
            </button>
          </CommonCard>

          <SectionHeader title='当前封禁列表' />
          {data.entries.length ? (
            <ListGroup>
              {data.entries.map(entry => (
                <ListItem
                  key={entry.ip}
                  icon='shield'
                  iconTone='rose'
                  title={
                    <span className='fc-mono' style={{ fontSize: 13.5 }}>
                      {entry.ip} · {entry.source === 'manual' ? '手动' : '自动'}
                    </span>
                  }
                  subtitle={`${formatRemaining(entry.remainingSeconds)}${entry.reason ? ` · ${entry.reason}` : ''}`}
                  trailing={
                    <button
                      type='button'
                      className='fc-btn is-sm is-tonal is-pill'
                      disabled={busy}
                      onClick={e => {
                        e.stopPropagation()
                        void doUnban(entry.ip)
                      }}
                    >
                      解封
                    </button>
                  }
                />
              ))}
            </ListGroup>
          ) : (
            <div style={{ padding: '4px 2px', fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
              当前没有被封禁的 IP 地址。
            </div>
          )}
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={reload} />
      )}
    </SheetShell>
  )
}

/* ─── 修改管理员用户名 ───────────────────────────────── */

export function UsernameSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const { session } = useStore()
  const currentName = (session as { username?: string } | null)?.username || ''
  const [name, setName] = useState(currentName)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const nextName = name.trim()
    if (!password) {
      store.toast('请输入当前密码确认身份', 'danger')
      return
    }
    if (nextName.length < 1 || nextName.length > 64) {
      store.toast('管理员账号需为 1–64 个字符', 'danger')
      return
    }
    if (nextName === currentName) {
      store.toast('新账号不能与当前账号相同')
      return
    }
    setBusy(true)
    try {
      const res = await changePanelUsername(password, nextName)
      store.toast(`管理员账号已更新为 ${res.username || nextName}`, 'success')
      onClose()
    } catch (e) {
      store.toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SheetShell
      embedded={embedded}
      title='修改管理员用户名'
      onClose={onClose}
      footer={<SheetFooterButton busy={busy} onClick={() => void submit()} label='确认修改用户名' />}
    >
      <CommonCard>
        <div style={{ fontSize: 12.5, lineHeight: 1.65, color: 'var(--fc-text-secondary)' }}>
          对应 Web 设置 → 账户里的「管理员账号」。修改后下次登录管理面板请使用新账号名，当前会话不会退出。
        </div>
      </CommonCard>
      <SectionHeader title='账号信息' />
      <CommonCard>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600 }}>新管理员账号</span>
          <input
            className='fc-input'
            autoCapitalize='off'
            autoCorrect='off'
            placeholder='1–64 个字符'
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600 }}>当前密码（身份验证）</span>
          <input
            type='password'
            className='fc-input'
            placeholder='输入当前管理员密码'
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
        </div>
      </CommonCard>
    </SheetShell>
  )
}

/* ─── IP 白名单 ─────────────────────────────────────────── */

export function IpWhitelistSheet({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const { data, setData, loading, error, reload } = useSheetData<IpWhitelistSnapshot>(fetchIpWhitelist)
  const [busy, setBusy] = useState(false)
  const [cidr, setCidr] = useState('')
  const [note, setNote] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)

  const updateSetting = async (patch: Partial<IpWhitelistSettings>) => {
    if (!data || busy) return
    const prev = data
    setData({ ...data, settings: { ...data.settings, ...patch } })
    setBusy(true)
    try {
      setData(await saveIpWhitelistSettings(patch))
      store.toast('IP 白名单设置已保存', 'success')
    } catch (e) {
      setData(prev)
      store.toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const doAdd = async (raw?: string) => {
    if (!data || busy) return
    const value = (raw ?? cidr).trim()
    if (!value) {
      store.toast('请输入 IP 或 CIDR 网段（如 192.168.1.0/24）', 'danger')
      return
    }
    setBusy(true)
    try {
      setData(await addIpWhitelistEntry({ cidr: value, note: note.trim() || undefined }))
      if (!raw) { setCidr(''); setNote('') }
      store.toast(`已加入白名单：${value}`, 'success')
    } catch (e) {
      store.toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const doRemove = async (item: string) => {
    if (busy) return
    setBusy(true)
    try {
      setData(await removeIpWhitelistEntry(item))
      store.toast(`已移除白名单：${item}`, 'success')
    } catch (e) {
      store.toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const doClear = async () => {
    if (busy) return
    if (!confirmClear) { setConfirmClear(true); return }
    setBusy(true)
    try {
      setData(await clearIpWhitelist())
      setConfirmClear(false)
      store.toast('已清空手动白名单', 'success')
    } catch (e) {
      store.toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const s = data?.settings
  return (
    <SheetShell
      embedded={embedded}
      title='IP 白名单'
      onClose={onClose}
    >
      {data && s ? (
        <>
          <CommonCard>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)' }}>
                当前来源 IP：<b className='fc-mono' style={{ color: 'var(--fc-text)' }}>{data.clientIp || '未知'}</b>
              </span>
              <TonalChip tone={s.enabled ? 'success' : 'neutral'}>{s.enabled ? '已启用' : '未启用'}</TonalChip>
            </div>
            {data.envEntries.length > 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--fc-text-tertiary)', marginTop: 6, lineHeight: 1.5 }}>
                环境变量白名单：{data.envEntries.join(', ')}{data.envDisabled ? '（已被环境变量开关停用）' : ''}
              </div>
            ) : null}
          </CommonCard>

          <ListGroup>
            <ListItem
              icon='shield'
              iconTone='green'
              title='启用 IP 白名单'
              subtitle='启用后仅白名单内的来源地址可访问所选范围'
              trailing={<CommonSwitch checked={s.enabled} disabled={busy} onChange={next => void updateSetting({ enabled: next })} />}
            />
            <div style={{ padding: '10px 14px' }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>生效范围</div>
              <InlinePicker
                value={s.scope}
                options={[
                  { value: 'all', label: '全部接口（管理面板 + /v1 网关）' },
                  { value: 'panel', label: '仅管理面板与登录接口' },
                  { value: 'gateway', label: '仅网关 /v1 接口' },
                ]}
                title='白名单生效范围'
                onSelect={next => void updateSetting({ scope: next as IpWhitelistSettings['scope'] })}
              />
            </div>
            <ListItem
              icon='shield'
              iconTone='blue'
              title='豁免本机回环 (127.0.0.1)'
              subtitle='防止手机本机网关把 App 自己挡在门外，建议保持开启'
              trailing={<CommonSwitch checked={s.exemptLoopback} disabled={busy} onChange={next => void updateSetting({ exemptLoopback: next })} />}
            />
          </ListGroup>

          <SectionHeader title='添加允许地址（IP 或 CIDR）' />
          <CommonCard>
            <input
              type='text'
              className='fc-input fc-mono'
              value={cidr}
              onChange={e => setCidr(e.target.value)}
              placeholder='例如 192.168.1.0/24 或 203.0.113.5'
              autoCapitalize='off'
              autoCorrect='off'
            />
            <input
              type='text'
              className='fc-input'
              style={{ marginTop: 8 }}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder='备注（选填，如：家里宽带）'
            />
            <button type='button' className='fc-btn is-primary' style={{ width: '100%', marginTop: 10 }} disabled={busy} onClick={() => void doAdd()}>
              加入白名单
            </button>
            {data.clientIp ? (
              <button
                type='button'
                className='fc-btn is-tonal'
                style={{ width: '100%', marginTop: 8 }}
                disabled={busy}
                onClick={() => void doAdd(data.clientIp || undefined)}
              >
                把当前来源 IP（{data.clientIp}）加入
              </button>
            ) : null}
          </CommonCard>

          <SectionHeader
            title={`已配置条目 (${data.entries.length})`}
            trailing={
              data.entries.length > 0 ? (
                <button type='button' className='rt-link-btn' style={{ color: 'var(--fc-danger)' }} disabled={busy} onClick={() => void doClear()}>
                  {confirmClear ? '再点一次确认清空' : '清空'}
                </button>
              ) : undefined
            }
          />
          <ListGroup>
            {data.entries.length === 0 ? (
              <div style={{ padding: '14px', fontSize: 12.5, color: 'var(--fc-text-tertiary)' }}>
                暂无手动添加的白名单条目；开启白名单前建议先添加常用网段并保留回环豁免。
              </div>
            ) : (
              data.entries.map(item => (
                <ListItem
                  key={item.cidr}
                  icon='globe'
                  iconTone='blue'
                  title={<span className='fc-mono'>{item.cidr}</span>}
                  subtitle={item.note || undefined}
                  trailing={
                    <button type='button' className='fc-btn is-sm is-tonal' disabled={busy} onClick={() => void doRemove(item.cidr)}>
                      移除
                    </button>
                  }
                />
              ))
            )}
          </ListGroup>
        </>
      ) : (
        <SheetLoadState loading={loading} error={error} onRetry={() => void reload()} />
      )}
    </SheetShell>
  )
}
