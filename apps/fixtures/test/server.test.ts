import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PAGES_DIR, startFixtureServer, type FixtureServer } from '../src/index.ts';
import { resolveSafePath } from '../src/server.ts';

describe('resolveSafePath', () => {
  it('keeps paths inside the root', () => {
    expect(resolveSafePath('/site', '/flows/a.html')).toBe('/site/flows/a.html');
    expect(resolveSafePath('/site', '/')).toBe('/site');
  });

  it('never leaves the root', () => {
    expect(resolveSafePath('/site', '/../etc/passwd')).toBe('/site/etc/passwd');
    expect(resolveSafePath('/site', '/%2e%2e/%2e%2e/etc/passwd')).toBe('/site/etc/passwd');
    expect(resolveSafePath('/site', '/a%00b')).toBeUndefined();
    expect(resolveSafePath('/site', '/%E0%A4%A')).toBeUndefined();
  });
});

describe('fixture server', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer({ root: PAGES_DIR });
  });
  afterAll(async () => {
    await server.close();
  });

  it('serves the index for "/"', async () => {
    const res = await fetch(`${server.url}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('Fixture Shop: all flows');
  });

  it('serves a flow page and ignores the query string', async () => {
    const res = await fetch(`${server.url}/flows/signup.html?variant=unlabeled-input`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Create your account');
  });

  it('serves JavaScript with the right type', async () => {
    const res = await fetch(`${server.url}/assets/fixture.js`);
    expect(res.headers.get('content-type')).toContain('text/javascript');
  });

  it('answers 404 for a missing file and 405 for POST', async () => {
    expect((await fetch(`${server.url}/nope.html`)).status).toBe(404);
    expect((await fetch(`${server.url}/`, { method: 'POST' })).status).toBe(405);
  });
});
