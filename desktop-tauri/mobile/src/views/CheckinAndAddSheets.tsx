import { useCallback, useEffect, useRef, useState } from 'react'
import {
  cancelDynamicLogin,
  checkinStoppedNote,
  createAccountDirect,
  fetchCheckinCenter,
  fetchLoginMethods,
  runCheckin,
  setAutoCheckin,
  startDynamicLogin,
  waitDynamicLogin,
  type CheckinCenterPayload,
  type DynamicLoginField,
  type DynamicLoginMethod,
  type DynamicLoginStart,
} from '../core/api'
import { ApiError } from '../core/client'
import { formatRelativeTime, providerDisplayName } from '../core/format'
import { t } from '../core/i18n'
import { openExternalUrl } from '../core/servers'
import { useLoginNoAutoOpen } from '../../../ui-shared/login-browser-prefs'
import {
  DEFAULT_CREDENTIAL_ACCEPT,
  inspectSoftwareExport,
  isKeyPairPemPrompt,
  multilineLoginPrompt,
  NATIVE_TEXT_LIMIT,
  needsBundlePassword,
  totalAccountCount,
  type CredentialUploadItem,
} from '../../../ui-shared/plugin-credential-analysis'
import { AddCustomProviderForm } from './AddCustomProviderForm'
import { MobileCredentialField, type MobileCredentialSpec } from './MobileCredentialField'
import { MobileInteractionPanel } from './MobileInteractionPanel'
import { MobileSmsLogin } from './MobileSmsLogin'
import { store, useStore } from '../core/store'
import {
  BottomSheet,
  CommonCard,
  CommonSwitch,
  ConnectedButtonGroup,
  EmptyBlock,
  ListGroup,
  ListItem,
  RecordCard,
  SectionHeader,
  TonalChip,
} from '../ui/components'
import { GlyphIcon, ProviderAvatar } from '../ui/icons'
import { PickerSheet, PickerTrigger, type PickerOption } from '../ui/pickers'

/* ─── 1. 签到中心抽屉 ────────────────────────────────────── */

