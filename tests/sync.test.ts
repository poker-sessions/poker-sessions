import { describe, expect, test } from 'vitest';
import { parseBackup, serializeBackup } from '../src/model/backup';
import type { Session } from '../src/model/session';
import { DEFAULT_SETTINGS, withGame, withGameRenamed, type Settings } from '../src/model/settings';
import {
  base64ToUtf8, errorKind, GithubError, GithubRepo, PublicRepoError, tokenProblem, utf8ToBase64,
} from '../src/sync/github';
import { merge } from '../src/sync/merge';
import { BACKUP_PATH, syncOnce, type SyncDeps } from '../src/sync/sync';
import { FakeRepo } from './fake-repo';
import { mk } from './helpers';

/** A device: its sessions and settings, and the deps syncOnce needs. */
function device(sessions: Session[], settings: Settings = DEFAULT_SETTINGS) {
  const d = {
    sessions,
    settings,
    deps(repo: FakeRepo, message = 'Save: test'): SyncDeps {
      return {
        repo,
        message,
        local: () => ({ sessions: d.sessions, settings: d.settings }),
        applyRemote: async (changed, st) => {
          const ids = new Set(changed.map((s) => s.id));
          d.sessions = [...d.sessions.filter((s) => !ids.has(s.id)), ...changed];
          if (st) d.settings = st;
        },
      };
    },
  };
  return d;
}
const backup = (repo: FakeRepo) => parseBackup(repo.files.get(BACKUP_PATH)!.text);

