import { useEffect, useState } from 'preact/hooks';
import { backupJson, sessionsCsv, shareFile } from '../export';
import { visibleCurrencies, withCurrency, withGame } from '../model/settings';
import { saveSessions, updateSettings, type AppState } from '../state';
import { BackupSettings } from './Backup';
import { CurrencyPicker, Field } from './fields';

export function SettingsPage({ st }: { st: AppState }) {
  const s = st.settings;
  const today = new Date().toISOString().slice(0, 10);

  async function renameGame(from: string, raw: string): Promise<string | void> {
    const to = raw.trim();
    if (!to || to === from) return;
    if (s.games.some((g) => g !== from && g.toLowerCase() === to.toLowerCase())) return 'That game already exists.';
    const swap = (g: string) => (g === from ? to : g);
    await updateSettings({ ...s, games: s.games.map(swap), hiddenGames: s.hiddenGames.map(swap) }, `Settings: rename game ${from} to ${to}`);
    const affected = st.sessions.filter((x) => x.game === from && !x.deleted);
    if (affected.length && confirm(`Also rename ${from} to ${to} in ${affected.length} past session(s)?`)) {
      await saveSessions(affected.map((x) => ({ ...x, game: to })), `Rename game ${from} to ${to} in ${affected.length} sessions`);
    }
  }

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div class="stack">
      <BackupSettings st={st} />
      <section class="card stack">
        <h2>Defaults</h2>
        <Field label="Default currency" hint="New sessions start in this currency.">
          <CurrencyPicker value={s.defaultCurrency} settings={s}
            onChange={(c) => updateSettings({ ...withCurrency(st.settings, c), defaultCurrency: c }, `Settings: default currency ${c}`)} />
        </Field>
      </section>

      <section class="card stack">
        <h2>Games</h2>
        <ListEditor
          items={s.games}
          hidden={s.hiddenGames}
          onToggle={(g) => updateSettings({ ...s, hiddenGames: toggle(s.hiddenGames, g) }, `Settings: show/hide game ${g}`)}
          onRename={renameGame}
          onAdd={async (g) => { if (g.trim()) await updateSettings(withGame(s, g), `Settings: add game ${g.trim()}`); }}
          addPlaceholder="Add a game, e.g. Short Deck"
        />
      </section>

      <section class="card stack">
        <h2>Currencies</h2>
        <ListEditor
          items={s.currencies}
          hidden={s.hiddenCurrencies}
          locked={s.defaultCurrency}
          onToggle={(c) => updateSettings({ ...s, hiddenCurrencies: toggle(s.hiddenCurrencies, c) }, `Settings: show/hide currency ${c}`)}
          onAdd={async (raw) => {
            const c = raw.trim().toUpperCase();
            if (!/^[A-Z]{3}$/.test(c)) return 'Use a 3-letter currency code, e.g. CHF.';
            await updateSettings(withCurrency(s, c), `Settings: add currency ${c}`);
          }}
          addPlaceholder="Add a currency code, e.g. CHF"
        />
        <p class="hint">Shown in pickers: {visibleCurrencies(s).join(', ')}.</p>
      </section>

      <section class="card stack">
        <h2>Export</h2>
        <div class="row-inline">
          <button class="btn" onClick={() => shareFile(`poker-sessions-${today}.json`, backupJson(s, st.sessions), 'application/json')}>
            Full backup (JSON)
          </button>
          <button class="btn" onClick={() => shareFile(`poker-sessions-${today}.csv`, sessionsCsv(st.sessions), 'text/csv')}>
            Sessions (CSV)
          </button>
        </div>
      </section>

      <StorageInfo />
      <p class="hint center">Poker Sessions {__APP_VERSION__}</p>
    </div>
  );
}

function ListEditor(props: {
  items: string[];
  hidden: string[];
  locked?: string;
  onToggle: (v: string) => void;
  onRename?: (from: string, to: string) => Promise<string | void>;
  onAdd: (v: string) => Promise<string | void>;
  addPlaceholder: string;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [newItem, setNewItem] = useState('');
  const [err, setErr] = useState('');
  const run = async (p: Promise<string | void>, after: () => void) => {
    const e = await p;
    setErr(e || '');
    if (!e) after();
  };
  return (
    <>
      <ul class="list">
        {props.items.map((v) => (
          <li class="row">
            {editing === v ? (
              <div class="row-inline grow">
                <input class="input" autoFocus value={text} onInput={(e) => setText(e.currentTarget.value)} />
                <button class="btn small primary" onClick={() => run(props.onRename!(v, text), () => setEditing(null))}>Save</button>
                <button class="btn small" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            ) : (
              <>
                <span class={props.hidden.includes(v) ? 'muted' : ''}>{v}{props.hidden.includes(v) ? ' (hidden)' : ''}</span>
                <span class="row-right">
                  {props.onRename && <button class="link" onClick={() => { setEditing(v); setText(v); }}>Rename</button>}
                  {v !== props.locked && (
                    <button class="link" onClick={() => props.onToggle(v)}>{props.hidden.includes(v) ? 'Show' : 'Hide'}</button>
                  )}
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <div class="row-inline">
        <input class="input" value={newItem} placeholder={props.addPlaceholder} onInput={(e) => setNewItem(e.currentTarget.value)} />
        <button class="btn small" onClick={() => run(props.onAdd(newItem), () => setNewItem(''))}>Add</button>
      </div>
      {err && <div class="error">{err}</div>}
    </>
  );
}

function StorageInfo() {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted, () => setPersisted(null));
  }, []);
  return (
    <section class="card">
      <h2>On this device</h2>
      <p class="hint">
        {persisted === true && 'Storage is persistent: the browser will not clear it.'}
        {persisted === false && 'The browser may clear this storage after a long time unused. Add the app to the Home Screen, and set up the GitHub backup.'}
        {persisted === null && 'Storage status unknown.'}
      </p>
    </section>
  );
}
