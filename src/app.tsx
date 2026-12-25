import type { ComponentChildren } from 'preact';
import { useEffect, useErrorBoundary, useState } from 'preact/hooks';
import { isRunning } from './model/session';
import { dismissProblem, useAppState } from './state';
import { SyncBadge } from './ui/Backup';
import { ImportPage } from './ui/ImportPage';
import { LivePage } from './ui/LivePage';
import { SessionForm } from './ui/SessionForm';
import { SessionsPage } from './ui/SessionsPage';
import { SettingsPage } from './ui/SettingsPage';
import { StatsPage } from './ui/StatsPage';
import { TabBar } from './ui/TabBar';
import { useRoute } from './ui/util';

const TITLES: Record<string, string> = {
  '': 'Sessions', live: 'Live session', stats: 'Stats', import: 'Import', settings: 'Settings', session: 'Session',
};

/**
 * One screen that cannot be drawn (a damaged session, a bug) must not blank the whole app: the header and the tab
 * bar stay, so Settings (backup, export) can still be reached.
 */
function Screen({ children }: { children: ComponentChildren }) {
  const [error, retry] = useErrorBoundary();
  if (!error) return <>{children}</>;
  return (
    <section class="card stack">
      <h2>This screen could not be shown</h2>
      <div class="error">{error instanceof Error ? error.message : String(error)}</div>
      <p class="hint">
        Your sessions are still stored on this device. The other tabs may work: Settings has the backup and the export.
      </p>
      <button class="btn" onClick={retry}>Try again</button>
    </section>
  );
}

export function App() {
  const st = useAppState();
  const [page = '', arg] = useRoute();
  const [update, setUpdate] = useState<null | (() => void)>(null);

  useEffect(() => {
    const f = (e: Event) => setUpdate(() => (e as CustomEvent<() => void>).detail);
    addEventListener('app-update', f);
    return () => removeEventListener('app-update', f);
  }, []);
  useEffect(() => window.scrollTo(0, 0), [page, arg]);

  if (!st.loaded) {
    return (
      <div class="loading" role={st.problem ? 'alert' : undefined}>
        {st.problem ? `The sessions stored on this device could not be opened (${st.problem}). Close the app and open it again.` : 'Loading…'}
      </div>
    );
  }

  let body;
  switch (page) {
    case 'live': body = <LivePage st={st} />; break;
    case 'session': body = <SessionForm key={arg} st={st} id={arg} />; break;
    case 'stats': body = <StatsPage st={st} view={arg} />; break;
    case 'settings': body = <SettingsPage st={st} />; break;
    case 'import': body = <ImportPage st={st} />; break;
    default: body = <SessionsPage st={st} />;
  }

  return (
    <div class="app">
      <header class="top">
        <h1>{TITLES[page] ?? 'Sessions'}</h1>
        <SyncBadge st={st} />
      </header>
      {update && (
        <div class="banner">
          A new version is ready. <button class="btn small primary" onClick={update}>Reload</button>
        </div>
      )}
      {st.problem && (
        <div class="banner problem" role="alert">
          <span>
            Something went wrong ({st.problem}). A change you just made may not be saved: check it, or close the app and
            open it again.
          </span>
          <button class="btn small" onClick={dismissProblem}>OK</button>
        </div>
      )}
      <main class="page"><Screen key={`${page}/${arg ?? ''}`}>{body}</Screen></main>
      <TabBar active={page} live={st.sessions.some(isRunning)} />
    </div>
  );
}
