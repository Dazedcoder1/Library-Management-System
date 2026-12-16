import { Fragment, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AppProviders } from './AppProviders'
import { App } from './App'
import { DemoBanner } from './components/DemoBanner'
import { OfflineBar } from './components/OfflineBits'
import { registerServiceWorker } from './lib/offline'
import { startTranslator, useLang } from './i18n'
import './index.css'

registerServiceWorker()
void startTranslator()

/** Draws the pages again when the language changes, so dates and numbers follow it. */
function ByLanguage({ children }: { children: ReactNode }) {
  return <Fragment key={useLang()}>{children}</Fragment>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
      <AppProviders>
        <DemoBanner />
        <ByLanguage>
          <App />
        </ByLanguage>
        <OfflineBar />
      </AppProviders>
    </BrowserRouter>
  </StrictMode>,
)
