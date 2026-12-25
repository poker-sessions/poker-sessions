import { useMemo, useState } from 'preact/hooks';
import type { Importer } from '../import/importers';
import { guessMapping, guessSource, mappedImporter, mappingProblems, ROLES, SOURCE_LABELS, type Mapping, type Role } from '../import/mapped';
import type { DateOrder, Table } from '../import/parse';
import { applyBackupFile, applyImport, prepare, previewImport, withImporter, type Prepared } from '../import/run';
import { formatDate } from '../model/time';
import { refreshRatesAfterImport } from '../rates/refresh';
import type { AppState } from '../state';
import { CurrencyPicker, Field } from './fields';
import { coloredMoney, profitClass, sizeClass } from './util';

type FileText = { name: string; text: string };

export function ImportPage({ st }: { st: AppState }) {
  const [file, setFile] = useState<FileText | null>(null);
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [done, setDone] = useState('');

  async function pick(input: HTMLInputElement) {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    const text = await f.text();
    setFile({ name: f.name, text });
    setPrep(prepare(text));
    setDone('');
  }
  const finish = (message: string) => {
    setDone(message);
    setPrep(null);
    setFile(null);
    void refreshRatesAfterImport();
  };

  return (
    <div class="stack">
      <section class="card stack">
        <p class="hint">
          Export a CSV from the other app (Poker Manager, Poker Bankroll Tracker...), save it to Files or email it to
          yourself, then choose it here. You match its columns once, check a preview, and nothing is saved before you
          confirm. Importing the same file twice adds nothing.
        </p>
        <label class="btn primary big">
          Choose a file
          <input type="file" class="file-input" onChange={(e) => pick(e.currentTarget)} />
        </label>
      </section>

      {done && <div class="card good-card">{done} <a href="#/">See sessions</a></div>}

      {prep?.kind === 'unknown' && (
        <section class="card stack">
          <h2>{file?.name}</h2>
          <div class="error">{prep.reason}</div>
          {prep.headers.length > 0 && <p class="hint">Columns found: {prep.headers.slice(0, 30).join(', ')}</p>}
        </section>
      )}

      {prep?.kind === 'backup' && (
        <section class="card stack">
          <h2>Backup file</h2>
          <p class="hint">{file?.name}: {prep.backup.sessions.filter((s) => !s.deleted).length} sessions. Merging keeps the newer version of each session.</p>
          <button class="btn primary"
            onClick={async () => finish(`Merged: ${await applyBackupFile(prep.backup, st)} sessions added or updated.`)}>
            Merge into this phone
          </button>
        </section>
      )}

      {prep?.kind === 'table' && file && <Preview key={file.name} st={st} prep={prep} file={file} onDone={finish} />}
      {prep?.kind === 'unmapped' && file && <Mapper key={file.name} st={st} table={prep.table} file={file} onDone={finish} />}
    </div>
  );
}

/** Match the file's columns to session fields, then preview. */
function Mapper({ st, table, file, onDone }: { st: AppState; table: Table; file: FileText; onDone: (m: string) => void }) {
  const [app, setApp] = useState(guessSource(file.name));
  const [mapping, setMapping] = useState<Mapping>(() => guessMapping(table.headers));
  // Extra fields that were guessed stay in the main list, so every match can be checked.
  const [shown] = useState(() => Object.keys(mapping) as Role[]);
  const problems = mappingProblems(mapping);
  const importer = useMemo<Importer | null>(
    () => (problems.length ? null : mappedImporter(mapping, app, SOURCE_LABELS[app], table)),
    [mapping, app, table, problems.length],
  );
  const sample = (i: number) => table.rows.find((r) => (r[i] ?? '').trim())?.[i]?.trim() ?? '';
  const setRole = (role: Role, v: string) => {
    const next = { ...mapping };
    if (v === '') delete next[role];
    else next[role] = Number(v);
    setMapping(next);
  };
  const row = ({ role, label }: (typeof ROLES)[number]) => (
    <Field label={label}>
      <select class="input" value={mapping[role] ?? ''} onChange={(e) => setRole(role, e.currentTarget.value)}>
        <option value="">(not in this file)</option>
        {table.headers.map((h, i) => <option value={i}>{h || `Column ${i + 1}`}</option>)}
      </select>
      {mapping[role] !== undefined && <span class="hint">e.g. {sample(mapping[role]!) || '(empty)'}</span>}
    </Field>
  );

  return (
    <>
      <section class="card stack">
        <h2>Match the columns</h2>
        <p class="hint">{file.name}: {table.rows.length} rows, {table.headers.length} columns. The matches below are guesses from the headers. Check each one against its example.</p>
        <Field label="Exported from">
          <select class="input" value={app} onChange={(e) => setApp(e.currentTarget.value as typeof app)}>
            {Object.entries(SOURCE_LABELS).map(([id, label]) => <option value={id}>{label}</option>)}
          </select>
        </Field>
        {ROLES.filter((r) => r.main || shown.includes(r.role)).map(row)}
        <details>
          <summary class="hint">More columns (separate times, blinds, tips, currency, notes...)</summary>
          <div class="stack more-roles">{ROLES.filter((r) => !r.main && !shown.includes(r.role)).map(row)}</div>
        </details>
        {problems.map((p) => <div class="error">{p}</div>)}
      </section>
      {importer && (
        <Preview key={JSON.stringify(mapping) + app} st={st} prep={withImporter(table, importer)} file={file} onDone={onDone} />
      )}
    </>
  );
}

