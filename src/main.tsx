import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import './style.css';

render(<App />, document.getElementById('app')!);

// Offline support. When a new version is deployed, the app asks before reloading.
const update = registerSW({
  onNeedRefresh() {
    window.dispatchEvent(new CustomEvent('app-update', { detail: () => update() }));
  },
});
