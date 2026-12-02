import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { startAutoUpdateWatcher } from './services/autoUpdateManager.ts';
import './index.css';

if (typeof window !== 'undefined') {
  let swRegistration: ServiceWorkerRegistration | null = null;

  if ('serviceWorker' in navigator) {
    if (import.meta.env.DEV) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => undefined);
    } else {
      registerSW({
        immediate: true,
        onRegisteredSW(_swUrl, registration) {
          swRegistration = registration || null;
        },
        onNeedRefresh() {
          // Keep the app completely still without disrupting user sessions or audio playback
        },
        onRegisterError() {
          // Service worker registration optional inside sandboxed preview frames
        },
      });
    }
  }

  startAutoUpdateWatcher(() => swRegistration);
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

