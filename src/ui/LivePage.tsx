import { useRef, useState } from 'preact/hooks';
import { formatMoney } from '../model/money';
import { existingName, playedLocations } from '../model/locations';
import { newSession, profit, runningProblems, runningSession, stakesLabel, totalBuyIn, validate, type Session } from '../model/session';
import { visibleGames } from '../model/settings';
import { lastBuyIn, lastPlayed, playedStakes, type StakeDraft } from '../model/stakes';
import { formatClock, formatTime, fromInputValue, nowIso } from '../model/time';
import { describeSession, saveMessage, saveSession, type AppState } from '../state';
import { Field, LocationPicker, MoneyInput, StakePicker } from './fields';
import { coloredMoney, go, profitClass, useNow } from './util';

export function LivePage({ st }: { st: AppState }) {
  const running = runningSession(st.sessions);
  return running ? <Running key={running.id} s={running} /> : <StartForm st={st} />;
}

/** Filled in from the last session: at the table, checking it and tapping Start is usually enough. */
function StartForm({ st }: { st: AppState }) {
  const last = lastPlayed(st.sessions);
  const locations = playedLocations(st.sessions);
  const [location, setLocation] = useState(last.location);
  const [stake, setStake] = useState<StakeDraft>(
    last.stake ?? { game: visibleGames(st.settings)[0] ?? 'NLHE', currency: st.settings.defaultCurrency });
  const [buyIn, setBuyIn] = useState<number | undefined>(last.buyIn);
  const [earlier, setEarlier] = useState(false);
  const [startedAt, setStartedAt] = useState('');
  const [error, setError] = useState('');
  const starting = useRef(false);

  /** Another stake brings its own last buy-in. A new one starts empty, and typing its blinds keeps what was entered. */
  function pickStake(next: StakeDraft) {
    setStake(next);
    const known = next.blinds && lastBuyIn(st.sessions, { ...next, blinds: next.blinds });
    if (known || !next.blinds) setBuyIn(known);
  }

  async function start() {
    if (starting.current) return; // a second tap while the first is being saved must not start a second session
    if (!stake.blinds?.bb) return setError('Enter the blinds (at least the big blind).');
    if (!buyIn) return setError('Enter the buy-in amount.');
    const at = fromInputValue(startedAt) ?? nowIso();
    const s = newSession({ start: at, location: existingName(locations, location), ...stake, buyIns: [{ amount: buyIn, at }] });
    const problem = [...validate(s), ...runningProblems(s)][0];
    if (problem) return setError(problem);
    starting.current = true;
    try {
      await saveSession(s, `Start: ${describeSession(s)}`);
    } catch (e) {
      starting.current = false;
      throw e;
    }
  }

  return (
    <form class="stack" onSubmit={(e) => { e.preventDefault(); start(); }}>
      <Field label="Location"><LocationPicker value={location} onChange={setLocation} locations={locations} /></Field>
      <div class="pair">
        <Field label="Stakes"><StakePicker value={stake} onChange={pickStake} stakes={playedStakes(st.sessions)} settings={st.settings} /></Field>
        <Field label="Buy-in"><MoneyInput value={buyIn} onChange={setBuyIn} placeholder="e.g. 300" /></Field>
      </div>
      {earlier && (
        <Field label="Started at" hint="Leave empty to start now.">
          <input class="input" type="datetime-local" value={startedAt} onInput={(e) => setStartedAt(e.currentTarget.value)} />
        </Field>
      )}
      {error && <div class="error">{error}</div>}
      <button class="btn primary big" type="submit">Start session</button>
      {!earlier && <button class="link" type="button" onClick={() => setEarlier(true)}>Started earlier?</button>}
    </form>
  );
}

/** What the rebuy form starts from every time it is opened: 100, in the session's currency. */
const DEFAULT_REBUY = 100_00;

