import type { Session } from '../src/model/session';

let n = 0;
/** A finished 1/3 NLHE session: 4 hours, €300 in, €700 out (+€400). */
export function mk(over: Partial<Session> = {}): Session {
  n++;
  return {
    id: `s${n}`,
    start: '2026-12-01T20:00:00+01:00',
    end: '2026-12-02T00:00:00+01:00',
    location: 'Casino A',
    game: 'NLHE',
    blinds: { sb: 100, bb: 300 },
    buyIns: [{ amount: 30000, at: '2026-12-01T20:00:00+01:00' }],
    cashOut: 70000,
    currency: 'EUR',
    source: { app: 'manual' },
    createdAt: '2026-12-01T20:00:00+01:00',
    updatedAt: '2026-12-02T00:00:00+01:00',
    ...over,
  };
}
