import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { amountToInput, parseMoney } from '../model/money';
import { formatStakes, sameBlinds, type Blinds } from '../model/session';
import {
  isCurrencyCode, knownCurrencyCodes, visibleCurrencies, visibleGames, withCurrency, withGame, type Settings,
} from '../model/settings';
import { updateSettings } from '../state';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ComponentChildren }) {
  return (
    <div class="field">
      <span class="label">{label}</span>
      {children}
      {hint && <span class="hint">{hint}</span>}
    </div>
  );
}

/** Amount input with the decimal keypad. Accepts "250", "250,50", "1.234,50"... and reports cents. */
export function MoneyInput(props: { value?: number; onChange: (cents?: number) => void; placeholder?: string; autoFocus?: boolean }) {
  const { value, onChange } = props;
  const [text, setText] = useState(value === undefined ? '' : amountToInput(value));
  useEffect(() => {
    if ((parseMoney(text) ?? undefined) !== value) setText(value === undefined ? '' : amountToInput(value));
  }, [value]);
  return (
    <input
      class="input"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      autoFocus={props.autoFocus}
      placeholder={props.placeholder}
      value={text}
      onInput={(e) => {
        const t = e.currentTarget.value;
        setText(t);
        onChange(parseMoney(t) ?? undefined);
      }}
    />
  );
}

/** SB / BB / optional third blind, plus one-tap chips for recent levels. */
export function BlindsInput({ value, onChange, suggestions }: { value?: Blinds; onChange: (b?: Blinds) => void; suggestions: Blinds[] }) {
  const upd = (patch: Partial<Blinds>) => {
    const next: Blinds = { sb: value?.sb ?? 0, bb: value?.bb ?? 0, ...(value?.third ? { third: value.third } : {}), ...patch };
    if (!next.third) delete next.third;
    onChange(next.sb || next.bb || next.third ? next : undefined);
  };
  return (
    <div>
      <div class="blinds">
        <label><span>SB</span><MoneyInput value={value?.sb || undefined} onChange={(v) => upd({ sb: v ?? 0 })} /></label>
        <label><span>BB</span><MoneyInput value={value?.bb || undefined} onChange={(v) => upd({ bb: v ?? 0 })} /></label>
        <label><span>3rd</span><MoneyInput value={value?.third || undefined} placeholder="none" onChange={(v) => upd({ third: v || undefined })} /></label>
      </div>
      {suggestions.length > 0 && (
        <div class="chips">
          {suggestions.map((b) => (
            <button type="button" class={'chip' + (sameBlinds(b, value) ? ' on' : '')} onClick={() => onChange(b)}>
              {formatStakes(b)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function LocationInput({ value, onChange, suggestions }: { value: string; onChange: (v: string) => void; suggestions: string[] }) {
  return (
    <div>
      <input class="input" list="locations" placeholder="Casino or card room" value={value} autoCapitalize="words"
        onInput={(e) => onChange(e.currentTarget.value)} />
      <datalist id="locations">{suggestions.map((l) => <option value={l} />)}</datalist>
      {suggestions.length > 0 && (
        <div class="chips">
          {suggestions.slice(0, 4).map((l) => (
            <button type="button" class={'chip' + (l === value ? ' on' : '')} onClick={() => onChange(l)}>{l}</button>
          ))}
        </div>
      )}
    </div>
  );
}

const ADD = '__add__';

/** Inline "add a new entry" row: text box + Add + Cancel. onAdd returns an error message, or nothing. */
function AddRow(props: { placeholder: string; onAdd: (v: string) => Promise<string | void>; onCancel: () => void; list?: string[]; upper?: boolean }) {
  const [v, setV] = useState('');
  const [err, setErr] = useState('');
  async function submit() {
    const e = await props.onAdd(v);
    if (e) setErr(e);
  }
  return (
    <div class="add-row">
      <div class="row-inline">
        <input class="input" autoFocus value={v} placeholder={props.placeholder} list={props.list ? 'add-list' : undefined}
          autoCapitalize={props.upper ? 'characters' : 'words'}
          onInput={(e) => setV(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()} />
        <button type="button" class="btn small primary" onClick={submit}>Add</button>
        <button type="button" class="btn small" onClick={props.onCancel}>Cancel</button>
      </div>
      {props.list && <datalist id="add-list">{props.list.map((c) => <option value={c} />)}</datalist>}
      {err && <div class="error">{err}</div>}
    </div>
  );
}

/** NLHE, PLO, the user's games, then "+ Add game…". */
export function GamePicker({ value, onChange, settings }: { value: string; onChange: (g: string) => void; settings: Settings }) {
  const [adding, setAdding] = useState(false);
  const opts = visibleGames(settings);
  if (value && !opts.includes(value)) opts.push(value);
  if (adding) {
    return (
      <AddRow placeholder="Game name, e.g. Short Deck" onCancel={() => setAdding(false)}
        onAdd={async (raw) => {
          const name = raw.trim();
          if (!name) return 'Enter a name.';
          const next = withGame(settings, name);
          await updateSettings(next, `Settings: add game ${name}`);
          onChange(next.games.find((g) => g.toLowerCase() === name.toLowerCase())!);
          setAdding(false);
        }} />
    );
  }
  return (
    <select class="input" value={value} onChange={(e) => {
      const v = e.currentTarget.value;
      if (v === ADD) setAdding(true);
      else onChange(v);
    }}>
      {opts.map((g) => <option value={g}>{g}</option>)}
      <option value={ADD}>+ Add game…</option>
    </select>
  );
}

/** EUR, USD, GBP, the user's currencies, then "+ Add currency…". */
export function CurrencyPicker({ value, onChange, settings }: { value: string; onChange: (c: string) => void; settings: Settings }) {
  const [adding, setAdding] = useState(false);
  const opts = visibleCurrencies(settings);
  if (value && !opts.includes(value)) opts.push(value);
  if (adding) {
    const known = knownCurrencyCodes();
    return (
      <AddRow placeholder="ISO code, e.g. CHF" upper list={known} onCancel={() => setAdding(false)}
        onAdd={async (raw) => {
          const code = raw.trim().toUpperCase();
          if (!isCurrencyCode(code) || (known.length && !known.includes(code))) return 'Use a 3-letter currency code, e.g. CHF.';
          await updateSettings(withCurrency(settings, code), `Settings: add currency ${code}`);
          onChange(code);
          setAdding(false);
        }} />
    );
  }
  return (
    <select class="input" value={value} onChange={(e) => {
      const v = e.currentTarget.value;
      if (v === ADD) setAdding(true);
      else onChange(v);
    }}>
      {opts.map((c) => <option value={c}>{c}</option>)}
      <option value={ADD}>+ Add currency…</option>
    </select>
  );
}
