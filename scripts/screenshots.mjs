// Drives headless Firefox at iPhone width through the main flows, checks the results and saves screenshots.
// Usage: start the dev server (npx vite --host 127.0.0.1 --port 5317), then
//   node scripts/screenshots.mjs http://127.0.0.1:5317/poker-sessions/ <out-dir>
// Needs `firefox` on PATH. Uses WebDriver BiDi directly (Node 22's built-in WebSocket), no test framework.
// (Chromium could not load local pages on the dev machine, so this uses Firefox.)
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// With a third argument (a sessions.json backup), it loads that file into a fresh browser through Import →
// "Merge into this phone" instead, and prints and screenshots the session list and the stats per currency.
const [base, outArg, backupFile] = process.argv.slice(2);
if (!base || !outArg) {
  console.error('usage: node scripts/screenshots.mjs <base-url> <out-dir> [sessions.json]');
  process.exit(2);
}
const out = resolve(outArg);
const W = 390, H = 844, PORT = 9227;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = spawn('firefox', [
  '--headless', '--no-remote', '--profile', mkdtempSync(join(out, 'profile-')), '--remote-debugging-port', String(PORT),
]);
process.on('exit', () => browser.kill()); // also when a setup step throws
await new Promise((res, rej) => {
  let buf = '';
  const onData = (d) => {
    buf += d;
    if (/WebDriver BiDi listening/.test(buf)) res();
  };
  browser.stderr.on('data', onData);
  browser.stdout.on('data', onData);
  browser.on('exit', () => rej(new Error('firefox exited:\n' + buf)));
  setTimeout(() => rej(new Error('firefox did not start:\n' + buf)), 30_000);
});

const ws = new WebSocket(`ws://127.0.0.1:${PORT}/session`);
await new Promise((r, j) => {
  ws.onopen = r;
  ws.onerror = () => j(new Error('could not connect to firefox'));
});
let nextId = 0;
const pending = new Map();
const problems = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.type === 'error' ? p.rej(new Error(`${m.error}: ${m.message}`)) : p.res(m.result);
  } else if (m.method === 'log.entryAdded' && (m.params.level === 'error' || m.params.type === 'javascript')) {
    problems.push(`page ${m.params.type} error: ${m.params.text}`);
  }
};
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = ++nextId;
    const t = setTimeout(() => rej(new Error('no answer to ' + method)), 15_000);
    pending.set(id, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
    ws.send(JSON.stringify({ id, method, params }));
  });

await send('session.new', { capabilities: {} });
await send('session.subscribe', { events: ['log.entryAdded'] });
const { context } = await send('browsingContext.create', { type: 'tab' });
await send('browsingContext.setViewport', { context, viewport: { width: W, height: H }, devicePixelRatio: 2 });

async function ev(expression) {
  const r = await send('script.evaluate', { expression, target: { context }, awaitPromise: true, resultOwnership: 'none' });
  if (r.type === 'exception') throw new Error(r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expr, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await ev(expr)) return;
  throw new Error('timed out waiting for ' + what);
}
/** origin 'document' = the whole page; 'viewport' = one screen (for very long pages). */
async function shot(name, origin = 'document') {
  await sleep(300);
  const { data } = await send('browsingContext.captureScreenshot', { context, origin });
  writeFileSync(join(out, name + '.png'), Buffer.from(data, 'base64'));
  console.log('saved', name + '.png');
}
const click = (text) =>
  ev(`(() => {
    const el = [...document.querySelectorAll('button, a')].find((e) => e.textContent.trim() === ${JSON.stringify(text)});
    if (!el) throw new Error('nothing to click: ' + ${JSON.stringify(text)});
    el.click();
    return true;
  })()`);
