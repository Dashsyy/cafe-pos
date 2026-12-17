import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// The font is bundled with the app, so it still works with no internet.
import '@fontsource/kantumruy-pro/khmer-400.css';
import '@fontsource/kantumruy-pro/khmer-600.css';
import '@fontsource/kantumruy-pro/latin-400.css';
import '@fontsource/kantumruy-pro/latin-600.css';
import './styles.css';
import { App } from './App.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
