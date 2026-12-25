import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import { fetchRatesOnOpen } from './rates/refresh';
import { loadState } from './state';
import { requestPersistence } from './store/db';
import { startAutoSync } from './sync/sync';
import './style.css';

render(<App />, document.getElementById('app')!);
if (import.meta.env.DEV && location.search.includes('demo')) import('./dev/demo').then((m) => m.seedDemo()).then(fetchRatesOnOpen);
else loadState().then(() => {
  startAutoSync();
  fetchRatesOnOpen();
});
requestPersistence();

// Offline support. When a new version is deployed, the app asks before reloading.
const update = registerSW({
  onNeedRefresh() {
    window.dispatchEvent(new CustomEvent('app-update', { detail: () => update() }));
  },
  // The browser looks for a new version only when the page is loaded. iOS brings a Home Screen app back as it was
  // left, without loading it again, so it would hear of one only after being swiped away. So: look whenever the app
  // comes back to the front (one small request for sw.js; offline it fails and nothing happens).
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => {});
    });
  },
});
