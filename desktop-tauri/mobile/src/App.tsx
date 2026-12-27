import { useEffect } from 'react'
import { getCachedMobileUpdate } from './core/updater'
import { store, useStore } from './core/store'
import { ConnectionBanner } from './ui/ConnectionBanner'
import { NavigationDock, ToastHost } from './ui/components'
import { UpdateBanner } from './ui/UpdateBanner'
import { AccountDetailSheet } from './views/AccountSheets'
import { AddAccountSheet } from './views/CheckinAndAddSheets'
import { AccountsView } from './views/AccountsView'
import { AuthGateView, ServerSetupView } from './views/AuthView'
import { ChatView } from './views/ChatView'
import { CheckinView } from './views/CheckinView'
import { DashboardView } from './views/DashboardView'
import { KeyEditorSheet } from './views/ForwardingSheets'
import { ModelTestSheet } from './views/models/ModelTestSheet'
import { MappingsOverviewSheet } from './views/models/MappingsOverviewSheet'
import { BatchTestSheet } from './views/models/BatchSheets'
import { ModelTestCapsule } from './views/models/ModelTestCapsule'
import { handleOverlayBack } from './core/back-layers'
import { KeysView } from './views/KeysView'
import { ModelsView } from './views/ModelsView'
import { PluginsView } from './views/PluginsView'
import { NavCustomizerSheet } from './views/NavCustomizerSheet'
import { BackgroundRunSheet } from './views/BackgroundRunSheet'
import { AppearanceSheet } from './views/AppearanceSheet'
import { AllFeaturesSheet } from './views/AllFeaturesSheet'
import {
  ImageCompressSheet,
  QueueSheet,
  RetentionSheet,
  StreamKeepaliveSheet,
  WebToolsSheet,
} from './views/web-settings/TuningSheets'
import { IpBlacklistSheet, UsernameSheet } from './views/web-settings/AccessSecuritySheets'
import { ClientIdentificationSheet, PromptRulesSheet } from './views/web-settings/RuleSheets'
import { AppUpdateSheet } from './views/AppUpdateSheet'
import { GatewaySheet } from './views/GatewaySheet'
import { RoutingView } from './views/RoutingView'
import { ScheduledView } from './views/ScheduledView'
import {
  ForwardingConfigSheet,
  LogsSheet,
  PasswordSheet,
  RequestsSheet,
  ServersSheet,
} from './views/SettingsSheets'
import { NotificationSheet } from './views/NotificationSheet'
import { OauthSheet } from './views/OauthSheet'
import { PricingSheet } from './views/PricingSheet'
import { UsageScheduleSheet } from './views/UsageScheduleSheet'
import { SettingsView } from './views/SettingsView'
import { MobileClaimVerificationNotice } from './views/MobileClaimVerificationNotice'
import { MobileTaskCaptchaNotice } from './views/MobileTaskCaptchaNotice'

function ActiveSheetHost() {
  const { sheet } = useStore()
  if (!sheet) return null
  const close = () => store.closeSheet()

  switch (sheet.kind) {
    case 'servers':
      return <ServersSheet onClose={close} />
    case 'nav-customizer':
      return <NavCustomizerSheet onClose={close} />
    case 'add-account':
      return <AddAccountSheet defaultProvider={sheet.defaultProvider} onClose={close} />
    case 'account-detail':
      return <AccountDetailSheet account={sheet.account} onClose={close} />
    case 'model-test':
      return (
        <ModelTestSheet
          model={sheet.model}
          initialMode={sheet.initialMode}
          initialAccountId={sheet.initialAccountId}
          taskId={sheet.taskId}
          onClose={close}
        />
      )
    case 'batch-test':
      return (
        <BatchTestSheet
          mode={sheet.mode || 'connectivity'}
          models={sheet.models || []}
          taskId={sheet.taskId}
          onClose={close}
        />
      )
    case 'model-mappings':
      return <MappingsOverviewSheet onClose={close} />
    case 'key-editor':
      return <KeyEditorSheet item={sheet.item} onClose={close} />
    case 'requests':
      return <RequestsSheet onClose={close} />
    case 'logs':
      return <LogsSheet onClose={close} />
    case 'forwarding-config':
      return <ForwardingConfigSheet onClose={close} />
    case 'usage-schedule':
      return <UsageScheduleSheet onClose={close} />
    case 'password':
      return <PasswordSheet onClose={close} />
    case 'notifications':
      return <NotificationSheet onClose={close} />
    case 'oauth':
      return <OauthSheet onClose={close} />
    case 'pricing':
      return (
        <PricingSheet
          initialProvider={sheet.provider}
          initialModel={sheet.model}
          initialPricing={sheet.pricing}
          initialTab={sheet.tab}
          onClose={close}
        />
      )
    case 'background-run':
      return <BackgroundRunSheet onClose={close} />
    case 'gateway':
      return <GatewaySheet onClose={close} />
    case 'appearance':
      return <AppearanceSheet focus={sheet.focus} onClose={close} />
    case 'all-features':
      return <AllFeaturesSheet onClose={close} />
    case 'ws-queue':
      return <QueueSheet onClose={close} />
    case 'ws-stream-keepalive':
      return <StreamKeepaliveSheet onClose={close} />
    case 'ws-image-compress':
      return <ImageCompressSheet onClose={close} />
    case 'ws-web-tools':
      return <WebToolsSheet onClose={close} />
    case 'ws-prompt-rules':
      return <PromptRulesSheet onClose={close} />
    case 'ws-client-id':
      return <ClientIdentificationSheet onClose={close} />
    case 'ws-retention':
      return <RetentionSheet onClose={close} />
    case 'ws-ip-blacklist':
      return <IpBlacklistSheet onClose={close} />
    case 'ws-username':
      return <UsernameSheet onClose={close} />
    case 'app-update':
      return <AppUpdateSheet onClose={close} />
    default:
      return null
  }
}

