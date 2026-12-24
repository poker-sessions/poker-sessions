// Thin client for the GitHub REST API (contents endpoints). The API allows CORS, so the app calls it directly.

export class GithubError extends Error {
  /** HTTP status, or 0 for a network error (offline). */
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** The data repo turned out to be public: backups stop until it is private again. */
export class PublicRepoError extends Error {
  constructor() {
    super('The data repo is public: anyone can read your sessions. Backups are stopped. Make it private on GitHub, then sync again.');
  }
}

export type SyncErrorKind = 'offline' | 'auth' | 'notfound' | 'public' | 'other';

export function errorKind(e: unknown): SyncErrorKind {
  if (e instanceof PublicRepoError) return 'public';
  if (e instanceof GithubError) {
    if (e.status === 0) return 'offline';
    if (e.status === 401 || e.status === 403) return 'auth';
    if (e.status === 404) return 'notfound';
  }
  return 'other';
}

export function describeError(e: unknown): string {
  switch (errorKind(e)) {
    case 'offline': return 'No connection. The backup will run when you are back online.';
    case 'auth': return 'GitHub refused the token (expired, or missing Contents read & write on the data repo).';
    case 'notfound': return 'Repo not found. Check the owner and repo name, and that the token can access it.';
    default: return e instanceof Error ? e.message : String(e);
  }
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64.replace(/\s/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const utf8ToBase64 = (text: string) => toBase64(new TextEncoder().encode(text));
export const base64ToUtf8 = (b64: string) => new TextDecoder().decode(fromBase64(b64));

/**
 * Only fine-grained tokens can be limited to one repo. A classic token ("ghp_...") reaches every repo of the account,
 * so a token taken from this device would open all of them: those are refused. Returns what is wrong, or null.
 */
export function tokenProblem(token: string): string | null {
  if (/^github_pat_\w+$/.test(token)) return null;
  return 'Use a fine-grained token (it starts with "github_pat_") that can reach only the data repo. Other kinds, like classic "ghp_" tokens, give access to every repo you own.';
}

export interface RepoConfig {
  owner: string;
  repo: string;
  token: string;
}

export interface RepoFile {
  sha: string;
  text: string;
}

/** The parts of a repo the backup needs (an interface, so tests can use an in-memory fake). */
export interface BackupRepo {
  /** Asked before every backup, not only when connecting: a repo made public later must not keep receiving sessions. */
  isPrivate(): Promise<boolean>;
  getFile(path: string): Promise<RepoFile | null>;
  putFile(path: string, content: string | Uint8Array, message: string, sha?: string): Promise<string>;
}

const encPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export class GithubRepo implements BackupRepo {
  constructor(private cfg: RepoConfig, private fetchFn: typeof fetch = (...a) => fetch(...a)) {}

  private async req(path: string, init: { method?: string; body?: string; accept?: string } = {}): Promise<Response> {
    const url = `https://api.github.com/repos/${encodeURIComponent(this.cfg.owner)}/${encodeURIComponent(this.cfg.repo)}${path}`;
    try {
      return await this.fetchFn(url, {
        method: init.method ?? 'GET',
        body: init.body,
        cache: 'no-store', // GitHub sends max-age=60: a cached sha would make every save conflict
        headers: {
          Accept: init.accept ?? 'application/vnd.github+json',
          Authorization: `Bearer ${this.cfg.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch (e) {
      throw new GithubError(0, 'Network error: ' + (e as Error).message);
    }
  }

  /** Checks the repo is reachable with this token. */
  async repoInfo(): Promise<{ fullName: string; private: boolean; canPush?: boolean }> {
    const res = await this.req('');
    if (!res.ok) throw await errorFrom(res);
    const j = await res.json();
    return { fullName: j.full_name, private: !!j.private, canPush: j.permissions?.push };
  }

  async isPrivate(): Promise<boolean> {
    return (await this.repoInfo()).private;
  }

  async getFile(path: string): Promise<RepoFile | null> {
    const res = await this.req(`/contents/${encPath(path)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw await errorFrom(res);
    const j = await res.json();
    if (j.encoding === 'base64' && j.content) return { sha: j.sha, text: base64ToUtf8(j.content) };
    // Files over 1 MB come without content: read them with the raw media type.
    const raw = await this.req(`/contents/${encPath(path)}`, { accept: 'application/vnd.github.raw+json' });
    if (!raw.ok) throw await errorFrom(raw);
    return { sha: j.sha, text: await raw.text() };
  }

  /** Creates or updates a file in one commit; returns the new blob sha. `sha` is required to update. */
  async putFile(path: string, content: string | Uint8Array, message: string, sha?: string): Promise<string> {
    const body = {
      message,
      content: typeof content === 'string' ? utf8ToBase64(content) : toBase64(content),
      ...(sha ? { sha } : {}),
    };
    const res = await this.req(`/contents/${encPath(path)}`, { method: 'PUT', body: JSON.stringify(body) });
    if (!res.ok) throw await errorFrom(res);
    return (await res.json()).content.sha;
  }
}

async function errorFrom(res: Response): Promise<GithubError> {
  let msg = '';
  try {
    msg = (await res.json()).message;
  } catch {
    /* not JSON */
  }
  return new GithubError(res.status, `GitHub ${res.status}: ${msg || res.statusText}`);
}
