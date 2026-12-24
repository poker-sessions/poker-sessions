import { formatMoney } from '../model/money';
import { durationMinutes, isRunning, profit, stakesLabel, totalBuyIn, type Session } from '../model/session';
import { formatDate, formatDuration, monthKey, monthLabel } from '../model/time';
import type { AppState } from '../state';
import { applyFilter } from '../stats/filter';
import { FilterBar } from './FilterBar';
import { ThreeMonths } from './ThreeMonths';
import { profitClass } from './util';

export function SessionsPage({ st }: { st: AppState }) {
  const list = st.sessions.filter((s) => !s.deleted).sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const live = list.find(isRunning);
  const done = applyFilter(list, st.filter);

  const months: [string, Session[]][] = [];
  for (const s of done) {
    const k = monthKey(s.start);
    if (months.at(-1)?.[0] !== k) months.push([k, []]);
    months.at(-1)![1].push(s);
  }

  return (
    <>
      <div class="actions">
        <a class="btn primary" href="#/live">{live ? 'Back to live session' : 'Start live session'}</a>
        <a class="btn" href="#/session/new">Add past session</a>
      </div>

      {live && (
        <a class="card live-card" href="#/live">
          <span class="dot" /> Live: {live.location || 'Unknown'} · {stakesLabel(live)} · in for{' '}
          {formatMoney(totalBuyIn(live), live.currency)}
        </a>
      )}

      <ThreeMonths st={st} />
      <FilterBar st={st} matching={done.length} />

      {!list.length && (
        <div class="empty">
          <p>No sessions yet.</p>
          <p>Start a live session at the table, add a past one, or <a href="#/import">import your history</a>.</p>
        </div>
      )}

      {!done.length && list.some((s) => !isRunning(s)) && <p class="empty">No sessions match the filter.</p>}

      {months.map(([key, items]) => {
        const currencies = new Set(items.map((s) => s.currency));
        const sum = items.reduce((a, s) => a + (profit(s) ?? 0), 0);
        return (
          <section key={key}>
            <h2 class="month">
              <span>{monthLabel(key)}</span>
              {currencies.size === 1 && (
                <span class={profitClass(sum)}>{formatMoney(sum, items[0].currency, { signed: true })}</span>
              )}
            </h2>
            <ul class="list">
              {items.map((s) => <SessionRow key={s.id} s={s} />)}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function SessionRow({ s }: { s: Session }) {
  const p = profit(s);
  return (
    <li>
      <a class="row" href={`#/session/${s.id}`}>
        <div class="row-main">
          <div class="row-title">{s.location || 'Unknown location'}</div>
          <div class="row-sub">
            {formatDate(s.start)} · {stakesLabel(s)} · {formatDuration(durationMinutes(s))}
          </div>
        </div>
        <div class={'amount ' + profitClass(p)}>{p === undefined ? '…' : formatMoney(p, s.currency, { signed: true })}</div>
      </a>
    </li>
  );
}