export function App() {
  const { tab, packaged, server, authLost } = useStore()

  useEffect(() => {
    if (server?.base) {
      void store.refresh(true)
    }
  }, [server?.base])

  // 本地网关版：定期（及回到前台时）看一眼自己的发布库有没有新版本。
  // getCachedMobileUpdate 自带 30 分钟本地缓存，不会每次都打 GitHub API。
  useEffect(() => {
    if (!packaged || !server?.base) return
    let cancelled = false
    const tick = () => {
      void getCachedMobileUpdate()
        .then(info => {
          if (!cancelled && info) store.setMobileUpdate(info)
        })
        .catch(() => {})
    }
    const timer = window.setInterval(tick, 15 * 60 * 1000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [packaged, server?.base])

  useEffect(() => {
    const cap = (
      window as Window & {
        Capacitor?: {
          Plugins?: {
            App?: {
              addListener?: (
                eventName: string,
                cb: () => void,
              ) => Promise<{ remove: () => void }> | { remove: () => void }
            }
          }
        }
      }
    ).Capacitor

    const sub = cap?.Plugins?.App?.addListener?.('backButton', () => {
      if (handleOverlayBack()) return
      const current = store.getState()
      if (current.sheet) {
        store.closeSheet()
      } else if (!current.navTabs.includes(current.tab)) {
        store.returnFromSubPage()
      } else if (current.tab !== 'dashboard') {
        store.setTab('dashboard')
      }
    })

    return () => {
      if (sub && typeof (sub as Promise<{ remove: () => void }>).then === 'function') {
        void (sub as Promise<{ remove: () => void }>).then(h => h.remove())
      }
    }
  }, [])

  if (packaged && !server) {
    return (
      <>
        <ServerSetupView />
        <ActiveSheetHost />
        <ToastHost />
      </>
    )
  }

  if (authLost) {
    return (
      <>
        <AuthGateView mode={authLost} />
        <ConnectionBanner />
        <ActiveSheetHost />
        <ToastHost />
      </>
    )
  }

  return (
    <>
      {tab === 'dashboard' ? <DashboardView /> : null}
      {tab === 'checkin' ? <CheckinView /> : null}
      {tab === 'scheduled' ? <ScheduledView /> : null}
      {tab === 'accounts' ? <AccountsView /> : null}
      {tab === 'models' ? <ModelsView /> : null}
      {tab === 'routing' ? <RoutingView /> : null}
      {tab === 'keys' ? <KeysView /> : null}
      {tab === 'plugins' ? <PluginsView /> : null}
      {tab === 'chat' ? <ChatView /> : null}
      {tab === 'settings' ? <SettingsView /> : null}
      <UpdateBanner />
      <ConnectionBanner />
      <MobileClaimVerificationNotice />
      <MobileTaskCaptchaNotice />
      <NavigationDock />
      <ModelTestCapsule />
      <ActiveSheetHost />
      <ToastHost />
    </>
  )
}
