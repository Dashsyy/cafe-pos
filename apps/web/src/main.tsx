import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// The font is bundled with the app, so it still works with no internet.
import '@fontsource/kantumruy-pro/khmer-400.css';
import '@fontsource/kantumruy-pro/khmer-600.css';
import '@fontsource/kantumruy-pro/latin-400.css';
import '@fontsource/kantumruy-pro/latin-600.css';
import './styles.css';
import { App } from './App.js';
import { CustomerScreen } from './screens/Customer.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* FR-22, FR-29: the customer screen is its own page. */}
    {location.pathname.startsWith('/customer') ? <CustomerScreen /> : <App />}
  </StrictMode>,
);

// NFR-04: keep a copy of the app so it opens with no internet. Only in the built app, not while developing.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Without it the app still works online.
    });
  });
}
