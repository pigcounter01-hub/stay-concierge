import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { I18nProvider } from './lib/i18n'
import { initialLocale, loadLocale } from './lib/i18nCore'
import { installGlobalErrorHandlers } from './lib/errors'
import { BASE_PATH } from './lib/basePath'

installGlobalErrorHandlers()

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(`${BASE_PATH}sw.js`, { scope: BASE_PATH })
      .catch(() => undefined)
  })
}

function renderApp() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nProvider>
        <App />
      </I18nProvider>
    </StrictMode>,
  )
}

// 첫 화면 언어가 한국어가 아니면 사전 청크를 먼저 받아 한국어 깜빡임을 막는다.
// 네트워크가 느리면 1.5초 뒤 한국어 폴백으로 먼저 그리고, 도착하면 교체된다.
const firstLocale = initialLocale()
if (firstLocale === 'ko') {
  renderApp()
} else {
  let rendered = false
  const renderOnce = () => {
    if (!rendered) {
      rendered = true
      renderApp()
    }
  }
  window.setTimeout(renderOnce, 1500)
  loadLocale(firstLocale)
    .catch(() => undefined)
    .finally(renderOnce)
}