export function CheckinSheet({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<CheckinCenterPayload | null>(null)
  const [busyAll, setBusyAll] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const reload = async () => {
    try {
      const res = await fetchCheckinCenter()
      setData(res)
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '加载签到信息失败', 'danger')
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const todayDone = data?.daily?.todayDone ?? 0
  const todayEligible = data?.daily?.todayEligible ?? 0
  const autoEnabled = Boolean(data?.auto?.enabled)

  const groups = data?.daily?.providers || []
  const flatAccounts =
    groups.flatMap(g =>
      (g.accounts || []).map(a => ({ ...a, provider: a.provider || g.provider, providerLabel: g.label })),
    ) ||
    data?.daily?.accounts ||
    []

  const handleRunAll = async () => {
    if (busyAll || busyId) return
    setBusyAll(true)
    try {
      const res = await runCheckin()
      const ok = (res.succeeded ?? 0) + (res.alreadyDone ?? 0)
      const failed = res.failed ?? 0
      store.toast(
        `一键签到完成：成功 ${ok} 个${failed > 0 ? `，失败 ${failed} 个` : ''}${checkinStoppedNote(res)}`,
        failed > 0 ? 'danger' : 'success',
      )
      await reload()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '签到失败', 'danger')
    } finally {
      setBusyAll(false)
    }
  }

  const handleRunOne = async (id: string) => {
    if (busyId || busyAll) return
    setBusyId(id)
    try {
      const res = await runCheckin(id)
      const failed = res.failed ?? 0
      const failRow = res.results?.find(row => row.outcome === 'failed' || row.outcome === 'error') || res.results?.[0]
      store.toast(
        failed > 0 ? failRow?.message || `签到未成功（失败 ${failed} 个）` : '已执行账号签到',
        failed > 0 ? 'danger' : 'success',
      )
      await reload()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '签到失败', 'danger')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <BottomSheet
      open
      title='每日签到中心'
      onClose={onClose}
      actions={
        <button
          type='button'
          className='fc-btn is-primary is-sm is-pill'
          disabled={busyAll || Boolean(busyId) || todayEligible === 0}
          onClick={handleRunAll}
        >
          {busyAll ? '签到中…' : '全部签到'}
        </button>
      }
    >
      <ListGroup>
        <ListItem
          icon='calendar'
          title={`今日进度 ${todayDone} / ${todayEligible}`}
          subtitle='每日定时或手动领取上游免费积分'
          trailing={
            <TonalChip tone={todayDone >= todayEligible && todayEligible > 0 ? 'success' : 'primary'}>
              {todayEligible === 0 ? '无支持账号' : todayDone >= todayEligible ? '已完成' : '待签到'}
            </TonalChip>
          }
        />
        <ListItem
          icon='bolt'
          title='自动每日签到'
          subtitle='网关在后台按计划自动执行签到'
          trailing={
            <CommonSwitch
              checked={autoEnabled}
              onChange={async next => {
                setData(prev => (prev ? { ...prev, auto: { enabled: next } } : prev))
                try {
                  await setAutoCheckin(next)
                  store.toast(next ? '已开启自动签到' : '已关闭自动签到', 'success')
                } catch (err) {
                  store.toast(err instanceof Error ? err.message : '设置失败', 'danger')
                  await reload()
                }
              }}
            />
          }
        />
      </ListGroup>

      {flatAccounts.length === 0 ? (
        <EmptyBlock
          icon='calendar'
          title='暂无支持签到的账号'
          description='添加支持每日签到的提供商账号（如 WorkBuddy、智谱、Qoder 等）后会在此显示'
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <SectionHeader title='账号签到状态' />
          {flatAccounts.map(acc => (
            <RecordCard key={acc.id}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <ProviderAvatar provider={acc.provider} label={acc.providerLabel} size={36} />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 700,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {acc.name || acc.id}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>
                      {providerDisplayName(acc.provider, acc.providerLabel)}
                      {acc.lastAt ? ` · ${formatRelativeTime(acc.lastAt)}` : ''}
                    </div>
                  </div>
                </div>

                {acc.todayDone ? (
                  <TonalChip tone='success'>今日已签</TonalChip>
                ) : (
                  <button
                    type='button'
                    className='fc-btn is-tonal is-sm is-pill'
                    disabled={busyAll || busyId !== null}
                    onClick={() => void handleRunOne(acc.id)}
                  >
                    {busyId === acc.id ? '执行中…' : '签到'}
                  </button>
                )}
              </div>
              {acc.lastMessage ? (
                <div style={{ fontSize: 12, color: 'var(--fc-text-secondary)' }}>
                  {acc.lastMessage}
                </div>
              ) : null}
            </RecordCard>
          ))}
        </div>
      )}
    </BottomSheet>
  )
}

/* ─── 2. 添加账号抽屉（支持动态 OAuth 与凭证录入） ──────── */

export function AddAccountSheet({
  defaultProvider,
  onClose,
}: {
  defaultProvider?: string
  onClose: () => void
}) {
  const { session } = useStore()
  const providers = (session?.accounts?.providers || []).filter(p => p.id && p.loginAvailable !== false)
  const [addTab, setAddTab] = useState<'plugin' | 'preset' | 'custom'>('plugin')

  const [selectedProvider, setSelectedProvider] = useState(
    () => defaultProvider || providers[0]?.id || 'codebuddy',
  )
  const [methods, setMethods] = useState<DynamicLoginMethod[]>([])
  const [methodIdx, setMethodIdx] = useState(0)
  const [loadingMethods, setLoadingMethods] = useState(false)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [uploads, setUploads] = useState<CredentialUploadItem[]>([])
  const [bundlePassword, setBundlePassword] = useState('')
  const [accountName, setAccountName] = useState('')
  const [loginFlow, setLoginFlow] = useState<DynamicLoginStart | null>(null)
  const [smsFlow, setSmsFlow] = useState('')
  const [busy, setBusy] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [providerPickerOpen, setProviderPickerOpen] = useState(false)
  const [selectFieldOpen, setSelectFieldOpen] = useState('')
  const [noAutoOpen, setNoAutoOpen] = useLoginNoAutoOpen()
  const activeFlowRef = useRef('')

  const oauthFlowToken = loginFlow?.state || loginFlow?.flow || ''
  useEffect(() => {
    activeFlowRef.current = oauthFlowToken || smsFlow
  }, [oauthFlowToken, smsFlow])

  const cancelActiveFlow = useCallback(() => {
    const token = activeFlowRef.current
    if (!token) return
    activeFlowRef.current = ''
    setLoginFlow(null)
    setSmsFlow('')
    void cancelDynamicLogin(token)
  }, [])

  const handleClose = useCallback(() => {
    cancelActiveFlow()
    onClose()
  }, [cancelActiveFlow, onClose])

  useEffect(() => () => {
    if (activeFlowRef.current) void cancelDynamicLogin(activeFlowRef.current)
  }, [])

  useEffect(() => {
    if (!selectedProvider) return
    cancelActiveFlow()
    const controller = new AbortController()
    setLoadingMethods(true)
    setStatusMsg('')
    fetchLoginMethods(selectedProvider, controller.signal)
      .then(res => {
        const list = res.methods || []
        setMethods(list)
        setMethodIdx(0)
        setInputs({})
        setUploads([])
        setBundlePassword('')
      })
      .catch(() => {
        setMethods([])
      })
      .finally(() => setLoadingMethods(false))
    return () => controller.abort()
  }, [selectedProvider, cancelActiveFlow])

  useEffect(() => {
    if (!oauthFlowToken) return
    const controller = new AbortController()
    let stopped = false
    let inFlight = false
    let failures = 0
    const deadline = Date.now() + 5 * 60 * 1000
    const timer = setInterval(() => {
      if (stopped || inFlight || controller.signal.aborted) return
      if (Date.now() >= deadline) {
        stopped = true
        clearInterval(timer)
        activeFlowRef.current = ''
        setStatusMsg(t('登录授权超时，请重新发起授权'))
        return
      }
      inFlight = true
      void (async () => {
        try {
          const res = await waitDynamicLogin(oauthFlowToken, controller.signal)
          if (stopped || controller.signal.aborted) return
          failures = 0
          if (res.done) {
            stopped = true
            clearInterval(timer)
            activeFlowRef.current = ''
            if (res.error) {
              setStatusMsg(res.error)
            } else {
              setLoginFlow(null)
              setStatusMsg('')
              store.toast(t('账号授权成功'), 'success')
              void store.refresh(true)
              onClose()
            }
          } else if (res.error) {
            stopped = true
            clearInterval(timer)
            activeFlowRef.current = ''
            setStatusMsg(res.error)
          }
        } catch (err) {
          if (stopped || controller.signal.aborted) return
          const message = err instanceof Error ? err.message : ''
          if ((err instanceof ApiError && err.status === 404) || /登录任务不存在|已过期/.test(message)) {
            stopped = true
            clearInterval(timer)
            activeFlowRef.current = ''
            setStatusMsg(t('登录任务已过期，请重新发起授权'))
            return
          }
          failures += 1
          if (failures >= 8) {
            stopped = true
            clearInterval(timer)
            activeFlowRef.current = ''
            setStatusMsg(t('网络异常导致登录状态查询失败，请检查网络后重新发起授权'))
          }
        } finally {
          inFlight = false
        }
      })()
    }, loginFlow?.pollIntervalMs || 2000)
    return () => {
      stopped = true
      clearInterval(timer)
      controller.abort()
    }
  }, [oauthFlowToken, loginFlow?.pollIntervalMs, onClose])

  const currentMethod = methods[methodIdx]
  const methodIndex = currentMethod?.methodIndex ?? currentMethod?.index ?? methodIdx
  const methodKind = currentMethod?.type || currentMethod?.kind || ''
  const rawPrompts: DynamicLoginField[] = currentMethod?.prompts || currentMethod?.fields || currentMethod?.inputs || []
  const visiblePrompts = rawPrompts.filter(field => {
    if (!field.when) return true
    const currentVal = inputs[field.when.key] ?? ''
    const eq = currentVal === field.when.value
    return field.when.op === 'neq' ? !eq : eq
  })
  const isSmsMethod = methodKind === 'sms' && Boolean(currentMethod?.sms)
  const isDesktopMethod = methodKind === 'desktop' || Boolean(currentMethod?.desktopOnly)
  const isOAuthMethod = !isSmsMethod && !isDesktopMethod && methodKind !== 'api'
  const methodUnavailableReason = currentMethod?.unavailableReason
    || (isDesktopMethod ? t('此登录方式需在电脑桌面端本机读取，手机端暂不支持') : '')

  const primaryCredential: MobileCredentialSpec | undefined = (() => {
    if (currentMethod?.file) {
      return { ...currentMethod.file, declared: true }
    }
    if (methodKind !== 'api' || currentMethod?.dynamicPrompts) return undefined
    const candidate = rawPrompts.find(field => {
      if (field.when) return false
      const key = field.key || field.name || ''
      if (!key) return false
      const promptType = field.type === 'select' ? 'select' : 'text'
      const probe = { key, type: promptType as 'text' | 'select', label: field.label || key, placeholder: field.placeholder }
      return multilineLoginPrompt(probe) && !isKeyPairPemPrompt(probe)
    })
    if (!candidate) return undefined
    const key = candidate.key || candidate.name || ''
    return {
      field: key,
      accept: DEFAULT_CREDENTIAL_ACCEPT,
      maxBytes: NATIVE_TEXT_LIMIT,
      binary: false,
      declared: false,
    }
  })()
  const primaryText = primaryCredential ? (inputs[primaryCredential.field] || '') : ''
  const pastedExport = !uploads.length && primaryCredential ? inspectSoftwareExport(primaryText) : undefined
  const requiresBundlePassword = Boolean(primaryCredential && needsBundlePassword(uploads, primaryText))
  const isMultiImport = uploads.length > 1 || uploads.some(item => item.exportKind === 'multi') || pastedExport?.kind === 'multi'
  const plannedAccountCount = primaryCredential ? totalAccountCount(uploads, primaryText) : 0

  const handleStartOAuth = async () => {
    if (busy || methodUnavailableReason) return
    cancelActiveFlow()
    setBusy(true)
    setStatusMsg('')
    try {
      const payloadInputs: Record<string, string> = {}
      for (const field of visiblePrompts) {
        const key = field.key || field.name || ''
        if (!key) continue
        const fallback = field.default ?? field.defaultValue
        if (inputs[key] !== undefined) payloadInputs[key] = inputs[key]
        else if (fallback !== undefined) payloadInputs[key] = fallback
      }
      const flow = await startDynamicLogin({
        provider: selectedProvider,
        methodIndex,
        inputs: payloadInputs,
      })
      setLoginFlow(flow)
      const authUrl = flow.authUrl || flow.url
      if (authUrl && !noAutoOpen) {
        void openExternalUrl(authUrl)
      }
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('启动登录失败'), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleDirectSubmit = async () => {
    if (busy || methodUnavailableReason) return
    setBusy(true)
    try {
      const payloadInputs: Record<string, string> = {}
      for (const field of visiblePrompts) {
        const key = field.key || field.name || ''
        if (!key) continue
        const fallback = field.default ?? field.defaultValue
        if (inputs[key] !== undefined) payloadInputs[key] = inputs[key]
        else if (fallback !== undefined) payloadInputs[key] = fallback
      }

      const buildFileFields = (
        item: CredentialUploadItem | undefined,
        fieldsMap: Record<string, string>,
      ): { authFileContent?: string; authFileB64?: string; authFileName?: string } => {
        if (!primaryCredential) return {}
        if (item?.base64 && primaryCredential.binary) {
          return { authFileB64: item.base64, authFileName: item.name }
        }
        if (item?.exportKind && item.text !== undefined) {
          return item.name ? { authFileContent: item.text, authFileName: item.name } : { authFileContent: item.text }
        }
        const hasExtra = Object.entries(fieldsMap).some(
          ([k, v]) => k !== primaryCredential.field && k !== 'name' && v.trim(),
        )
        if (hasExtra) return {}
        if (item?.text !== undefined) {
          if (!primaryCredential.declared) return {}
          return item.name ? { authFileContent: item.text, authFileName: item.name } : { authFileContent: item.text }
        }
        const pasted = fieldsMap[primaryCredential.field]
        if (pasted && inspectSoftwareExport(pasted)) {
          return { authFileContent: pasted }
        }
        return {}
      }

      const trimmedPassword = bundlePassword.trim()
      if (requiresBundlePassword && !trimmedPassword) {
        store.toast(t('请输入 zcode-switch 导出包口令'), 'danger')
        return
      }

      const batchItems: CredentialUploadItem[] = uploads.length > 0
        ? uploads
        : (pastedExport?.kind === 'multi' && primaryCredential
            ? [{
                id: 'paste',
                name: '',
                size: primaryText.length,
                text: primaryText,
                exportKind: 'multi',
                accountCount: pastedExport.accountCount,
                ...(pastedExport.sealedKind ? { sealedKind: pastedExport.sealedKind } : {}),
              }]
            : [])

      if (batchItems.length > 1 || batchItems.some(item => item.exportKind === 'multi')) {
        let okCount = 0
        let failCount = 0
        const failedIds = new Set<string>()
        let firstError = ''
        for (const item of batchItems) {
          const itemInputs: Record<string, string> = { ...payloadInputs }
          if (primaryCredential && item.text !== undefined) {
            itemInputs[primaryCredential.field] = item.text
          }
          try {
            const res = await createAccountDirect({
              provider: selectedProvider,
              methodIndex,
              inputs: itemInputs,
              ...(trimmedPassword ? { bundlePassword: trimmedPassword } : {}),
              ...buildFileFields(item, itemInputs),
            })
            if (res?.batch) {
              const imported = (res.added ?? 0) + (res.updated ?? 0)
              okCount += imported
              failCount += res.failed ?? 0
              if (imported === 0 && (res.failed ?? 0) > 0) failedIds.add(item.id)
            } else {
              okCount += 1
            }
          } catch (err) {
            failCount += 1
            failedIds.add(item.id)
            if (!firstError) firstError = err instanceof Error ? err.message : t('添加账号失败')
          }
        }
        void store.refresh(true)
        if (okCount > 0 && failCount === 0) {
          store.toast(t('账号添加成功'), 'success')
          onClose()
          return
        }
        if (okCount > 0) {
          const remaining = uploads.filter(item => failedIds.has(item.id))
          setUploads(remaining)
          store.toast(
            t('已导入 {ok} 个账号，{fail} 项失败', { ok: okCount, fail: failCount }),
            'danger',
          )
          return
        }
        store.toast(firstError || t('添加账号失败'), 'danger')
        return
      }

      const singleItem = uploads[0]
      if (singleItem && primaryCredential && singleItem.text !== undefined) {
        payloadInputs[primaryCredential.field] = singleItem.text
      }
      await createAccountDirect({
        provider: selectedProvider,
        methodIndex,
        name: accountName.trim() || undefined,
        inputs: payloadInputs,
        ...(trimmedPassword ? { bundlePassword: trimmedPassword } : {}),
        ...buildFileFields(singleItem, payloadInputs),
      })
      store.toast(t('账号添加成功'), 'success')
      void store.refresh(true)
      onClose()
    } catch (err) {
      store.toast(err instanceof Error ? err.message : t('添加账号失败'), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet
      open
      title={t('添加账号')}
      onClose={handleClose}
      fixedHeader={
        <ConnectedButtonGroup
          options={[
            { id: 'plugin', label: t('插件登录') },
            { id: 'preset', label: t('API 模板') },
            { id: 'custom', label: t('自建 API') },
          ]}
          value={addTab}
          onChange={next => {
            if (next === addTab) return
            cancelActiveFlow()
            setAddTab(next)
          }}
        />
      }
    >
      {addTab !== 'plugin' ? (
        <AddCustomProviderForm mode={addTab} onSuccess={handleClose} />
      ) : (
        <>
          <CommonCard>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--fc-text-secondary)' }}>
          {t('选择提供商')}
        </div>
        {(() => {
          const providerList: PickerOption[] =
            providers.length > 0
              ? providers.flatMap(p =>
                  p.id
                    ? [
                        {
                          value: p.id,
                          label: providerDisplayName(p.id, p.label),
                          subtitle: p.id,
                        },
                      ]
                    : [],
                )
              : [
                  { value: 'codebuddy', label: 'CodeBuddy' },
                  { value: 'qoder', label: 'Qoder' },
                  { value: 'zcode', label: 'ZCode' },
                  { value: 'zhipu', label: '智谱清言' },
                  { value: 'deepseek', label: 'DeepSeek' },
                  { value: 'kimi', label: 'Kimi' },
                ]
          const currentLabel =
            providerList.find(o => o.value === selectedProvider)?.label
            || providerDisplayName(selectedProvider)
          return (
            <>
              <PickerTrigger
                valueLabel={currentLabel}
                disabled={busy}
                onClick={() => setProviderPickerOpen(true)}
                ariaLabel={t('选择提供商')}
              />
              <PickerSheet
                open={providerPickerOpen}
                title={t('选择提供商')}
                searchable
                searchPlaceholder={t('搜索提供商名称或标识')}
                options={providerList}
                value={selectedProvider}
                onSelect={setSelectedProvider}
                onClose={() => setProviderPickerOpen(false)}
              />
            </>
          )
        })()}

        {methods.length > 1 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {methods.map((m, idx) => (
              <button
                key={idx}
                type='button'
                className={`fc-btn is-sm is-pill ${idx === methodIdx ? 'is-primary' : ''}`}
                onClick={() => {
                  if (idx === methodIdx) return
                  cancelActiveFlow()
                  setMethodIdx(idx)
                  setUploads([])
                  setBundlePassword('')
                  setStatusMsg('')
                }}
              >
                {m.label || m.title || t('方式 {n}', { n: idx + 1 })}
              </button>
            ))}
          </div>
        ) : null}
      </CommonCard>

      <CommonCard>
        {loadingMethods ? (
          <div style={{ fontSize: 13, color: 'var(--fc-text-secondary)', padding: '12px 0' }}>
            {t('正在读取该提供商的登录方式…')}
          </div>
        ) : (
          <>
            {(currentMethod?.instructions || currentMethod?.description) ? (
              <div style={{ fontSize: 12.5, color: 'var(--fc-text-secondary)', lineHeight: 1.5 }}>
                {currentMethod.instructions || currentMethod.description}
              </div>
            ) : null}

            {methodUnavailableReason ? (
              <div className='fc-inner-block' style={{ fontSize: 12.5, color: 'var(--fc-danger)', lineHeight: 1.5 }}>
                {methodUnavailableReason}
              </div>
            ) : null}

            {!isMultiImport ? (
              <input
                type='text'
                className='fc-input'
                value={accountName}
                onChange={e => setAccountName(e.target.value)}
                placeholder={t('备注名称（选填）')}
              />
            ) : null}

            {isSmsMethod && currentMethod?.sms ? (
              <>
                <MobileSmsLogin
                  key={`${selectedProvider}:${methodIndex}`}
                  provider={selectedProvider}
                  methodIndex={methodIndex}
                  config={currentMethod.sms}
                  extraInputs={(() => {
                    const out: Record<string, string> = {}
                    for (const field of visiblePrompts) {
                      const key = field.key || field.name || ''
                      if (!key) continue
                      const fallback = field.default ?? field.defaultValue
                      if (inputs[key] !== undefined) out[key] = inputs[key]
                      else if (fallback !== undefined) out[key] = fallback
                    }
                    return out
                  })()}
                  remark={accountName}
                  disabled={Boolean(methodUnavailableReason)}
                  onFlowChange={setSmsFlow}
                  onSuccess={() => {
                    activeFlowRef.current = ''
                    store.toast(t('账号添加成功'), 'success')
                    void store.refresh(true)
                    onClose()
                  }}
                />
                {visiblePrompts.map((field, idx) => {
                  const key = field.key || field.name || `field_${idx}`
                  const def = field.default ?? field.defaultValue ?? ''
                  const val = inputs[key] !== undefined ? inputs[key] : def
                  const desc = (field.description ?? field.hint ?? '').trim()
                  const isOptional = field.optional === true || field.required === false
                  const lockedField = Boolean(smsFlow) || Boolean(methodUnavailableReason)
                  if (field.type === 'select' && field.options?.length) {
                    const label = field.options.find(opt => opt.value === val)?.label
                    return (
                      <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fc-text-secondary)' }}>
                          {field.label || key}{isOptional ? ` (${t('可选')})` : ''}
                        </span>
                        <PickerTrigger
                          valueLabel={label}
                          placeholder={t('请选择')}
                          disabled={lockedField}
                          onClick={() => setSelectFieldOpen(key)}
                          ariaLabel={field.label || key}
                        />
                        {desc ? <span style={{ fontSize: 11.5, color: 'var(--fc-text-secondary)', lineHeight: 1.5 }}>{desc}</span> : null}
                        <PickerSheet
                          open={selectFieldOpen === key}
                          title={field.label || key}
                          searchable={field.options.length > 8}
                          options={field.options.map(opt => ({ value: opt.value, label: opt.label }))}
                          value={val}
                          onSelect={next => setInputs(prev => ({ ...prev, [key]: next }))}
                          onClose={() => setSelectFieldOpen('')}
                        />
                      </div>
                    )
                  }
                  return (
                    <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fc-text-secondary)' }}>
                          {field.label || key}{isOptional ? ` (${t('可选')})` : ''}
                        </span>
                        {isOptional && !field.secret ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            {def && val !== def ? (
                              <button
                                type='button'
                                disabled={lockedField}
                                style={{ border: 0, background: 'transparent', padding: 0, fontSize: 11.5, color: 'var(--fc-primary)' }}
                                onClick={() => setInputs(prev => ({ ...prev, [key]: def }))}
                              >
                                {t('恢复默认')}
                              </button>
                            ) : null}
                            {val.length > 0 ? (
                              <button
                                type='button'
                                disabled={lockedField}
                                style={{ border: 0, background: 'transparent', padding: 0, fontSize: 11.5, color: 'var(--fc-text-secondary)' }}
                                onClick={() => setInputs(prev => ({ ...prev, [key]: '' }))}
                              >
                                {t('清空')}
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                      <input
                        type={field.secret || field.type === 'password' ? 'password' : 'text'}
                        className='fc-input'
                        disabled={lockedField}
                        value={val}
                        onChange={e => setInputs(prev => ({ ...prev, [key]: e.target.value }))}
                        placeholder={field.placeholder || t('请输入 {label}', { label: field.label || key })}
                      />
                      {desc ? <span style={{ fontSize: 11.5, color: 'var(--fc-text-secondary)', lineHeight: 1.5 }}>{desc}</span> : null}
                    </div>
                  )
                })}
              </>
            ) : (
              <>
                {visiblePrompts.map((field, idx) => {
                  const key = field.key || field.name || `field_${idx}`
                  const def = field.default ?? field.defaultValue ?? ''
                  const val = inputs[key] !== undefined ? inputs[key] : def
                  const desc = (field.description ?? field.hint ?? '').trim()
                  const isOptional = field.optional === true || field.required === false
                  if (field.type === 'select' && field.options?.length) {
                    const label = field.options.find(opt => opt.value === val)?.label
                    return (
                      <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fc-text-secondary)' }}>
                          {field.label || key}
                        </span>
                        <PickerTrigger
                          valueLabel={label}
                          placeholder={t('请选择')}
                          disabled={busy || Boolean(methodUnavailableReason)}
                          onClick={() => setSelectFieldOpen(key)}
                          ariaLabel={field.label || key}
                        />
                        <PickerSheet
                          open={selectFieldOpen === key}
                          title={field.label || key}
                          searchable={field.options.length > 8}
                          options={field.options.map(opt => ({ value: opt.value, label: opt.label }))}
                          value={val}
                          onSelect={next => setInputs(prev => ({ ...prev, [key]: next }))}
                          onClose={() => setSelectFieldOpen('')}
                        />
                      </div>
                    )
                  }
                  const promptType = field.type === 'select' ? 'select' : 'text'
                  const probe = {
                    key,
                    type: promptType as 'text' | 'select',
                    label: field.label || key,
                    placeholder: field.placeholder,
                  }
                  if (primaryCredential && primaryCredential.field === key) {
                    return (
                      <MobileCredentialField
                        key={`${selectedProvider}:${methodIdx}:${key}`}
                        label={field.label || key}
                        placeholder={field.placeholder}
                        spec={primaryCredential}
                        secret={field.secret !== false}
                        multiple
                        resetKey={`${selectedProvider}:${methodIdx}`}
                        value={val}
                        uploads={uploads}
                        disabled={busy || Boolean(methodUnavailableReason)}
                        onChange={next => setInputs(prev => ({ ...prev, [key]: next }))}
                        onUploads={setUploads}
                      />
                    )
                  }
                  if (multilineLoginPrompt(probe)) {
                    return (
                      <MobileCredentialField
                        key={`${selectedProvider}:${methodIdx}:${key}`}
                        label={field.label || key}
                        placeholder={field.placeholder}
                        spec={{
                          field: key,
                          accept: isKeyPairPemPrompt(probe) ? '.pem,.key,.pub,.txt' : '.json,.info,.txt',
                          maxBytes: NATIVE_TEXT_LIMIT,
                          binary: false,
                          declared: false,
                        }}
                        secret={field.secret !== false}
                        multiple={false}
                        resetKey={`${selectedProvider}:${methodIdx}`}
                        value={val}
                        disabled={busy || Boolean(methodUnavailableReason)}
                        onChange={next => setInputs(prev => ({ ...prev, [key]: next }))}
                      />
                    )
                  }
                  return (
                    <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fc-text-secondary)' }}>
                          {field.label || key}{isOptional ? ` (${t('可选')})` : ''}
                        </span>
                        {isOptional && !field.secret ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            {def && val !== def ? (
                              <button
                                type='button'
                                disabled={busy || Boolean(methodUnavailableReason)}
                                style={{ border: 0, background: 'transparent', padding: 0, fontSize: 11.5, color: 'var(--fc-primary)' }}
                                onClick={() => setInputs(prev => ({ ...prev, [key]: def }))}
                              >
                                {t('恢复默认')}
                              </button>
                            ) : null}
                            {val.length > 0 ? (
                              <button
                                type='button'
                                disabled={busy || Boolean(methodUnavailableReason)}
                                style={{ border: 0, background: 'transparent', padding: 0, fontSize: 11.5, color: 'var(--fc-text-secondary)' }}
                                onClick={() => setInputs(prev => ({ ...prev, [key]: '' }))}
                              >
                                {t('清空')}
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                      <input
                        type={field.secret || field.type === 'password' ? 'password' : 'text'}
                        className='fc-input'
                        disabled={busy || Boolean(methodUnavailableReason)}
                        value={val}
                        onChange={e => {
                          const next = e.currentTarget.value
                          setInputs(prev => ({ ...prev, [key]: next }))
                        }}
                        placeholder={field.placeholder || t('请输入 {label}', { label: field.label || key })}
                      />
                      {desc ? <span style={{ fontSize: 11.5, color: 'var(--fc-text-secondary)', lineHeight: 1.5 }}>{desc}</span> : null}
                    </div>
                  )
                })}

                {requiresBundlePassword ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fc-text-secondary)' }}>
                      {t('导出包口令')}
                    </span>
                    <input
                      type='password'
                      className='fc-input'
                      disabled={busy || Boolean(methodUnavailableReason)}
                      value={bundlePassword}
                      onChange={e => setBundlePassword(e.currentTarget.value)}
                      placeholder={t('请输入 zcode-switch 导出 .zsb 时设置的口令')}
                    />
                  </div>
                ) : null}

                {isOAuthMethod ? (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '4px 2px',
                      }}
                    >
                      <span style={{ fontSize: 13, color: 'var(--fc-text-secondary)' }}>
                        {t('不自动打开浏览器')}
                      </span>
                      <CommonSwitch
                        checked={noAutoOpen}
                        disabled={busy}
                        onChange={setNoAutoOpen}
                      />
                    </div>
                    <button
                      type='button'
                      className='fc-btn is-primary'
                      disabled={busy || Boolean(methodUnavailableReason)}
                      onClick={handleStartOAuth}
                    >
                      <GlyphIcon name='link' size={16} />
                      <span>
                        {busy
                          ? t('正在发起登录…')
                          : noAutoOpen
                            ? t('获取授权链接')
                            : (currentMethod?.label || t('获取授权链接并登录'))}
                      </span>
                    </button>
                  </>
                ) : (
                  <button
                    type='button'
                    className='fc-btn is-primary'
                    disabled={busy || Boolean(methodUnavailableReason)}
                    onClick={handleDirectSubmit}
                  >
                    <GlyphIcon name='check' size={16} />
                    <span>
                      {busy
                        ? t('提交中…')
                        : requiresBundlePassword
                          ? t('解密并导入')
                          : plannedAccountCount > 1
                            ? t('批量导入 {count} 个账号', { count: plannedAccountCount })
                            : t('保存并添加账号')}
                    </span>
                  </button>
                )}
              </>
            )}
          </>
        )}
      </CommonCard>

          {loginFlow && !isSmsMethod ? (
            <MobileInteractionPanel
              flow={loginFlow}
              statusMsg={statusMsg}
              onBusyChange={setBusy}
              onCancel={cancelActiveFlow}
            />
          ) : null}
        </>
      )}
    </BottomSheet>
  )
}
