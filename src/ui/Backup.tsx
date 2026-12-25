import { useState } from 'preact/hooks';
import { formatDate, formatTime } from '../model/time';
import { setGithub, type AppState } from '../state';
import { describeError, GithubRepo, tokenProblem } from '../sync/github';
import { requestSync } from '../sync/sync';
import { Field } from './fields';
import { useNow } from './util';

function ago(iso: string, now: Date): string {
  const min = Math.floor((now.getTime() - Date.parse(iso)) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return `on ${formatDate(iso)}`;
}

/** Header badge: is everything backed up? Tapping it opens Settings. */
export function SyncBadge({ st }: { st: AppState }) {
  const now = useNow(30_000);
  const { sync, github } = st;
  let text: string;
  let cls = '';
  if (!github) {
    text = 'Backup off';
    cls = 'warn';
  } else if (sync.syncing) {
    text = 'Backing up…';
  } else if (sync.error) {
    const offline = sync.pending ? `Offline · ${sync.pending} not backed up` : 'Offline';
    text = sync.error.kind === 'offline' ? offline : sync.error.kind === 'public' ? 'Repo is public' : 'Backup failed';
    cls = sync.error.kind === 'offline' ? 'warn' : 'bad';
  } else if (sync.dirty) {
    text = `${sync.pending} not backed up`;
    cls = 'warn';
  } else {
    text = sync.lastSyncAt ? `Backed up ${ago(sync.lastSyncAt, now)}` : 'Backed up';
    cls = 'good';
  }
  return <a class={'badge ' + cls} href="#/settings">{text}</a>;
}

/** Settings section: connect the private data repo, see the backup status, sync now. */
export function BackupSettings({ st }: { st: AppState }) {
  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState('poker-sessions-data');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function connect() {
    const cfg = { owner: owner.trim(), repo: repo.trim(), token: token.trim() };
    if (!cfg.owner || !cfg.repo || !cfg.token) return setMsg('Fill in all three fields.');
    const problem = tokenProblem(cfg.token);
    if (problem) return setMsg(problem);
    setBusy(true);
    setMsg('');
    try {
      const info = await new GithubRepo(cfg).repoInfo();
      if (!info.private) {
        setMsg(`${info.fullName} is public: anyone could read your sessions. Make it private on GitHub, then connect again.`);
        return;
      }
      if (info.canPush === false) {
        setMsg('This token can read the repo but not write to it. Give it Contents: Read and write.');
        return;
      }
      await setGithub(cfg);
      setToken('');
      await requestSync();
    } catch (e) {
      setMsg(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  if (st.github) {
    const { sync } = st;
    return (
      <section class="card stack">
        <h2>Backup to GitHub</h2>
        <p class="hint">
          Every save is committed to <strong>{st.github.owner}/{st.github.repo}</strong> (sessions.json).
          {sync.lastSyncAt && <> Last backup: {formatDate(sync.lastSyncAt)} {formatTime(sync.lastSyncAt)}.</>}
        </p>
        {sync.dirty && <p class="hint">{sync.pending} change{sync.pending === 1 ? '' : 's'} waiting.</p>}
        {sync.error && <div class="error">{sync.error.text}</div>}
        <div class="row-inline">
          <button class="btn primary" disabled={sync.syncing} onClick={() => requestSync()}>
            {sync.syncing ? 'Syncing…' : 'Sync now'}
          </button>
          <button class="btn" onClick={() => confirm('Disconnect from GitHub? Sessions stay on this phone; backups stop.') && setGithub(null)}>
            Disconnect
          </button>
        </div>
        <p class="hint">Sync also brings in sessions saved on another device. On a new phone, connecting restores everything.</p>
      </section>
    );
  }

  return (
    <section class="card stack">
      <h2>Backup to GitHub</h2>
      <p class="hint">
        Not set up: sessions live only on this phone. Connect a <strong>private</strong> GitHub repo and every save is
        committed there.
      </p>
      <Field label="GitHub user"><input class="input" autoCapitalize="none" autoCorrect="off" value={owner} onInput={(e) => setOwner(e.currentTarget.value)} /></Field>
      <Field label="Data repo"><input class="input" autoCapitalize="none" autoCorrect="off" value={repo} onInput={(e) => setRepo(e.currentTarget.value)} /></Field>
      <Field label="Token" hint="Stored only on this device.">
        <input class="input" type="password" autoComplete="off" value={token} onInput={(e) => setToken(e.currentTarget.value)} placeholder="github_pat_…" />
      </Field>
      <details>
        <summary class="hint">How to create the token</summary>
        <ol class="hint steps">
          <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → new fine-grained token</a>.</li>
          <li>Repository access: <em>Only select repositories</em> → your data repo.</li>
          <li>Permissions → Repository permissions → <em>Contents: Read and write</em>.</li>
          <li>Set an expiry, generate, copy, paste here.</li>
          <li>Make a separate token for each device, so a lost phone means deleting one token.</li>
        </ol>
      </details>
      {msg && <div class="error">{msg}</div>}
      <button class="btn primary" disabled={busy} onClick={connect}>{busy ? 'Checking…' : 'Connect'}</button>
    </section>
  );
}
