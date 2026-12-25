import { useState } from 'preact/hooks';
import { isFinished } from '../model/session';
import { activeParts, filterOptions, isFiltered, NO_FILTER, RANGES, resultOptions, type ListField, type SessionFilter } from '../stats/filter';
import { changeFilter, type AppState } from '../state';
import { toggled } from './util';

/** The period, always visible in Stats and inside the panel on the session list. */
function RangePicker({ f }: { f: SessionFilter }) {
  return (
    <>
      <div class="seg ranges">
        {RANGES.map(([r, label]) => <button type="button" class={r === f.range ? 'on' : ''} onClick={() => changeFilter((f) => ({ ...f, range: r }))}>{label}</button>)}
      </div>
      {f.range === 'custom' && (
        <div class="two">
          <input class="input" type="date" value={f.from} onInput={(e) => changeFilter((f) => ({ ...f, from: e.currentTarget.value }))} aria-label="From" />
          <input class="input" type="date" value={f.to} onInput={(e) => changeFilter((f) => ({ ...f, to: e.currentTarget.value }))} aria-label="To" />
        </div>
      )}
    </>
  );
}

const SHORT = 8;

function Choices({ title, st, field }: { title: string; st: AppState; field: ListField }) {
  const [all, setAll] = useState(false);
  const f = st.filter;
  const options = filterOptions(st.sessions, field, f);
  if (!options.length || (filterOptions(st.sessions, field).length < 2 && !f[field].length)) return null; // nothing to choose
  const shown = all ? options : options.filter((o, i) => i < SHORT || f[field].includes(o.value));
  return (
    <div>
      <span class="label">{title}</span>
      <div class="chips">
        {shown.map(({ value, count }) => {
          const on = f[field].includes(value);
          return (
            <button type="button" key={value} class={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => changeFilter((f) => ({ ...f, [field]: toggled(f[field], value) }))}>
              {value} <small>{count}</small>
            </button>
          );
        })}
        {options.length > shown.length && <button type="button" class="link" onClick={() => setAll(true)}>Show all {options.length}</button>}
      </div>
    </div>
  );
}

/** Filters for the session list and all of Stats. They share one filter, so the numbers always agree. Each one offers only what is
 * left after the others. */
export function FilterBar({ st, matching, ranges }: { st: AppState; matching: number; ranges?: boolean }) {
  const [open, setOpen] = useState(false);
  const f = st.filter;
  const several = filterOptions(st.sessions, 'currencies').length > 1 || f.currencies.length > 0;
  const currencies = several ? filterOptions(st.sessions, 'currencies', f).map((o) => o.value) : [];
  const results = resultOptions(st.sessions, f);
  const total = st.sessions.filter(isFinished).length;
  if (!total) return null;
  // The currency chips and (in Stats) the period are already on screen.
  const parts = activeParts(f).filter((p) => p.field !== 'currencies' && !(ranges && p.field === 'range'));

  return (
    <div class="filters stack tight">
      {ranges && <RangePicker f={f} />}
      <div class="filter-row">
        <button type="button" class={'chip filter-toggle' + (open ? ' open' : '')} aria-expanded={open} onClick={() => setOpen(!open)}>
          Filter {open ? '▴' : '▾'}
        </button>
        {currencies.map((c) => (
          <button type="button" key={c} class={'chip currency' + (f.currencies.includes(c) ? ' on' : '')} aria-pressed={f.currencies.includes(c)}
            onClick={() => changeFilter((f) => ({ ...f, currencies: toggled(f.currencies, c) }))}>{c}</button>
        ))}
      </div>
      {open && (
        <section class="card stack filter-panel">
          {!ranges && <div><span class="label">Period</span><RangePicker f={f} /></div>}
          <Choices title="Stakes" st={st} field="stakes" />
          <Choices title="Location" st={st} field="locations" />
          <Choices title="Game" st={st} field="games" />
          {results.length > 0 && <div>
            <span class="label">Result</span>
            <div class="chips">
              {results.map(({ value: r, count }) => (
                <button type="button" class={'chip' + (f.result === r ? ' on' : '')} aria-pressed={f.result === r}
                  onClick={() => changeFilter((f) => ({ ...f, result: f.result === r ? '' : r }))}>{r === 'won' ? 'Won' : 'Lost'} <small>{count}</small></button>
              ))}
            </div>
          </div>}
          <button type="button" class="btn small" onClick={() => setOpen(false)}>Done</button>
        </section>
      )}
      {isFiltered(f) && (
        <div class="filter-row active-filters">
          {parts.map((p) => (
            <button type="button" key={p.field + p.label} class="chip on" aria-label={`Remove filter ${p.label}`} onClick={() => changeFilter(p.remove)}>{p.label} ✕</button>
          ))}
          <span class="hint filter-count">{matching} of {total} sessions</span>
          <button type="button" class="link" onClick={() => changeFilter(() => NO_FILTER)}>Clear</button>
        </div>
      )}
    </div>
  );
}
