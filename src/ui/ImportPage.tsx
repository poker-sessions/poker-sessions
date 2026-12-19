import { useMemo, useState } from 'preact/hooks';
import { IMPORTERS } from '../import/importers';
import type { DateOrder } from '../import/parse';
import { applyBackupFile, applyImport, prepare, previewImport, type Prepared } from '../import/run';
import { formatMoney } from '../model/money';
import { formatDate } from '../model/time';
import type { AppState } from '../state';
import { CurrencyPicker, Field } from './fields';
import { profitClass } from './util';

export function ImportPage({ st }: { st: AppState }) {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [dateOrder, setDateOrder] = useState<DateOrder>('dmy');
  const [currency, setCurrency] = useState(st.settings.defaultCurrency);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');

  async function pick(input: HTMLInputElement) {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    const text = await f.text();
    const p = prepare(text);
    setFile({ name: f.name, text });
    setPrep(p);
    setDone('');
    if (p.kind === 'table' && p.dateOrder !== 'ambiguous') setDateOrder(p.dateOrder);
  }

  const preview = useMemo(
    () => (prep?.kind === 'table' ? previewImport(prep, { dateOrder, currency }, st.sessions, st.settings) : null),
    [prep, dateOrder, currency, st.sessions, st.settings],
  );

  async function run(action: () => Promise<string>) {
    setBusy(true);
    try {
      setDone(await action());
      setPrep(null);
      setFile(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="stack">
      <section class="card stack">
        <p class="hint">
          Export a CSV from the other app, save it to Files (or email it to yourself and save the attachment), then choose
          it here. You see a preview before anything is saved, and importing the same file twice adds nothing.
        </p>
        <p class="hint">Recognised now: {IMPORTERS.map((i) => i.label).join(', ')}, and backup files from this app.</p>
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
          {prep.headers.length > 0 && (
            <p class="hint">Columns found: {prep.headers.slice(0, 30).join(', ')}</p>
          )}
          <p class="hint">Share this file (or its first few lines) so its format can be added.</p>
        </section>
      )}

      {prep?.kind === 'backup' && (
        <section class="card stack">
          <h2>Backup file</h2>
          <p class="hint">{file?.name}: {prep.backup.sessions.filter((s) => !s.deleted).length} sessions. Merging keeps the newer version of each session.</p>
          <button class="btn primary" disabled={busy}
            onClick={() => run(async () => `Merged: ${await applyBackupFile(prep.backup, st)} sessions added or updated.`)}>
            Merge into this phone
          </button>
        </section>
      )}

      {prep?.kind === 'table' && preview && (
        <section class="card stack">
          <h2>{prep.importer.label}</h2>
          <p class="hint">{file?.name}</p>
          {prep.dateOrder === 'ambiguous' && (
            <Field label="Dates in this file" hint="Every date could be read either way. Check one against the other app.">
              <select class="input" value={dateOrder} onChange={(e) => setDateOrder(e.currentTarget.value as DateOrder)}>
                <option value="dmy">Day first (13/02/2025)</option>
                <option value="mdy">Month first (02/13/2025)</option>
              </select>
            </Field>
          )}
          {prep.needsCurrency && (
            <Field label="Currency of this file">
              <CurrencyPicker value={currency} onChange={setCurrency} settings={st.settings} />
            </Field>
          )}

          <div class="tiles">
            <div class="tile"><div class="tile-label">To import</div><div class="tile-value">{preview.fresh.length}</div></div>
            <div class="tile"><div class="tile-label">Already here</div><div class="tile-value">{preview.duplicates}</div></div>
            <div class="tile"><div class="tile-label">Skipped</div><div class="tile-value">{preview.result.skipped.length}</div></div>
            <div class="tile"><div class="tile-label">Hours</div><div class="tile-value">{Math.round(preview.summary.minutes / 60)}</div></div>
            {Object.entries(preview.summary.profit).map(([c, p]) => (
              <div class="tile"><div class="tile-label">Profit {c}</div><div class={'tile-value ' + profitClass(p)}>{formatMoney(p, c, { signed: true })}</div></div>
            ))}
          </div>
          {preview.summary.from && (
            <p class="hint">From {formatDate(preview.summary.from)} to {formatDate(preview.summary.to!)}. Check these totals against the other app.</p>
          )}
          {preview.newGames.length > 0 && <p class="hint">New games added to your list: {preview.newGames.join(', ')}.</p>}
          {preview.newCurrencies.length > 0 && <p class="hint">New currencies added: {preview.newCurrencies.join(', ')}.</p>}
          {preview.result.warnings.map((w) => <p class="hint">{w}</p>)}
          {preview.result.skipped.length > 0 && (
            <details>
              <summary class="hint">Skipped rows</summary>
              <ul class="hint steps">
                {preview.result.skipped.slice(0, 50).map((s) => <li>Line {s.row}: {s.reason}</li>)}
              </ul>
            </details>
          )}
          <button class="btn primary big" disabled={busy || !preview.fresh.length}
            onClick={() => run(async () => {
              await applyImport(preview, prep.importer, file!, st.settings);
              return `Imported ${preview.fresh.length} sessions.`;
            })}>
            {preview.fresh.length ? `Import ${preview.fresh.length} sessions` : 'Nothing new to import'}
          </button>
        </section>
      )}
    </div>
  );
}
