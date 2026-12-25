import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import { fetchRatesOnOpen } from './rates/refresh';
import { loadState, reportProblem } from './state';
import { requestPersistence } from './store/db';
import { startAutoSync } from './sync/sync';
import { lookForUpdates } from './update';
import './style.css';

// Nothing may fail unseen: every save runs in the background of a tap, and so does opening the storage below.
addEventListener('unhandledrejection', (e) => reportProblem(e.reason));
addEventListener('error', (e) => reportProblem(e.error ?? e.message));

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
  onRegisteredSW: (_url, registration) => registration && lookForUpdates(registration),
});