describe('syncOnce', () => {
  test('first sync creates sessions.json with the commit message', async () => {
    const repo = new FakeRepo();
    const a = device([mk({ id: 'a1' })]);
    expect(await syncOnce(a.deps(repo, 'Save: first'))).toEqual({ pushed: true, pulled: 0 });
    expect(backup(repo).sessions.map((s) => s.id)).toEqual(['a1']);
    expect(repo.commits).toEqual([{ path: BACKUP_PATH, message: 'Save: first' }]);
  });

  test('two devices converge, and an unchanged sync makes no commit', async () => {
    const repo = new FakeRepo();
    const a = device([mk({ id: 'a1' })]);
    const b = device([mk({ id: 'b1' })], withGame(DEFAULT_SETTINGS, 'Stud'));
    await syncOnce(a.deps(repo));
    expect(await syncOnce(b.deps(repo))).toEqual({ pushed: true, pulled: 1 });
    expect(await syncOnce(a.deps(repo))).toEqual({ pushed: false, pulled: 1 });
    expect(a.sessions.map((s) => s.id).sort()).toEqual(['a1', 'b1']);
    expect(a.settings.games).toContain('Stud');
    expect(repo.commits).toHaveLength(2);
  });

  test('a game renamed on one device is renamed in the backup and on the other device, not listed twice', async () => {
    const repo = new FakeRepo();
    const before = { ...withGame(DEFAULT_SETTINGS, 'ShortDeck'), updatedAt: '2026-12-01T00:00:00Z' };
    const a = device([mk({ id: 'a1' })], before);
    const b = device([], before);
    await syncOnce(a.deps(repo));
    a.settings = { ...withGameRenamed(a.settings, 'ShortDeck', 'Short Deck')!, updatedAt: '2026-12-02T00:00:00Z' };
    await syncOnce(a.deps(repo));
    await syncOnce(b.deps(repo));
    for (const games of [a.settings.games, backup(repo).settings.games, b.settings.games]) expect(games).toEqual(['NLHE', 'PLO', 'Short Deck']);
  });

  test('the newer edit wins on both sides', async () => {
    const repo = new FakeRepo();
    const base = mk({ id: 's', cashOut: 70000, updatedAt: '2026-12-02T00:00:00Z' });
    const a = device([base]);
    await syncOnce(a.deps(repo));
    const b = device([{ ...base, cashOut: 90000, updatedAt: '2026-12-03T00:00:00Z' }]);
    await syncOnce(b.deps(repo));
    await syncOnce(a.deps(repo));
    expect(a.sessions[0].cashOut).toBe(90000);
    // An older edit does not overwrite the backup.
    const old = device([{ ...base, cashOut: 1, updatedAt: '2026-12-02T12:00:00Z' }]);
    await syncOnce(old.deps(repo));
    expect(backup(repo).sessions[0].cashOut).toBe(90000);
    expect(old.sessions[0].cashOut).toBe(90000);
  });

  test('a delete reaches the backup and the other device', async () => {
    const repo = new FakeRepo();
    const s = mk({ id: 's' });
    const a = device([s]);
    const b = device([s]);
    await syncOnce(a.deps(repo));
    a.sessions = [{ ...s, deleted: true, updatedAt: '2026-12-10T00:00:00Z' }];
    await syncOnce(a.deps(repo));
    expect(backup(repo).sessions[0].deleted).toBe(true);
    await syncOnce(b.deps(repo));
    expect(b.sessions[0].deleted).toBe(true);
  });

  test('retries when another device commits in between', async () => {
    const repo = new FakeRepo();
    const a = device([mk({ id: 'a1' })]);
    await syncOnce(a.deps(repo));
    a.sessions = [...a.sessions, mk({ id: 'a2' })];
    repo.beforePut = () => repo.write(BACKUP_PATH, serializeBackup(DEFAULT_SETTINGS, [mk({ id: 'a1' }), mk({ id: 'b9' })]));
    expect(await syncOnce(a.deps(repo))).toEqual({ pushed: true, pulled: 1 });
    expect(backup(repo).sessions.map((s) => s.id).sort()).toEqual(['a1', 'a2', 'b9']);
  });

  test('gives up after 3 conflicts', async () => {
    const repo = new FakeRepo();
    repo.failPuts = [409, 409, 409];
    await expect(syncOnce(device([mk()]).deps(repo))).rejects.toMatchObject({ status: 409 });
  });

  test('refuses to overwrite a file that is not a backup', async () => {
    const repo = new FakeRepo();
    repo.write(BACKUP_PATH, '{"hello": 1}');
    await expect(syncOnce(device([mk()]).deps(repo))).rejects.toThrow(/not a Poker Sessions backup/);
  });

  test('a damaged entry in the backup stops the sync: nothing is saved on the device or overwritten', async () => {
    const repo = new FakeRepo();
    const { buyIns: _b, ...broken } = mk({ id: 'broken' });
    const text = JSON.stringify({ app: 'poker-sessions', version: 1, settings: DEFAULT_SETTINGS, sessions: [mk({ id: 'fine' }), broken] });
    repo.write(BACKUP_PATH, text);
    const a = device([mk({ id: 'a1' })]);
    await expect(syncOnce(a.deps(repo))).rejects.toThrow(/session 2 \(id broken\): the buy-ins are missing.*Nothing was changed/);
    expect(a.sessions.map((s) => s.id)).toEqual(['a1']);
    expect(repo.files.get(BACKUP_PATH)!.text).toBe(text);
  });

  test('a time stamp from the future counts as now: it wins once, then the next edit wins again', async () => {
    const repo = new FakeRepo();
    const s = mk({ id: 's', cashOut: 70000 });
    const a = device([s]);
    await syncOnce(a.deps(repo));
    // The backup gets an entry dated centuries ahead (a wrong clock, or someone with access to the repo).
    repo.write(BACKUP_PATH, serializeBackup(DEFAULT_SETTINGS, [{ ...s, cashOut: 1, updatedAt: '2999-01-01T00:00:00Z' }]));
    await syncOnce(a.deps(repo));
    expect(a.sessions[0].cashOut).toBe(1); // taken, like any newer edit from another device
    expect(Date.parse(a.sessions[0].updatedAt)).toBeLessThanOrEqual(Date.now());
    expect(Date.parse(backup(repo).sessions[0].updatedAt)).toBeLessThanOrEqual(Date.now()); // the backup is corrected too
    // The amount is put right on the device. That edit must stick.
    a.sessions = [{ ...a.sessions[0], cashOut: 70000, updatedAt: new Date(Date.now() + 1000).toISOString() }];
    await syncOnce(a.deps(repo));
    expect(a.sessions[0].cashOut).toBe(70000);
    expect(backup(repo).sessions[0].cashOut).toBe(70000);
  });

  test('future stamps on the device and on the settings are corrected; a small clock difference is left alone', () => {
    const now = new Date('2026-12-24T12:00:00Z');
    const ahead = '2031-01-01T00:00:00Z';
    const m = merge({ sessions: [mk({ id: 'l', updatedAt: ahead })], settings: { ...DEFAULT_SETTINGS, updatedAt: ahead } }, null, now);
    expect(m.toLocal.map((x) => x.id)).toEqual(['l']);
    expect(Date.parse(m.toLocal[0].updatedAt)).toBe(now.getTime());
    expect(Date.parse(m.sessions[0].updatedAt)).toBe(now.getTime());
    expect(Date.parse(m.settingsToLocal!.updatedAt)).toBe(now.getTime());
    const near = mk({ id: 'n', updatedAt: '2026-12-25T06:00:00Z' }); // 18 hours ahead
    expect(merge({ sessions: [near], settings: DEFAULT_SETTINGS }, null, now)).toMatchObject({ toLocal: [], sessions: [near] });
  });
});