/** What the import would add, to check against the other app, and the Import button. */
function Preview(props: { st: AppState; prep: Extract<Prepared, { kind: 'table' }>; file: FileText; onDone: (m: string) => void }) {
  const { st, prep, file } = props;
  const [dateOrder, setDateOrder] = useState<DateOrder>(prep.dateOrder === 'ambiguous' ? 'dmy' : prep.dateOrder);
  const [currency, setCurrency] = useState(st.settings.defaultCurrency);
  const [busy, setBusy] = useState(false);
  const preview = useMemo(
    () => previewImport(prep, { dateOrder, currency }, st.sessions, st.settings),
    [prep, dateOrder, currency, st.sessions, st.settings],
  );

  async function run() {
    setBusy(true);
    try {
      await applyImport(preview, prep.importer, file, st.settings);
      props.onDone(`Imported ${preview.fresh.length} sessions.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section class="card stack">
      <h2>{prep.importer.label}</h2>
      <p class="hint">{file.name}</p>
      {prep.dateOrder === 'ambiguous' && (
        <Field label="Dates in this file" hint="Every date could be read either way. Check one against the other app.">
          <select class="input" value={dateOrder} onChange={(e) => setDateOrder(e.currentTarget.value as DateOrder)}>
            <option value="dmy">Day first (13/02/2025)</option>
            <option value="mdy">Month first (02/13/2025)</option>
          </select>
        </Field>
      )}
      {prep.needsCurrency && (
        <Field label="Currency of this file" hint="The file does not say. Pick the currency you played in.">
          <CurrencyPicker value={currency} onChange={setCurrency} settings={st.settings} />
        </Field>
      )}

      <div class="tiles">
        <div class="tile"><div class="tile-label">To import</div><div class="tile-value">{preview.fresh.length}</div></div>
        <div class="tile"><div class="tile-label">Already here</div><div class="tile-value">{preview.duplicates}</div></div>
        <div class="tile"><div class="tile-label">Skipped</div><div class="tile-value">{preview.result.skipped.length}</div></div>
        <div class="tile"><div class="tile-label">Hours</div><div class="tile-value">{Math.round(preview.summary.minutes / 60)}</div></div>
        {Object.entries(preview.summary.profit).map(([c, p]) => {
          const v = coloredMoney(p, c);
          return <div class="tile"><div class="tile-label">Profit {c}</div><div class={'tile-value ' + profitClass(p) + sizeClass(v)}>{v}</div></div>;
        })}
      </div>
      {preview.summary.from && (
        <p class="hint">From {formatDate(preview.summary.from)} to {formatDate(preview.summary.to!)}. Profit is after tips and expenses. Check these totals against the other app.</p>
      )}
      {preview.newGames.length > 0 && <p class="hint">New games added to your list: {preview.newGames.join(', ')}.</p>}
      {preview.newCurrencies.length > 0 && <p class="hint">New currencies added: {preview.newCurrencies.join(', ')}.</p>}
      {preview.result.warnings.map((w) => <p class="hint">{w}</p>)}
      {preview.result.skipped.length > 0 && (
        <details>
          <summary class="hint">Skipped rows</summary>
          <ul class="hint steps">{preview.result.skipped.slice(0, 50).map((s) => <li>Line {s.row}: {s.reason}</li>)}</ul>
        </details>
      )}
      <button class="btn primary big" disabled={busy || !preview.fresh.length} onClick={run}>
        {preview.fresh.length ? `Import ${preview.fresh.length} sessions` : 'Nothing new to import'}
      </button>
    </section>
  );
}
