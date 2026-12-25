import { useState } from 'preact/hooks';
import { existingName, playedLocations } from '../model/locations';
import {
  alignBuyIns, durationMinutes, endIfCashedOut, isRunning, newSession, profit, runningProblems, validate, type Session,
} from '../model/session';
import { visibleGames } from '../model/settings';
import { lastPlayed, playedStakes } from '../model/stakes';
import { formatDuration, formatTime, fromInputValue, nowIso, toInputValue, toLocalIso } from '../model/time';
import { deleteSession, saveMessage, saveSession, type AppState } from '../state';
import { Field, LocationPicker, MoneyInput, StakePicker } from './fields';
import { coloredMoney, go, profitClass } from './util';

/** A past session, defaulting to the location, stakes and buy-in played last, ending now after 4 hours. */
function blank(st: AppState): Session {
  const end = new Date();
  end.setMinutes(Math.floor(end.getMinutes() / 15) * 15, 0, 0);
  const start = toLocalIso(new Date(end.getTime() - 4 * 3600_000));
  const last = lastPlayed(st.sessions);
  return newSession({
    start,
    end: toLocalIso(end),
    location: last.location,
    game: last.stake?.game ?? visibleGames(st.settings)[0] ?? 'NLHE',
    blinds: last.stake?.blinds,
    currency: last.stake?.currency ?? st.settings.defaultCurrency,
    buyIns: last.buyIn ? [{ amount: last.buyIn, at: start }] : [],
  });
}

export function SessionForm({ st, id }: { st: AppState; id?: string }) {
  const existing = id && id !== 'new' ? st.sessions.find((s) => s.id === id && !s.deleted) : undefined;
  const [d, setD] = useState<Session | null>(() => existing ?? (id === 'new' ? blank(st) : null));
  const [errors, setErrors] = useState<string[]>([]);
  if (!d) return <p class="empty">Session not found. <a href="#/">Back to sessions</a></p>;

  const set = (patch: Partial<Session>) => setD({ ...d, ...patch });
  const locations = playedLocations(st.sessions);
  const running = !!existing && isRunning(existing);
  const p = profit(d);

  async function save() {
    // Drop empty rebuy rows (an empty first row is reported by validate).
    const buyIns = d!.buyIns.filter((b, i) => i === 0 || b.amount > 0);
    let next = alignBuyIns({ ...d!, buyIns });
    if (running) next = endIfCashedOut(next);
    const errs = validate(next);
    if (running) errs.push(...runningProblems(next));
    if (buyIns.length && !buyIns[0].amount) errs.push('Enter the buy-in amount.');
    if (!running && next.cashOut === undefined) errs.push('Enter the cash-out.');
    if (!running && !next.end) errs.push('Enter the end time.');
    if (!next.blinds?.bb) errs.push('Enter the blinds (at least the big blind).');
    setErrors(errs);
    if (errs.length) return;
    const clean: Session = { ...next, location: existingName(locations, next.location), notes: next.notes?.trim() || undefined, expenses: next.expenses || undefined };
    await saveSession(clean, saveMessage(clean));
    go(isRunning(clean) ? 'live' : '');
  }

  async function remove() {
    if (existing && confirm('Delete this session?')) {
      await deleteSession(existing);
      go('');
    }
  }

  const setBuyIn = (i: number, amount?: number) =>
    set({ buyIns: d.buyIns.map((b, j) => (j === i ? { ...b, amount: amount ?? 0 } : b)) });

  return (
    <form class="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Field label="Start">
        <input class="input" type="datetime-local" value={toInputValue(d.start)}
          onInput={(e) => set({ start: fromInputValue(e.currentTarget.value) ?? d.start })} />
      </Field>
      <Field label="End" hint={running ? 'Leave empty while still playing.' : undefined}>
        <input class="input" type="datetime-local" value={toInputValue(d.end)}
          onInput={(e) => set({ end: fromInputValue(e.currentTarget.value) })} />
      </Field>
      <Field label="Breaks (minutes)">
        <input class="input" type="number" inputMode="numeric" min={0} value={d.breakMinutes ?? ''}
          onInput={(e) => set({ breakMinutes: Number(e.currentTarget.value) || undefined })} />
      </Field>
      <Field label="Location"><LocationPicker value={d.location} onChange={(location) => set({ location })} locations={locations} /></Field>
      <Field label="Stakes">
        <StakePicker value={{ game: d.game, blinds: d.blinds, currency: d.currency }} onChange={set} stakes={playedStakes(st.sessions)} settings={st.settings} />
      </Field>

      <Field label="Buy-ins">
        <div class="stack tight">
          {d.buyIns.map((b, i) => (
            <div class="row-inline">
              <span class="buyin-label">
                {i === 0 ? 'Buy-in' : `Rebuy ${i}`}
                {/* Rebuys without a time of their own (imported, or added afterwards) carry the start time. */}
                {i > 0 && Date.parse(b.at) !== Date.parse(d.start) && <small>{formatTime(b.at)}</small>}
              </span>
              <MoneyInput value={b.amount || undefined} onChange={(v) => setBuyIn(i, v)} />
              <button type="button" class="icon-btn" aria-label="Remove" onClick={() => set({ buyIns: d.buyIns.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          <button type="button" class="btn small" onClick={() => set({ buyIns: [...d.buyIns, { amount: 0, at: running ? nowIso() : d.start }] })}>
            {d.buyIns.length ? '+ Add rebuy' : '+ Add buy-in'}
          </button>
        </div>
      </Field>

      <Field label="Cash-out" hint={running ? 'Leave empty while still playing. An amount ends the session: now, or at the end time above.' : undefined}>
        <MoneyInput value={d.cashOut} onChange={(cashOut) => set({ cashOut })} />
      </Field>
      <Field label="Tips and expenses"><MoneyInput value={d.expenses} onChange={(expenses) => set({ expenses })} placeholder="0" /></Field>
      <Field label="Notes"><textarea class="input" rows={3} value={d.notes ?? ''} onInput={(e) => set({ notes: e.currentTarget.value })} /></Field>

      {p !== undefined && (
        <div class={'result ' + profitClass(p)}>
          {coloredMoney(p, d.currency)}
          {d.end && <span class="result-sub"> in {formatDuration(durationMinutes(d))}</span>}
        </div>
      )}
      {errors.map((e) => <div class="error">{e}</div>)}

      <button class="btn primary big" type="submit">Save</button>
      <div class="row-inline subtle-actions">
        <a href={running ? '#/live' : '#/'}>Cancel</a>
        {existing && <button type="button" class="link danger" onClick={remove}>Delete session</button>}
      </div>
    </form>
  );
}