describe('GithubRepo (mocked fetch)', () => {
  type Call = { url: string; init: RequestInit };
  function mockFetch(responses: Response[]) {
    const calls: Call[] = [];
    const fn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return responses.shift()!;
    }) as unknown as typeof fetch;
    return { fn, calls };
  }
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const cfg = { owner: 'me', repo: 'poker-sessions-data', token: 'tok' };

  test('UTF-8 safe base64', () => {
    const text = 'Café €1/2 — ♠ notes';
    expect(base64ToUtf8(utf8ToBase64(text))).toBe(text);
  });

  test('getFile: missing → null; small file decoded; headers and no cache', async () => {
    const { fn, calls } = mockFetch([
      json(404, { message: 'Not Found' }),
      json(200, { sha: 'abc', encoding: 'base64', content: utf8ToBase64('{"x":"€"}').replace(/(.{20})/g, '$1\n') }),
    ]);
    const repo = new GithubRepo(cfg, fn);
    expect(await repo.getFile('sessions.json')).toBeNull();
    expect(await repo.getFile('sessions.json')).toEqual({ sha: 'abc', text: '{"x":"€"}' });
    expect(calls[0].url).toBe('https://api.github.com/repos/me/poker-sessions-data/contents/sessions.json');
    expect(calls[0].init.cache).toBe('no-store');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  test('getFile: files over 1 MB are read raw', async () => {
    const { fn, calls } = mockFetch([
      json(200, { sha: 'big', encoding: 'none', content: '' }),
      new Response('raw text', { status: 200 }),
    ]);
    expect(await new GithubRepo(cfg, fn).getFile('sessions.json')).toEqual({ sha: 'big', text: 'raw text' });
    expect((calls[1].init.headers as Record<string, string>).Accept).toBe('application/vnd.github.raw+json');
  });

  test('putFile sends message, base64 content and sha', async () => {
    const { fn, calls } = mockFetch([json(200, { content: { sha: 'new' } })]);
    expect(await new GithubRepo(cfg, fn).putFile('imports/a b.csv', 'x,y', 'Import', 'old')).toBe('new');
    expect(calls[0].url).toMatch(/contents\/imports\/a%20b\.csv$/);
    expect(calls[0].init.method).toBe('PUT');
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ message: 'Import', content: utf8ToBase64('x,y'), sha: 'old' });
  });

  test('errors: 401 → auth, network failure → offline', async () => {
    const { fn } = mockFetch([json(401, { message: 'Bad credentials' })]);
    const e1 = await new GithubRepo(cfg, fn).getFile('x').catch((e) => e);
    expect(e1).toBeInstanceOf(GithubError);
    expect(errorKind(e1)).toBe('auth');
    const failing = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    const e2 = await new GithubRepo(cfg, failing).getFile('x').catch((e) => e);
    expect(errorKind(e2)).toBe('offline');
    expect(errorKind(new PublicRepoError())).toBe('public');
  });

  test('isPrivate asks GitHub each time', async () => {
    const { fn, calls } = mockFetch([json(200, { full_name: 'me/poker-sessions-data', private: true }), json(200, { full_name: 'me/poker-sessions-data', private: false })]);
    const repo = new GithubRepo(cfg, fn);
    expect(await repo.isPrivate()).toBe(true);
    expect(await repo.isPrivate()).toBe(false);
    expect(calls.map((c) => c.url)).toEqual(Array(2).fill('https://api.github.com/repos/me/poker-sessions-data'));
  });

  test('only fine-grained tokens are accepted (a classic token reaches every repo of the account)', () => {
    expect(tokenProblem('github_pat_EXAMPLE_only')).toBeNull();
    for (const other of ['ghp_classicExample', 'gho_oauthExample', 'github_pat_', 'github_pat_two words', 'tok', '']) {
      expect(tokenProblem(other)).toMatch(/fine-grained/);
    }
  });
});
