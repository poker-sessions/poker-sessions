import { GithubError, type BackupRepo, type RepoFile } from '../src/sync/github';

/** In-memory stand-in for the data repo, with GitHub's sha rules (update needs the current sha). */
export class FakeRepo implements BackupRepo {
  files = new Map<string, RepoFile>();
  commits: { path: string; message: string }[] = [];
  failPuts: number[] = []; // statuses to throw on the next puts
  failGets: number[] = [];
  beforePut?: () => void;
  private = true; // set to false: the repo was made public
  private n = 0;

  async isPrivate(): Promise<boolean> {
    return this.private;
  }

  async getFile(path: string): Promise<RepoFile | null> {
    const fail = this.failGets.shift();
    if (fail !== undefined) throw new GithubError(fail, `fake ${fail}`);
    const f = this.files.get(path);
    return f ? { ...f } : null;
  }

  async putFile(path: string, content: string | Uint8Array, message: string, sha?: string): Promise<string> {
    const hook = this.beforePut;
    this.beforePut = undefined;
    hook?.();
    const fail = this.failPuts.shift();
    if (fail !== undefined) throw new GithubError(fail, `fake ${fail}`);
    const cur = this.files.get(path);
    if (cur && cur.sha !== sha) throw new GithubError(cur && sha ? 409 : 422, 'sha mismatch');
    if (!cur && sha) throw new GithubError(404, 'no such file');
    return this.write(path, typeof content === 'string' ? content : new TextDecoder().decode(content), message);
  }

  /** A write from "another device". */
  write(path: string, text: string, message = 'other device'): string {
    const sha = `sha${++this.n}`;
    this.files.set(path, { sha, text });
    this.commits.push({ path, message });
    return sha;
  }
}
