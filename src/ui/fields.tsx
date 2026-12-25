import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { amountToInput, parseMoney } from '../model/money';
import type { Blinds } from '../model/session';
import {
  isKnownCurrency, knownCurrencyCodes, visibleCurrencies, visibleGames, withCurrency, withGame, type Settings,
} from '../model/settings';
import { stakeKey, stakeLabel, type Stake, type StakeDraft } from '../model/stakes';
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

/** SB / BB / optional third blind. */
function BlindsInput({ value, onChange }: { value?: Blinds; onChange: (b?: Blinds) => void }) {
  const upd = (patch: Partial<Blinds>) => {
    const next: Blinds = { sb: value?.sb ?? 0, bb: value?.bb ?? 0, ...(value?.third ? { third: value.third } : {}), ...patch };
    if (!next.third) delete next.third;
    onChange(next.sb || next.bb || next.third ? next : undefined);
  };
  return (
    <div class="blinds">
      <label><span>SB</span><MoneyInput value={value?.sb || undefined} onChange={(v) => upd({ sb: v ?? 0 })} /></label>
      <label><span>BB</span><MoneyInput value={value?.bb || undefined} onChange={(v) => upd({ bb: v ?? 0 })} /></label>
      <label><span>3rd</span><MoneyInput value={value?.third || undefined} placeholder="none" onChange={(v) => upd({ third: v || undefined })} /></label>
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
        <input class="input" autoFocus value={v} placeholder={props.placeholder} list={props.list?.length ? 'add-list' : undefined}
          autoCapitalize={props.upper ? 'characters' : 'words'}
          onInput={(e) => setV(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault(); // inside a form, Enter would also submit it: start or save the session as it is
            submit();
          }} />
        <button type="button" class="btn small primary" onClick={submit}>Add</button>
        <button type="button" class="btn small" onClick={props.onCancel}>Cancel</button>
      </div>
      {!!props.list?.length && <datalist id="add-list">{props.list.map((c) => <option value={c} />)}</datalist>}
      {err && <div class="error">{err}</div>}
    </div>
  );
}

/**
 * A drop-down whose last item opens a box for a new entry. `add` saves what was typed and returns the entry as it is
 * now listed, or what is wrong with it.
 */
function PickerWithAdd(props: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  addLabel: string;
  placeholder: string;
  suggestions?: string[];
  upper?: boolean;
  add: (typed: string) => Promise<{ added: string } | { error: string }>;
}) {
  const [adding, setAdding] = useState(false);
  if (adding) {
    return (
      <AddRow placeholder={props.placeholder} upper={props.upper} list={props.suggestions} onCancel={() => setAdding(false)}
        onAdd={async (typed) => {
          const result = await props.add(typed);
          if ('error' in result) return result.error;
          props.onChange(result.added);
          setAdding(false);
        }} />
    );
  }
  // A value that is hidden in Settings, or came with an import, is still shown for the session that has it.
  const options = props.value && !props.options.includes(props.value) ? [...props.options, props.value] : props.options;
  return (
    <select class="input" value={props.value} onChange={(e) => {
      const v = e.currentTarget.value;
      if (v === ADD) setAdding(true);
      else props.onChange(v);
    }}>
      {options.map((o) => <option value={o}>{o}</option>)}
      <option value={ADD}>{props.addLabel}</option>
    </select>
  );
}

/** NLHE, PLO, the user's games, then "+ Add game…". */
function GamePicker({ value, onChange, settings }: { value: string; onChange: (g: string) => void; settings: Settings }) {
  return (
    <PickerWithAdd value={value} onChange={onChange} options={visibleGames(settings)} addLabel="+ Add game…" placeholder="Game name, e.g. Short Deck"
      add={async (typed) => {
        const name = typed.trim();
        if (!name) return { error: 'Enter a name.' };
        const next = withGame(settings, name);
        await updateSettings(next, `Settings: add game ${name}`);
        return { added: next.games.find((g) => g.toLowerCase() === name.toLowerCase())! };
      }} />
  );
}

