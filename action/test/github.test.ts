import { describe, expect, it } from 'vitest';
import { createGitHubClient, pullRequestNumber } from '../src/github.ts';

interface Call {
  method: string;
  url: string;
  body?: unknown;
}

/** A fake fetch that serves pages of comments and records every call. */
function fakeFetch(pages: { id: number; body: string }[][]) {
  const calls: Call[] = [];
  const fn = (url: string, init?: RequestInit): Promise<Response> => {
    const u = url;
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    calls.push({ method, url: u, body });
    if (method === 'GET') {
      const page = Number(new URL(u).searchParams.get('page'));
      const list = (pages[page - 1] ?? []).map((c) => ({ ...c, html_url: `https://gh/c/${c.id}` }));
      return Promise.resolve(Response.json(list));
    }
    return Promise.resolve(Response.json({ id: 99, html_url: 'https://gh/c/99' }));
  };
  return { fn: fn as typeof fetch, calls };
}

const MARK = '<!-- earshot-sticky-comment:default -->';
const filler = (n: number, start = 0) =>
  Array.from({ length: n }, (_, i) => ({ id: start + i, body: 'hi' }));

describe('upsertStickyComment', () => {
  it('creates a comment when there is none', async () => {
    const { fn, calls } = fakeFetch([filler(3)]);
    const gh = createGitHubClient({ token: 't', repository: 'o/r', fetch: fn });
    const res = await gh.upsertStickyComment(7, MARK, `${MARK}\nhello`);
    expect(res).toEqual({ action: 'created', url: 'https://gh/c/99' });
    expect(calls.at(-1)).toMatchObject({
      method: 'POST',
      url: 'https://api.github.com/repos/o/r/issues/7/comments',
    });
  });

  it('updates our comment, even on page 2', async () => {
    const { fn, calls } = fakeFetch([filler(100), [{ id: 555, body: `${MARK}\nold` }]]);
    const gh = createGitHubClient({
      token: 't',
      repository: 'o/r',
      fetch: fn,
      apiUrl: 'https://ghe.test/api/v3/',
    });
    const res = await gh.upsertStickyComment(7, MARK, `${MARK}\nnew`);
    expect(res.action).toBe('updated');
    expect(calls.at(-1)).toEqual({
      method: 'PATCH',
      url: 'https://ghe.test/api/v3/repos/o/r/issues/comments/555',
      body: { body: `${MARK}\nnew` },
    });
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('refuses a body without the marker (it would never be found again)', async () => {
    const gh = createGitHubClient({ token: 't', repository: 'o/r', fetch: fakeFetch([]).fn });
    await expect(gh.upsertStickyComment(1, MARK, 'no marker')).rejects.toThrow('sticky marker');
  });

  it('gives a permissions hint on 403', async () => {
    const fn = (() => Promise.resolve(new Response('no', { status: 403 }))) as typeof fetch;
    const gh = createGitHubClient({ token: 't', repository: 'o/r', fetch: fn });
    await expect(gh.upsertStickyComment(1, MARK, MARK)).rejects.toThrow('pull-requests: write');
  });
});

describe('pullRequestNumber', () => {
  it('reads pull_request and issue_comment events', () => {
    expect(pullRequestNumber({ pull_request: { number: 12 } })).toBe(12);
    expect(pullRequestNumber({ issue: { number: 5, pull_request: {} } })).toBe(5);
    expect(pullRequestNumber({ issue: { number: 5 } })).toBeUndefined();
    expect(pullRequestNumber(undefined)).toBeUndefined();
  });
});
