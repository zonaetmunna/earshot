/** Minimal GitHub REST client for the sticky comment. Plain fetch, no SDK. */

export interface GitHubClientOptions {
  token: string;
  /** `owner/name`. */
  repository: string;
  apiUrl?: string;
  fetch?: typeof fetch;
}

interface IssueComment {
  id: number;
  body?: string;
  html_url: string;
}

export interface StickyResult {
  action: 'created' | 'updated';
  url: string;
}

export class GitHubError extends Error {
  override readonly name = 'GitHubError';
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function createGitHubClient(opts: GitHubClientOptions) {
  const api = (opts.apiUrl ?? 'https://api.github.com').replace(/\/$/, '');
  const doFetch = opts.fetch ?? fetch;
  if (!/^[\w.-]+\/[\w.-]+$/.test(opts.repository)) {
    throw new Error(`Bad repository name: "${opts.repository}". Expected owner/name.`);
  }

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const init: RequestInit = {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${opts.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'earshot-action',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
    };
    if (body !== undefined) init.body = JSON.stringify(body);
    const res = await doFetch(`${api}${path}`, init);
    if (!res.ok) {
      const hint =
        res.status === 403 || res.status === 404
          ? ' Check that the workflow has "permissions: pull-requests: write".'
          : '';
      throw new GitHubError(
        `GitHub API ${method} ${path} failed with ${res.status}.${hint}`,
        res.status,
      );
    }
    return (await res.json()) as T;
  }

  /** Find our comment (by marker) on the PR. Reads all pages. */
  async function findComment(
    issueNumber: number,
    marker: string,
  ): Promise<IssueComment | undefined> {
    for (let page = 1; page <= 50; page++) {
      const list = await call<IssueComment[]>(
        'GET',
        `/repos/${opts.repository}/issues/${issueNumber}/comments?per_page=100&page=${page}`,
      );
      const hit = list.find((c) => c.body?.includes(marker));
      if (hit) return hit;
      if (list.length < 100) return undefined;
    }
    return undefined;
  }

  /** Create the sticky comment, or update it if it is already there. */
  async function upsertStickyComment(
    issueNumber: number,
    marker: string,
    body: string,
  ): Promise<StickyResult> {
    if (!body.includes(marker)) throw new Error('The comment body must contain the sticky marker.');
    const existing = await findComment(issueNumber, marker);
    if (existing) {
      const c = await call<IssueComment>(
        'PATCH',
        `/repos/${opts.repository}/issues/comments/${existing.id}`,
        { body },
      );
      return { action: 'updated', url: c.html_url };
    }
    const c = await call<IssueComment>(
      'POST',
      `/repos/${opts.repository}/issues/${issueNumber}/comments`,
      { body },
    );
    return { action: 'created', url: c.html_url };
  }

  return { findComment, upsertStickyComment };
}

/** The PR number from the event payload, or undefined when this is not a PR event. */
export function pullRequestNumber(event: unknown): number | undefined {
  if (typeof event !== 'object' || event === null) return undefined;
  const e = event as {
    pull_request?: { number?: unknown };
    issue?: { number?: unknown; pull_request?: unknown };
  };
  if (typeof e.pull_request?.number === 'number') return e.pull_request.number;
  if (e.issue?.pull_request && typeof e.issue.number === 'number') return e.issue.number;
  return undefined;
}
