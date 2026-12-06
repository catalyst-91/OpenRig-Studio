import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './App'
import { useStore } from './lib/store'

// exposed for scripted smoke tests in development
;(window as unknown as { __store: typeof useStore }).__store = useStore

document.documentElement.classList.add(`platform-${window.api?.platform ?? 'web'}`)
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

window.addEventListener('error', (event) => window.api.logRendererFault(event.error?.stack ?? event.message))
window.addEventListener('unhandledrejection', (event) => window.api.logRendererFault(event.reason?.stack ?? String(event.reason)))
