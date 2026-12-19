// Dev server only (`npm run dev`, then open /poker-sessions/?demo): fills the app with made-up sessions
// for screenshots. Never included in the production build.
import { newSession, type Session } from '../model/session';
import { toLocalIso } from '../model/time';
import { getState, loadState, saveSessions } from '../state';

export async function seedDemo() {
  await loadState();
  if (getState().sessions.length) return;
  const places = ['Casino Barrière', 'Card Room Nord', 'Club 52'];
  const levels = [{ sb: 100, bb: 200 }, { sb: 100, bb: 300 }, { sb: 100, bb: 300, third: 600 }, { sb: 200, bb: 500 }];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const list: Session[] = [];
  for (let i = 0; i < 60; i++) {
    const start = new Date(Date.now() - (i * 5 + 1) * 86400_000);
    start.setHours(19 + Math.floor(rnd() * 3), 0, 0, 0);
    const hours = 2 + Math.floor(rnd() * 6);
    const blinds = levels[Math.floor(rnd() * levels.length)];
    const bi = blinds.bb * 100;
    const buyIns = [{ amount: bi, at: toLocalIso(start) }];
    if (rnd() < 0.3) buyIns.push({ amount: bi, at: toLocalIso(new Date(start.getTime() + 3600_000)) });
    const cashOut = Math.max(0, Math.round((bi * (0.2 + rnd() * 2.1)) / 500) * 500);
    list.push(newSession({
      start: toLocalIso(start),
      end: toLocalIso(new Date(start.getTime() + hours * 3600_000)),
      location: places[Math.floor(rnd() * places.length)],
      game: rnd() < 0.75 ? 'NLHE' : 'PLO',
      blinds,
      buyIns,
      cashOut,
      expenses: rnd() < 0.5 ? 1000 : undefined,
      currency: i % 9 === 0 ? 'GBP' : 'EUR',
    }));
  }
  const now = new Date();
  const liveStart = toLocalIso(new Date(now.getTime() - 2.5 * 3600_000));
  list.push(newSession({
    start: liveStart, location: 'Casino Barrière', game: 'NLHE', blinds: { sb: 100, bb: 300 }, currency: 'EUR',
    buyIns: [{ amount: 30000, at: liveStart }, { amount: 30000, at: toLocalIso(new Date(now.getTime() - 3600_000)) }],
  }));
  await saveSessions(list, 'Demo data');
}
