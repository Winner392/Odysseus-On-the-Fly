import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OwnerAuthGate } from './components/OwnerAuthGate';
import './index.css';

// Register the PWA service worker for standalone phone installability & offline shell caching
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <OwnerAuthGate>
      {({ user, onSignOut }) => <App ownerEmail={user.email || ''} onSignOut={onSignOut} />}
    </OwnerAuthGate>
  </ErrorBoundary>
);