const fill = (label, value) =>
  ev(`(() => {
    const f = [...document.querySelectorAll('.field')].find((x) => x.querySelector('.label')?.textContent === ${JSON.stringify(label)});
    const el = f?.querySelector('input, textarea');
    if (!el) throw new Error('no field: ' + ${JSON.stringify(label)});
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
/** The options of a field's drop-down, and picking one by its text. */
const select = (label) => `[...document.querySelectorAll('.field')].find((x) => x.querySelector('.label')?.textContent === ${JSON.stringify(label)})?.querySelector('select')`;
const options = async (label) => JSON.parse(await ev(`JSON.stringify([...${select(label)}.options].map((o) => o.textContent))`));
const chosen = (label) => ev(`${select(label)}?.selectedOptions[0]?.textContent ?? ''`);
const choose = (label, option) =>
  ev(`(() => {
    const el = ${select(label)};
    const o = [...el.options].find((x) => x.textContent === ${JSON.stringify(option)});
    if (!o) throw new Error('no option: ' + ${JSON.stringify(option)});
    el.value = o.value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
const value = (label) => ev(`[...document.querySelectorAll('.field')].find((x) => x.querySelector('.label')?.textContent === ${JSON.stringify(label)})?.querySelector('input')?.value ?? ''`);
const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ''`);
const route = async (hash) => {
  await ev(`(location.hash = ${JSON.stringify(hash)}, true)`);
  await sleep(250);
};
const pad = (n) => String(n).padStart(2, '0');
/** A time as a datetime-local field takes it. */
const inputTime = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const minutesAgo = (n) => inputTime(new Date(Date.now() - n * 60_000));
function check(cond, msg) {
  if (!cond) problems.push('check failed: ' + msg);
}

/** Nothing wider than the screen, and no table wider than the inside of its card. */
const fits = () =>
  ev(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.card')].every((c) => c.scrollWidth <= c.clientWidth)`);

async function setFile(path) {
  const node = await send('script.evaluate', {
    expression: `document.querySelector('.file-input')`, target: { context }, awaitPromise: false, resultOwnership: 'root',
  });
  await send('input.setFiles', { context, element: { sharedId: node.result.sharedId }, files: [resolve(path)] });
}

async function realData() {
  await send('browsingContext.navigate', { context, url: base + '#/import', wait: 'complete' });
  await waitFor(`!!document.querySelector('.file-input')`, 'import page');
  await setFile(backupFile);
  await waitFor(`[...document.querySelectorAll('h2')].some((h) => h.textContent === 'Backup file')`, 'backup file card');
  await click('Merge into this phone');
  await waitFor(`!!document.querySelector('.good-card')`, 'merge done', 20_000);
  console.log((await text('.good-card')).trim());
  await route('#/');
  await waitFor(`document.querySelectorAll('.list .row').length > 10`, 'session list');
  console.log('session rows listed:', await ev(`document.querySelectorAll('.list .row').length`));
  // Needs the internet. The first open (above) fetched 3 months of exchange rates, the second fetches the days back to
  // the oldest imported session, and the third must use what is cached.
  const card = () => ev(`[...document.querySelectorAll('.trend-total, .trend > .row-sub, .trend .tile, .trend .hint')].map((e) => e.textContent).join(' | ')`);
  const rateRequests = () => ev(`performance.getEntriesByType('resource').filter((e) => e.name.includes('frankfurter')).map((e) => e.name).join(' ')`);
  await sleep(1500);
  if (await ev(`!!document.querySelector('.trend .hint.warn')`)) {
    console.log('  first request failed:', await text('.trend .hint.warn'), '-> Fetch now');
    problems.length = 0; // the browser logs the failed request as an error
    await click('Fetch now');
  }
  await waitFor(`!!document.querySelector('.trend .hint') && !document.querySelector('.trend .hint.warn')`, 'exchange rates');
  const first = await card();
  console.log('last 3 months:', first, '\n  requests:', await rateRequests());
  for (let i = 0; i < 2; i++) {
    await send('browsingContext.reload', { context, wait: 'complete' });
    await waitFor(`!!document.querySelector('.trend-total')`, 'the card after a reload');
    await sleep(3000);
  }
  check((await card()) === first, 'the same totals after a reload');
  const again = await rateRequests();
  console.log('  requests after a reload:', again || 'none');
  const today = new Date().toLocaleDateString('sv');
  check(!again || again.split(' ').every((u) => u.includes(`from=${today}&`)), 'after a reload, at most today is asked for');
  await shot('real-01-sessions', 'viewport');
  await route('#/stats');
  await waitFor(`!!document.querySelector('.tiles')`, 'stats');
  const tiles = async (name) => {
    await sleep(300);
    const all = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('.tile')].map((t) => t.querySelector('.tile-label').textContent + ' ' + t.querySelector('.tile-value').textContent))`));
    console.log(name + ':', all.join(' | '), '|', await ev(`[...document.querySelectorAll('.stack > .hint')].map((e) => e.textContent).join(' ')`));
    await ev(`(document.querySelectorAll('details.card').forEach((d) => (d.open = true)), true)`);
    check(await fits(), `${name} stats fit the screen width`);
    await shot(`real-02-stats-${name}`);
  };
  await tiles('all');
  for (const cur of JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('.chip.currency')].map((b) => b.textContent))`))) {
    await click(cur);
    await tiles(cur);
    await click(cur);
  }
  await click('Graph');
  await waitFor(`!!document.querySelector('.graph path')`, 'graph');
  for (const a of ['By hours', 'By sessions', 'By date']) {
    await click(a);
    await sleep(200);
    check(await fits(), `graph ${a} fits the screen width`);
    if (a !== 'By sessions') await shot(`real-04-graph-${a.slice(3)}`);
  }
  await click('By stakes');
  await waitFor(`!!document.querySelector('.table.stakes')`, 'stakes table');
  check(await fits(), 'stakes fit the screen width');
  console.log(await ev(`[...document.querySelectorAll('.table.stakes tr')].map((r) => '  ' + [...r.children].map((c) => c.textContent).join(' | ')).join('\\n')`));
  await shot('real-03-stakes');

  // Filters reach the list and all of Stats, never the last 3 months. Two taps: the first stake listed, and Won.
  await route('#/');
  await waitFor(`!!document.querySelector('.filter-toggle')`, 'filter bar');
  await ev(`(document.querySelector('.filter-toggle').click(), true)`);
  await waitFor(`!!document.querySelector('.filter-panel')`, 'filter panel');
  await ev(`(() => { const b = [...document.querySelectorAll('.filter-panel .chip')]; b[0].click(); b.find((e) => e.textContent.startsWith('Won')).click(); return true; })()`);
  await sleep(300);
  check(await fits(), 'filter panel fits the screen width');
  await ev(`(document.querySelector('.filters').scrollIntoView(), true)`);
  await shot('real-05-filter', 'viewport');
  check((await ev(`document.querySelectorAll('.active-filters .chip').length`)) === 2, 'both quick taps count');
  console.log('filtered:', await text('.filter-count'), '| rows', await ev(`document.querySelectorAll('.list .row').length`));
  check((await card()) === first, 'the filter does not change the last 3 months');
  await route('#/stats');
  await tiles('filtered');
  await click('Clear');
  await sleep(200);
  check(!(await ev(`!!document.querySelector('.filter-count')`)), 'Clear removes the filter');
}

