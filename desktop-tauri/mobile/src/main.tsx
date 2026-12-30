import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ErrorBoundary } from './ui/ErrorBoundary'
import './ui/flclash.css'
import './ui/flclash-controls.css'
import './ui/flclash-stats.css'
import './ui/flclash-plugins.css'
import './ui/flclash-models.css'
import './ui/flclash-routing.css'
import './ui/quota.css'

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>,
  )
}
