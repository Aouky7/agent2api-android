import { useEffect, useRef, useState } from 'react'
import {
  fetchOauthSettings,
  pollOauthBindState,
  saveOauthSettings,
  startOauthBind,
  type OauthSettingsData,
} from '../core/api'
import { apiBase, isPackaged, openExternalUrl } from '../core/servers'
import { store } from '../core/store'
import {
  BottomSheet,
  CommonCard,
  CommonSwitch,
  SectionHeader,
  TonalChip,
} from '../ui/components'

export function OauthSheet({ onClose }: { onClose: () => void }) {
  const [saved, setSaved] = useState<OauthSettingsData | null>(null)
  const [busy, setBusy] = useState(false)
  const [binding, setBinding] = useState<'google' | 'github' | 'oidc' | null>(null)
  const mountedRef = useRef(true)

  const [publicBaseUrl, setPublicBaseUrl] = useState('')
  const [gEnabled, setGEnabled] = useState(false)
  const [gId, setGId] = useState('')
  const [gSecret, setGSecret] = useState('')
  const [gEmails, setGEmails] = useState('')

  const [ghEnabled, setGhEnabled] = useState(false)
  const [ghId, setGhId] = useState('')
  const [ghSecret, setGhSecret] = useState('')
  const [ghUsers, setGhUsers] = useState('')

  const [oidcEnabled, setOidcEnabled] = useState(false)
  const [oidcDisplayName, setOidcDisplayName] = useState('')
  const [oidcIssuerUrl, setOidcIssuerUrl] = useState('')
  const [oidcId, setOidcId] = useState('')
  const [oidcSecret, setOidcSecret] = useState('')
  const [oidcClearSecret, setOidcClearSecret] = useState(false)
  const [oidcScopes, setOidcScopes] = useState('openid email profile')
  const [oidcUsers, setOidcUsers] = useState('')

  const applyData = (data: OauthSettingsData) => {
    setSaved(data)
    setPublicBaseUrl(data.publicBaseUrl || '')
    setGEnabled(data.google.enabled)
    setGId(data.google.clientId || '')
    setGSecret('')
    setGEmails((data.google.allowedEmails || []).join('\n'))
    setGhEnabled(data.github.enabled)
    setGhId(data.github.clientId || '')
    setGhSecret('')
    setGhUsers((data.github.allowedUsers || []).join('\n'))
    setOidcEnabled(data.oidc?.enabled === true)
    setOidcDisplayName(data.oidc?.displayName || '')
    setOidcIssuerUrl(data.oidc?.issuerUrl || '')
    setOidcId(data.oidc?.clientId || '')
    setOidcSecret('')
    setOidcClearSecret(false)
    setOidcScopes(data.oidc?.scopes || 'openid email profile')
    setOidcUsers((data.oidc?.allowedUsers || []).join('\n'))
  }

  const load = () => {
    setBusy(true)
    fetchOauthSettings()
      .then(data => {
        if (mountedRef.current) applyData(data)
      })
      .catch(err => {
        if (mountedRef.current) store.toast(err instanceof Error ? err.message : '加载设置失败', 'danger')
      })
      .finally(() => {
        if (mountedRef.current) setBusy(false)
      })
  }

  useEffect(() => {
    mountedRef.current = true
    load()
    return () => {
      mountedRef.current = false
    }
  }, [])

  const origin = publicBaseUrl.trim().replace(/\/+$/, '') || (isPackaged() ? apiBase() : window.location.origin)

  const buildPatch = (enabledOverride?: Partial<Record<'google' | 'github' | 'oidc', boolean>>) => ({
    publicBaseUrl: publicBaseUrl.trim(),
    google: {
      enabled: enabledOverride?.google ?? gEnabled,
      clientId: gId.trim(),
      allowedEmails: gEmails.split(/[\n,，;；]/).map(s => s.trim()).filter(Boolean),
      ...(gSecret.trim() ? { clientSecret: gSecret.trim() } : {}),
    },
    github: {
      enabled: enabledOverride?.github ?? ghEnabled,
      clientId: ghId.trim(),
      allowedUsers: ghUsers.split(/[\n,，;；]/).map(s => s.trim()).filter(Boolean),
      ...(ghSecret.trim() ? { clientSecret: ghSecret.trim() } : {}),
    },
    oidc: {
      enabled: enabledOverride?.oidc ?? oidcEnabled,
      displayName: oidcDisplayName.trim(),
      issuerUrl: oidcIssuerUrl.trim(),
      clientId: oidcId.trim(),
      scopes: oidcScopes.trim() || 'openid email profile',
      allowedUsers: oidcUsers.split(/[\n,，;；]/).map(s => s.trim()).filter(Boolean),
      ...(oidcClearSecret
        ? { clearClientSecret: true }
        : oidcSecret.trim()
          ? { clientSecret: oidcSecret.trim() }
          : {}),
    },
  })

  const handleSave = async (patch: Record<string, unknown>, msg = '第三方登录设置已保存') => {
    setBusy(true)
    try {
      const next = await saveOauthSettings(patch)
      applyData(next)
      store.toast(msg, 'success')
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '保存失败', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const oauthProviderLabel = (provider: 'google' | 'github' | 'oidc') => {
    if (provider === 'google') return 'Google'
    if (provider === 'github') return 'GitHub'
    const custom = oidcDisplayName.trim()
    return custom ? `${custom} (OIDC)` : 'OIDC'
  }

  /** 当前表单里的凭据是否足以启用登录（与 Web 设置页的配置判定一致） */
  const providerReady = (provider: 'google' | 'github' | 'oidc') => {
    if (!saved) return false
    if (provider === 'google') {
      return Boolean(gId.trim()) && Boolean(gSecret.trim() || saved.google.clientSecretSet)
    }
    if (provider === 'github') {
      return Boolean(ghId.trim()) && Boolean(ghSecret.trim() || saved.github.clientSecretSet)
    }
    return Boolean(oidcIssuerUrl.trim()) && Boolean(oidcId.trim())
  }

  /**
   * 开关点击即保存（与 Web 设置页行为一致）：开启前必须已填好凭据，
   * 否则不打开开关并提示先填写；关闭直接保存。保存时带上当前表单全部字段，不会丢失刚输入的内容。
   */
  const handleToggle = async (provider: 'google' | 'github' | 'oidc', next: boolean) => {
    if (!saved || busy) return
    const label = oauthProviderLabel(provider)
    if (next && !providerReady(provider)) {
      store.toast(
        provider === 'oidc'
          ? '请先填写 OIDC 的 Issuer 地址与 Client ID，再开启登录'
          : `请先填写 ${label} 的 Client ID 与 Client Secret，再开启登录`,
        'danger',
      )
      return
    }
    await handleSave(
      buildPatch({ [provider]: next }),
      next ? `已开启 ${label} 登录` : `已关闭 ${label} 登录`,
    )
  }

  const handleBind = async (provider: 'google' | 'github' | 'oidc') => {
    if (binding || !mountedRef.current) return
    setBinding(provider)
    try {
      const { state, authorizeUrl } = await startOauthBind({
        provider,
        origin,
        patch: buildPatch(),
      })
      if (!mountedRef.current) return
      void openExternalUrl(authorizeUrl)
      const startedAt = Date.now()
      let pollFailures = 0
      while (mountedRef.current && Date.now() - startedAt < 180_000) {
        await new Promise(resolve => setTimeout(resolve, 1200))
        if (!mountedRef.current) return
        let poll: Awaited<ReturnType<typeof pollOauthBindState>>
        try {
          poll = await pollOauthBindState(state)
        } catch (err) {
          pollFailures += 1
          if (pollFailures >= 5) throw err
          continue
        }
        if (!mountedRef.current) return
        pollFailures = 0
        if (poll.status === 'pending') continue
        if (poll.status === 'done') {
          load()
          store.toast(`已绑定 ${poll.provider || provider}：${poll.identity || ''}`, 'success')
          return
        }
        store.toast(poll.error || '绑定失败', 'danger')
        return
      }
      if (mountedRef.current) store.toast('绑定超时，请重试', 'danger')
    } catch (err) {
      if (mountedRef.current) store.toast(err instanceof Error ? err.message : '无法发起绑定', 'danger')
    } finally {
      if (mountedRef.current) setBinding(null)
    }
  }

  const locked = busy || !saved || binding !== null

  return (
    <BottomSheet open title='第三方登录 (OAuth)' onClose={onClose}>
      <SectionHeader title='回调与访问地址' />
      <CommonCard>
        <input
          className='fc-input'
          placeholder='面板外部访问地址（可选，如 https://panel.example.com）'
          value={publicBaseUrl}
          disabled={locked}
          onChange={e => setPublicBaseUrl(e.target.value)}
        />
        <div className='fc-mono' style={{ fontSize: 11.5, color: 'var(--fc-text-secondary)', wordBreak: 'break-all' }}>
          回调地址：{origin}/api/panel/oauth/callback
        </div>
      </CommonCard>

      <SectionHeader title='Google 登录' />
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 14.5, fontWeight: 700 }}>Google</span>
            <TonalChip tone={saved?.google.enabled ? 'success' : 'neutral'}>
              {saved?.google.enabled ? '已启用' : '未启用'}
            </TonalChip>
          </div>
          <CommonSwitch checked={gEnabled} disabled={locked} onChange={next => void handleToggle('google', next)} />
        </div>
        <input
          className='fc-input'
          placeholder='Client ID'
          value={gId}
          disabled={locked}
          onChange={e => setGId(e.target.value)}
        />
        <input
          className='fc-input'
          type='password'
          placeholder={saved?.google.clientSecretSet ? 'Client Secret 已保存，留空不修改' : 'Client Secret'}
          value={gSecret}
          disabled={locked}
          onChange={e => setGSecret(e.target.value)}
        />
        <textarea
          className='fc-input'
          rows={2}
          placeholder='允许登录的 Google 邮箱（每行一个）'
          value={gEmails}
          disabled={locked}
          onChange={e => setGEmails(e.target.value)}
        />
        {saved?.google.boundAccounts.length ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {saved.google.boundAccounts.map(acc => (
              <button
                key={acc.id}
                type='button'
                className='fc-btn is-sm is-pill'
                disabled={locked}
                onClick={() => void handleSave({ google: { unbindId: acc.id } }, '已解除 Google 绑定')}
              >
                {acc.email || acc.name || acc.id} ×
              </button>
            ))}
          </div>
        ) : null}
        <button
          type='button'
          className='fc-btn is-sm is-pill'
          disabled={locked || binding !== null || !gId.trim() || (!gSecret.trim() && !saved?.google.clientSecretSet)}
          onClick={() => void handleBind('google')}
        >
          {binding === 'google' ? '等待授权绑定…' : '跳转绑定当前 Google 账号'}
        </button>
      </CommonCard>

      <SectionHeader title='GitHub 登录' />
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 14.5, fontWeight: 700 }}>GitHub</span>
            <TonalChip tone={saved?.github.enabled ? 'success' : 'neutral'}>
              {saved?.github.enabled ? '已启用' : '未启用'}
            </TonalChip>
          </div>
          <CommonSwitch checked={ghEnabled} disabled={locked} onChange={next => void handleToggle('github', next)} />
        </div>
        <input
          className='fc-input'
          placeholder='Client ID'
          value={ghId}
          disabled={locked}
          onChange={e => setGhId(e.target.value)}
        />
        <input
          className='fc-input'
          type='password'
          placeholder={saved?.github.clientSecretSet ? 'Client Secret 已保存，留空不修改' : 'Client Secret'}
          value={ghSecret}
          disabled={locked}
          onChange={e => setGhSecret(e.target.value)}
        />
        <textarea
          className='fc-input'
          rows={2}
          placeholder='允许登录的 GitHub 用户名（每行一个）'
          value={ghUsers}
          disabled={locked}
          onChange={e => setGhUsers(e.target.value)}
        />
        {saved?.github.boundAccounts.length ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {saved.github.boundAccounts.map(acc => (
              <button
                key={acc.id}
                type='button'
                className='fc-btn is-sm is-pill'
                disabled={locked}
                onClick={() => void handleSave({ github: { unbindId: acc.id } }, '已解除 GitHub 绑定')}
              >
                {acc.login || acc.email || acc.id} ×
              </button>
            ))}
          </div>
        ) : null}
        <button
          type='button'
          className='fc-btn is-sm is-pill'
          disabled={locked || binding !== null || !ghId.trim() || (!ghSecret.trim() && !saved?.github.clientSecretSet)}
          onClick={() => void handleBind('github')}
        >
          {binding === 'github' ? '等待授权绑定…' : '跳转绑定当前 GitHub 账号'}
        </button>
      </CommonCard>

      <SectionHeader title='OIDC 登录' />
      <CommonCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 14.5, fontWeight: 700 }}>
              {oidcDisplayName.trim() ? `${oidcDisplayName.trim()} (OIDC)` : 'OIDC'}
            </span>
            <TonalChip tone={saved?.oidc?.enabled ? 'success' : 'neutral'}>
              {saved?.oidc?.enabled ? '已启用' : '未启用'}
            </TonalChip>
          </div>
          <CommonSwitch checked={oidcEnabled} disabled={locked} onChange={next => void handleToggle('oidc', next)} />
        </div>
        <input
          className='fc-input'
          placeholder='显示名称（选填，如 Authentik / Keycloak）'
          value={oidcDisplayName}
          disabled={locked}
          onChange={e => setOidcDisplayName(e.target.value)}
        />
        <input
          className='fc-input'
          placeholder='Issuer 地址（如 https://auth.example.com/application/o/agent2api/）'
          value={oidcIssuerUrl}
          disabled={locked}
          onChange={e => setOidcIssuerUrl(e.target.value)}
        />
        <input
          className='fc-input'
          placeholder='Client ID'
          value={oidcId}
          disabled={locked}
          onChange={e => setOidcId(e.target.value)}
        />
        <input
          className='fc-input'
          type='password'
          placeholder={
            !oidcClearSecret && saved?.oidc?.clientSecretSet
              ? 'Client Secret 已保存，留空不修改'
              : 'Client Secret（PKCE 公开客户端可留空）'
          }
          value={oidcSecret}
          disabled={locked}
          onChange={e => {
            setOidcSecret(e.target.value)
            if (e.target.value.trim() && oidcClearSecret) setOidcClearSecret(false)
          }}
        />
        {!oidcClearSecret && saved?.oidc?.clientSecretSet ? (
          <button
            type='button'
            className='fc-btn is-sm is-pill'
            disabled={locked}
            onClick={() => {
              setOidcClearSecret(true)
              setOidcSecret('')
            }}
          >
            清空已保存的 Client Secret
          </button>
        ) : null}
        <input
          className='fc-input'
          placeholder='Scopes（默认 openid email profile）'
          value={oidcScopes}
          disabled={locked}
          onChange={e => setOidcScopes(e.target.value)}
        />
        <textarea
          className='fc-input'
          rows={2}
          placeholder='允许登录的 OIDC 账号（邮箱 / 用户名 / sub，每行一个）'
          value={oidcUsers}
          disabled={locked}
          onChange={e => setOidcUsers(e.target.value)}
        />
        {saved?.oidc?.boundAccounts.length ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {saved.oidc.boundAccounts.map(acc => (
              <button
                key={acc.id}
                type='button'
                className='fc-btn is-sm is-pill'
                disabled={locked}
                onClick={() => void handleSave({ oidc: { unbindId: acc.id } }, '已解除 OIDC 绑定')}
              >
                {acc.email || acc.login || acc.name || acc.id} ×
              </button>
            ))}
          </div>
        ) : null}
        <button
          type='button'
          className='fc-btn is-sm is-pill'
          disabled={locked || binding !== null || !oidcIssuerUrl.trim() || !oidcId.trim()}
          onClick={() => void handleBind('oidc')}
        >
          {binding === 'oidc' ? '等待授权绑定…' : '跳转绑定当前 OIDC 账号'}
        </button>
      </CommonCard>

      <button
        type='button'
        className='fc-btn is-primary'
        disabled={locked}
        onClick={() => void handleSave(buildPatch())}
      >
        {busy ? '保存中…' : '保存设置'}
      </button>
    </BottomSheet>
  )
}
