import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AppProviders } from './AppProviders'
import { App } from './App'
import { DemoBanner } from './components/DemoBanner'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
      <AppProviders>
        <DemoBanner />
        <App />
      </AppProviders>
    </BrowserRouter>
  </StrictMode>,
)