try {
  if (backupFile) {
    await realData();
    throw 'done'; // skip the demo flow
  }
  await send('browsingContext.navigate', { context, url: base + '?demo#/', wait: 'complete' });
  await waitFor(`document.querySelectorAll('.list .row').length > 10`, 'demo sessions');
  check((await ev(`document.querySelectorAll('.trend-months .tile').length`)) === 2, 'last 3 months card shows two calendar months');
  check((await text('.trend-hourly')).includes('/hr'), 'last 3 months card shows the hourly');
  await shot('01-sessions');

  await route('#/live');
  await waitFor(`!!document.querySelector('.clock')`, 'live timer');
  check((await text('.live-in')).includes('600'), 'live session is in for 600');
  await shot('02-live');
  await click('Rebuy');
  check((await value('Rebuy amount')) === '100', 'a rebuy starts at 100: ' + (await value('Rebuy amount')));
  await shot('03-rebuy');
  await fill('Rebuy amount', '300');
  await click('Add rebuy');
  await waitFor(`document.querySelector('.live-in')?.textContent.includes('900')`, 'rebuy added (in for 900)');
  await click('Rebuy');
  await sleep(100);
  check((await value('Rebuy amount')) === '100', 'the next rebuy starts at 100 again');
  await click('Cancel');

  // The start of a running session can be moved: the clock follows, and the session goes on.
  const editLive = async () => {
    await click('Edit details');
    await waitFor(`location.hash.startsWith('#/session/') && !!document.querySelector('form')`, 'the live session in the form');
  };
  const backLive = () => waitFor(`location.hash === '#/live' && !!document.querySelector('.clock')`, 'back on the live session');
  await editLive();
  await fill('Start', minutesAgo(200));
  check((await ev(`document.querySelectorAll('.buyin-label small').length`)) === 2, 'both rebuys show their time in the form');
  await shot('03b-edit-live');
  await click('Save');
  await backLive();
  check(/^3:2[01]:/.test(await text('.clock')), 'the clock follows the moved start');
  check((await text('.live-in')).includes('900'), 'the buy-ins are kept when the start moves');
  check((await ev(`document.querySelectorAll('.buyins .row').length`)) === 3, 'buy-in and two rebuys listed');
  // Not to a time still to come, and no end time without a cash-out.
  await editLive();
  await fill('Start', minutesAgo(-120));
  await click('Save');
  await waitFor(`document.querySelector('.error')?.textContent.includes('in the future')`, 'a start in the future is refused');
  await fill('Start', minutesAgo(200));
  await fill('End', minutesAgo(5));
  await click('Save');
  await waitFor(`document.querySelector('.error')?.textContent.includes('cash-out')`, 'an end time without a cash-out is refused');
  await fill('End', '');
  await click('Save');
  await backLive();

  await click('End session');
  await fill('Cash-out', '1250');
  await shot('04-end');
  check((await text('.result')).includes('350'), 'result shows 350');
  await click('Save session');
  await waitFor(`location.hash === '#/'`, 'back on the session list');
  check((await text('.list .row .amount')).includes('350'), 'newest session shows 350');
  check((await text('.list .row .row-sub')).includes('3h 2'), 'its length counts from the moved start');

  // A cash-out entered in the form of a running session ends it now, with its length.
  await route('#/live');
  await waitFor(`!!document.querySelector('form')`, 'start form');
  // Filled in from the session just played.
  check((await chosen('Location')) === 'Casino Barrière', 'the start form has the last location');
  check((await chosen('Stakes')) === '€1/3 NLHE', 'the start form has the last stake: ' + (await chosen('Stakes')));
  check((await value('Buy-in')) === '300', 'the start form has the last buy-in');
  const places = await options('Location');
  check(places.length === 4 && places.at(-1) === '+ New location…', 'every location, then the new one: ' + places.join(', '));
  const stakes = await options('Stakes');
  check(stakes.includes('£1/3 NLHE') && stakes.at(-1) === '+ New stake…', 'stakes per currency and game: ' + stakes.join(', '));
  check(await fits(), 'start form fits the screen width');
  await shot('05-start');
  await choose('Stakes', '€2/5 NLHE');
  await waitFor(`${select('Stakes')}.selectedOptions[0].textContent === '€2/5 NLHE'`, 'the other stake');
  await sleep(100);
  check((await value('Buy-in')) === '500', 'another stake brings its own last buy-in: ' + (await value('Buy-in')));
  await choose('Stakes', '+ New stake…');
  await choose('Location', '+ New location…');
  await waitFor(`!!document.querySelector('.new-stake') && !!document.querySelector('[aria-label="New location"]')`, 'the fields for a new stake and location');
  check((await value('Buy-in')) === '', 'a new stake starts without a buy-in');
  check(await fits(), 'new stake and location fit the screen width');
  await shot('05b-start-new');
  await click('Cancel');
  await click('Cancel new stake');
  await sleep(100);
  check((await chosen('Stakes')) === '€2/5 NLHE' && (await value('Buy-in')) === '500', 'Cancel brings the stake and its buy-in back');
  check((await chosen('Location')) === 'Casino Barrière', 'Cancel brings the location back');
  // A location that exists under other capitals is not added twice; a new stake is on offer the next time.
  await choose('Location', '+ New location…');
  await waitFor(`!!document.querySelector('[aria-label="New location"]')`, 'new location field');
  await fill('Location', 'club 52');
  await choose('Stakes', '+ New stake…');
  await waitFor(`!!document.querySelector('.new-stake')`, 'new stake fields');
  await fill('Buy-in', '1000');
  for (const [i, v] of [[0, '5'], [1, '10']])
    await ev(`(() => { const el = document.querySelectorAll('.new-stake .blinds input')[${i}]; el.value = '${v}'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(100);
  check((await value('Buy-in')) === '1000', 'typing the blinds keeps the buy-in');
  await click('Started earlier?');
  await waitFor(`!!document.querySelector('input[type="datetime-local"]')`, 'the start time field');
  await fill('Started at', minutesAgo(-60));
  await click('Start session');
  await waitFor(`document.querySelector('.error')?.textContent.includes('in the future')`, 'starting in the future is refused');
  await fill('Started at', minutesAgo(75));
  await click('Start session');
  await waitFor(`document.querySelector('.clock')?.textContent.startsWith('1:1')`, 'a session started 75 minutes ago');
  check((await text('.live-where')).includes('Club 52 · 5/10 NLHE'), 'the new stake at the known location: ' + (await text('.live-where')));
  await editLive();
  check((await chosen('Stakes')) === '€5/10 NLHE' && (await chosen('Location')) === 'Club 52', 'the edit form has both in its drop-downs');
  await fill('Cash-out', '700');
  await click('Save');
  await waitFor(`location.hash === '#/'`, 'the session list after ending in the form');
  check((await text('.list .row .row-sub')).includes('1h 1'), 'a session ended in the form has its length');
  check(!(await ev(`!!document.querySelector('.tab-dot')`)), 'no session is running after that');

  await route('#/live');
  await waitFor(`!!document.querySelector('form')`, 'start form');
  check((await chosen('Stakes')) === '€5/10 NLHE' && (await value('Buy-in')) === '1000', 'the next session starts from the new stake');
  await route('#/stats');
  await waitFor(`!!document.querySelector('.tiles')`, 'stats tiles');
  await shot('06-stats');
  await click('Graph');
  await waitFor(`!!document.querySelector('.graph path')`, 'graph');
  const total = await text('.graph .trend-total');
  await ev(`(() => { const g = document.querySelector('.graph svg'), r = g.getBoundingClientRect(); g.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + 50 })); return true; })()`);
  await waitFor(`!!document.querySelector('.graph .cross')`, 'the line at the picked session');
  check((await text('.graph .trend-total')) !== total && /NLHE|PLO/.test(await text('.graph-readout')), 'graph reads off the picked session');
  check(await fits(), 'graph fits the screen width');
  await shot('06a-graph');
  await click('By stakes');
  await waitFor(`!!document.querySelector('.table.stakes')`, 'stakes table');
  const bb100 = () => ev(`document.querySelector('.table.stakes .total td:last-child').textContent`);
  const at25 = await bb100();
  await shot('06b-stakes');
  // A past session goes through the Live screen: a start and an end days ago.
  await route('#/live');
  await waitFor(`!!document.querySelector('form')`, 'start form');
  await click('Started earlier?');
  await waitFor(`!!document.querySelector('input[type="datetime-local"]')`, 'the start time field');
  await fill('Started at', minutesAgo(3 * 1440 + 300));
  await click('Start session');
  await waitFor(`!!document.querySelector('.clock')`, 'the past session, running');
  await click('End session');
  await fill('Cash-out', '1134');
  await fill('Ended at', minutesAgo(3 * 1440));
  await click('Save session');
  await waitFor(`location.hash === '#/'`, 'the session list');
  const past = `[...document.querySelectorAll('.list .row')].find((r) => r.textContent.includes('134') && r.textContent.includes('5h 00m'))`;
  check(await ev(`!!${past}`), 'the past session is listed with its 5 hours and its result');
  check(!(await ev(`document.body.textContent.includes('Add past session')`)), 'one button starts every session');
  await ev(`(${past}.click(), true)`);
  await waitFor(`location.hash.startsWith('#/session/') && !!document.querySelector('form')`, 'the past session in the form');
  await shot('07-past-session');
  await route('#/settings');
  await waitFor(`!!document.querySelector('.card')`, 'settings');
  await shot('08-settings');
  const hands = (v) => ev(`(() => { const i = document.querySelector('[aria-label="Hands per hour"]'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await hands('abc');
  await waitFor(`document.querySelector('.error')?.textContent.includes('Still using 25')`, 'hands per hour error');
  await hands('50');
  await route('#/stats/stakes');
  await waitFor(`document.querySelector('.table.stakes + .hint')?.textContent.includes('50 hands')`, 'the new hands per hour');
  console.log('bb/100 at 25 hands:', at25, '-> at 50:', await bb100());
  check(at25 !== (await bb100()), 'bb/100 follows the hands per hour setting');
  await route('#/settings');
  await waitFor(`!!document.querySelector('.locations')`, 'settings again');

  // Merge one location into another by renaming it.
  const locs = () => ev(`[...document.querySelectorAll('.locations .row-main')].map((x) => x.textContent).join(' | ')`);
  await ev(`(window.confirm = () => true, document.querySelector('.locations').open = true)`);
  const before = await locs();
  await ev(`(document.querySelector('[aria-label="Rename Club 52"]').click(), true)`);
  await waitFor(`!!document.querySelector('.locations form input')`, 'location rename field');
  await ev(`(() => { const i = document.querySelector('.locations form input'); i.value = 'card room nord'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await waitFor(`document.querySelector('.locations form .btn.primary')?.textContent === 'Merge'`, 'merge button');
  await shot('08b-locations');
  await click('Merge');
  await waitFor(`!document.querySelector('.locations form')`, 'merge finished');
  const after = await locs();
  console.log('locations:', before, '->', after);
  check(before.includes('Club 52') && !after.includes('Club 52') && after.includes('Card Room Nord'), 'locations merged');

  // Import a small CSV in this app's own export format through the real file input.
  const csv = join(out, 'import-sample.csv');
  writeFileSync(csv, [
    'id,start,end,minutes,break_minutes,location,game,stakes,sb,bb,third_blind,currency,buy_ins,total_buy_in,cash_out,profit,expenses,notes',
    'x1,2025-03-01T20:00:00+01:00,2025-03-02T01:00:00+01:00,300,,Old Club,NLHE,1/2,1,2,,EUR,200+200,400,650,250,,',
    'x2,2025-03-08T20:00:00+01:00,2025-03-08T23:00:00+01:00,180,,Old Club,PLO,1/2/5,1,2,5,EUR,500,500,320,-180,,',
  ].join('\n'));
  await route('#/import');
  const node = await send('script.evaluate', {
    expression: `document.querySelector('.file-input')`, target: { context }, awaitPromise: false, resultOwnership: 'root',
  });
  await send('input.setFiles', { context, element: { sharedId: node.result.sharedId }, files: [csv] });
  await waitFor(`!!document.querySelector('.tiles')`, 'import preview');
  check((await text('.tiles .tile-value')) === '2', 'preview shows 2 sessions to import');
  await shot('09-import-preview');
  await click('Import 2 sessions');
  await waitFor(`!!document.querySelector('.good-card')`, 'import done');
  check((await text('.good-card')).includes('Imported 2 sessions'), 'import confirmation');

  // A format the app does not know: the user matches columns (here the guesses are right) and imports.
  const foreign = join(out, 'bankroll-export.csv');
  writeFileSync(foreign, [
    'Date;Start Time;End Time;Location;Game;Stakes;Buy In (€);Cash Out (€);Notes',
    "13/02/2025;20:00;01:30;Casino A;No Limit Hold'em;1/3/6;300;1.250,50;good game",
    '14/02/2025;19:00;23:00;Casino A;Pot Limit Omaha;2/5;1000;0;',
  ].join('\n'));
  const node2 = await send('script.evaluate', {
    expression: `document.querySelector('.file-input')`, target: { context }, awaitPromise: false, resultOwnership: 'root',
  });
  await send('input.setFiles', { context, element: { sharedId: node2.result.sharedId }, files: [foreign] });
  await waitFor(`[...document.querySelectorAll('h2')].some((h) => h.textContent === 'Match the columns')`, 'column matching');
  await waitFor(`!!document.querySelector('.tiles')`, 'preview after matching');
  check((await text('.tiles .tile-value')) === '2', 'matched preview shows 2 sessions');
  check(await ev(`[...document.querySelectorAll('.tile')].some((t) => t.textContent.includes('Profit EUR') && t.textContent.includes('49'))`),
    'matched preview profit is -€49.50 (950.50 - 1000)');
  await shot('10-match-columns');
  await click('Import 2 sessions');
  await waitFor(`!!document.querySelector('.good-card')`, 'matched import done');
} catch (e) {
  if (e !== 'done') {
    problems.push('flow stopped: ' + e.message);
    await shot('99-failure').catch(() => {});
  }
} finally {
  await send('session.end').catch(() => {});
  ws.close();
  browser.kill();
}
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'flow OK, no page errors');
process.exit(problems.length ? 1 : 0);
