import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

// `?s=<slug>` opens the customer storefront page; everything else is the owner app.
// Dynamic imports keep the customer page free of the owner app's code.
async function start() {
  const isCustomer = new URLSearchParams(window.location.search).has('s')
  const Page = isCustomer
    ? (await import('./storefront/customerPage/CustomerPage.tsx')).CustomerPage
    : (await import('./App.tsx')).default
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Page />
    </StrictMode>,
  )
}
void start()
