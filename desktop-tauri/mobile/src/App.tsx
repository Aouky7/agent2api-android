import { useEffect, useState } from 'react'
import { getCachedMobileUpdate } from './core/updater'
import { serverIdentity } from './core/servers'
import { store, useStore, type TabId } from './core/store'
import { ConnectionBanner } from './ui/ConnectionBanner'
import { ErrorBoundary } from './ui/ErrorBoundary'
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
import { MobileBatchFingerprintSheet } from './views/MobileBatchFingerprintSheet'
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
import { PluginUpdatesSheet } from './views/PluginUpdatesSheet'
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
      return (
        <AccountDetailSheet
          account={sheet.account}
          initialQuotaTab={sheet.initialQuotaTab}
          onClose={close}
        />
      )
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
    case 'model-batch-fingerprint':
      return <MobileBatchFingerprintSheet models={sheet.models} onClose={close} />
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
    case 'plugin-updates':
      return <PluginUpdatesSheet onClose={close} />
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
    case 'app-update':
      return <AppUpdateSheet onClose={close} />
    default:
      return null
  }
}

export function App() {
  const { tab, packaged, server, authLost } = useStore()
  const serverKey = serverIdentity()
  const [visitedTabs, setVisitedTabs] = useState<TabId[]>(() => [tab])

  useEffect(() => {
    setVisitedTabs([tab])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey, authLost])

  useEffect(() => {
    setVisitedTabs(prev => (prev.includes(tab) ? prev : [...prev, tab]))
  }, [tab])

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

  const renderTabPane = (id: TabId) => {
    const active = tab === id
    let content = null
    switch (id) {
      case 'dashboard':
        content = <DashboardView active={active} />
        break
      case 'checkin':
        content = <CheckinView active={active} />
        break
      case 'scheduled':
        content = <ScheduledView active={active} />
        break
      case 'accounts':
        content = <AccountsView active={active} />
        break
      case 'models':
        content = <ModelsView active={active} />
        break
      case 'routing':
        content = <RoutingView active={active} />
        break
      case 'keys':
        content = <KeysView active={active} />
        break
      case 'plugins':
        content = <PluginsView active={active} />
        break
      case 'chat':
        content = <ChatView active={active} />
        break
      case 'settings':
        content = <SettingsView active={active} />
        break
    }
    return (
      <div
        key={`${serverKey}:${id}`}
        className={`fc-tab-pane ${active ? 'is-active' : ''}`}
        aria-hidden={!active}
      >
        <ErrorBoundary
          compact
          resetKey={`${serverKey}:${id}`}
          onGoHome={id !== 'dashboard' ? () => store.setTab('dashboard') : undefined}
        >
          {content}
        </ErrorBoundary>
      </div>
    )
  }

  const mountedTabs = visitedTabs.includes(tab) ? visitedTabs : [...visitedTabs, tab]

  return (
    <>
      {mountedTabs.map(renderTabPane)}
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