function Running({ s }: { s: Session }) {
  const now = useNow(1000);
  const [mode, setMode] = useState<'idle' | 'rebuy' | 'end'>('idle');
  const [amount, setAmount] = useState<number | undefined>(DEFAULT_REBUY);
  const [cashOut, setCashOut] = useState<number | undefined>();
  const [expenses, setExpenses] = useState<number | undefined>(s.expenses);
  const [notes, setNotes] = useState(s.notes ?? '');
  const [endedAt, setEndedAt] = useState('');
  const [error, setError] = useState('');
  const invested = totalBuyIn(s);
  const result = profit({ ...s, cashOut, expenses });
  const elapsed = now.getTime() - Date.parse(s.start) - (s.breakMinutes ?? 0) * 60000;
  /** Opens or closes the rebuy and end forms. A message from the one that was open goes with it. */
  const show = (next: typeof mode) => {
    setError('');
    setMode(next);
  };

  async function rebuy() {
    if (!amount || amount < 0) return setError('Enter the rebuy amount.');
    await saveSession({ ...s, buyIns: [...s.buyIns, { amount, at: nowIso() }] },
      `Rebuy: ${formatMoney(amount, s.currency)} at ${s.location || 'Unknown'} ${stakesLabel(s)}`);
    show('idle');
  }

  async function removeBuyIn(i: number) {
    if (s.buyIns.length < 2) return;
    if (!confirm(`Remove the ${formatMoney(s.buyIns[i].amount, s.currency)} buy-in?`)) return;
    await saveSession({ ...s, buyIns: s.buyIns.filter((_, j) => j !== i) }, `Remove buy-in: ${describeSession(s)}`);
  }

  async function end() {
    if (cashOut === undefined) return setError('Enter the cash-out amount (0 if you lost it all).');
    const end = fromInputValue(endedAt, { like: s.start }) ?? nowIso();
    const done: Session = { ...s, end, cashOut, expenses: expenses || undefined, notes: notes.trim() || undefined };
    const problem = validate(done)[0];
    if (problem) return setError(problem);
    await saveSession(done, saveMessage(done));
    go('');
  }

  async function discard() {
    if (!confirm('Discard this live session? It will be deleted.')) return;
    await saveSession({ ...s, deleted: true }, `Discard: ${describeSession(s)}`);
  }

  return (
    <div class="stack">
      <div class="card live-head">
        <div class="live-where"><span class="dot" /> {s.location || 'Unknown location'} · {stakesLabel(s)}</div>
        <div class="clock">{formatClock(elapsed)}</div>
        <div class="live-in">In for <strong>{formatMoney(invested, s.currency)}</strong></div>
      </div>

      <ul class="list buyins">
        {s.buyIns.map((b, i) => (
          <li class="row">
            <span>{i === 0 ? 'Buy-in' : `Rebuy ${i}`} · {formatTime(b.at)}</span>
            <span class="row-right">
              {formatMoney(b.amount, s.currency)}
              {s.buyIns.length > 1 && <button class="icon-btn" aria-label="Remove" onClick={() => removeBuyIn(i)}>✕</button>}
            </span>
          </li>
        ))}
      </ul>

      {mode === 'idle' && (
        <>
          <button class="btn primary big" onClick={() => { setAmount(DEFAULT_REBUY); show('rebuy'); }}>Rebuy</button>
          <button class="btn big" onClick={() => show('end')}>End session</button>
        </>
      )}

      {mode === 'rebuy' && (
        <form class="card stack" onSubmit={(e) => { e.preventDefault(); rebuy(); }}>
          <Field label="Rebuy amount"><MoneyInput value={amount} onChange={setAmount} autoFocus /></Field>
          <div class="row-inline">
            <button class="btn primary" type="submit">Add rebuy</button>
            <button class="btn" type="button" onClick={() => show('idle')}>Cancel</button>
          </div>
        </form>
      )}

      {mode === 'end' && (
        <form class="card stack" onSubmit={(e) => { e.preventDefault(); end(); }}>
          <Field label="Cash-out"><MoneyInput value={cashOut} onChange={setCashOut} autoFocus placeholder="Chips you leave with" /></Field>
          <Field label="Tips and expenses" hint="Optional. They come off your profit.">
            <MoneyInput value={expenses} onChange={setExpenses} placeholder="0" />
          </Field>
          {result !== undefined && <div class={'result ' + profitClass(result)}>{coloredMoney(result, s.currency)}</div>}
          <Field label="Notes"><textarea class="input" rows={2} value={notes} onInput={(e) => setNotes(e.currentTarget.value)} /></Field>
          <Field label="Ended at" hint="Leave empty to end now.">
            <input class="input" type="datetime-local" value={endedAt} onInput={(e) => setEndedAt(e.currentTarget.value)} />
          </Field>
          <div class="row-inline">
            <button class="btn primary" type="submit">Save session</button>
            <button class="btn" type="button" onClick={() => show('idle')}>Back</button>
          </div>
        </form>
      )}

      {error && <div class="error">{error}</div>}

      <div class="row-inline subtle-actions">
        <a href={`#/session/${s.id}`}>Edit details</a>
        <button class="link danger" onClick={discard}>Discard session</button>
      </div>
    </div>
  );
}