/** EUR, USD, GBP, the user's currencies, then "+ Add currency…". */
export function CurrencyPicker({ value, onChange, settings }: { value: string; onChange: (c: string) => void; settings: Settings }) {
  return (
    <PickerWithAdd value={value} onChange={onChange} options={visibleCurrencies(settings)} addLabel="+ Add currency…" placeholder="ISO code, e.g. CHF"
      upper suggestions={knownCurrencyCodes()}
      add={async (typed) => {
        const code = typed.trim().toUpperCase();
        if (!isKnownCurrency(code)) return { error: 'Use a 3-letter currency code, e.g. CHF.' };
        await updateSettings(withCurrency(settings, code), `Settings: add currency ${code}`);
        return { added: code };
      }} />
  );
}

/**
 * One drop-down with every location played, the last one first. A new one is typed only after "+ New location…", and
 * exists once a session is saved with it.
 */
export function LocationPicker({ value, onChange, locations }: { value: string; onChange: (v: string) => void; locations: string[] }) {
  const [adding, setAdding] = useState(!locations.length);
  const [before, setBefore] = useState(value);
  if (adding) {
    return (
      <div class="row-inline">
        <input class="input" autoFocus={locations.length > 0} placeholder="Name of the new location" aria-label="New location" value={value}
          autoCapitalize="words" onInput={(e) => onChange(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault(); // done typing: closes the keyboard, and does not start or save the session
            e.currentTarget.blur();
          }} />
        {locations.length > 0 && <button type="button" class="btn small" onClick={() => { onChange(before); setAdding(false); }}>Cancel</button>}
      </div>
    );
  }
  const opts = !value || locations.includes(value) ? locations : [value, ...locations];
  return (
    <select class="input" value={value} onChange={(e) => {
      const v = e.currentTarget.value;
      if (v !== ADD) return onChange(v);
      setBefore(value);
      setAdding(true);
      onChange('');
    }}>
      {!value && <option value="">Choose a location</option>}
      {opts.map((l) => <option value={l}>{l}</option>)}
      <option value={ADD}>+ New location…</option>
    </select>
  );
}

/** One drop-down for game, blinds and currency together ("€2/2 NLHE"). "+ New stake…" opens the separate fields. */
export function StakePicker(props: { value: StakeDraft; onChange: (s: StakeDraft) => void; stakes: Stake[]; settings: Settings }) {
  const { value, onChange, stakes, settings } = props;
  const [adding, setAdding] = useState(!stakes.length);
  const [before, setBefore] = useState(value);
  if (adding) {
    return (
      <div class="new-stake stack tight">
        <BlindsInput value={value.blinds} onChange={(blinds) => onChange({ ...value, blinds })} />
        <div class="pair">
          <GamePicker value={value.game} onChange={(game) => onChange({ ...value, game })} settings={settings} />
          <CurrencyPicker value={value.currency} onChange={(currency) => onChange({ ...value, currency })} settings={settings} />
        </div>
        {stakes.length > 0 && <button type="button" class="btn small" onClick={() => { onChange(before); setAdding(false); }}>Cancel new stake</button>}
      </div>
    );
  }
  const current = value.blinds && { ...value, blinds: value.blinds };
  const key = current ? stakeKey(current) : '';
  const opts = !current || stakes.some((s) => stakeKey(s) === key) ? stakes : [current, ...stakes];
  return (
    <select class="input" value={key} onChange={(e) => {
      const v = e.currentTarget.value;
      const picked = opts.find((s) => stakeKey(s) === v);
      if (picked) return onChange(picked);
      if (v !== ADD) return;
      setBefore(value);
      setAdding(true);
      onChange({ ...value, blinds: undefined });
    }}>
      {!current && <option value="">Choose the stakes</option>}
      {opts.map((s) => <option value={stakeKey(s)}>{stakeLabel(s)}</option>)}
      <option value={ADD}>+ New stake…</option>
    </select>
  );
}
