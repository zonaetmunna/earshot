/**
 * A tiny static file server for the fixture pages (node:http, no dependency).
 * It serves only files inside the site root and ignores the query string.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, resolve, sep } from 'node:path';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

export interface FixtureServerOptions {
  /** Folder to serve. */
  root: string;
  /** 0 picks a free port. */
  port?: number;
  host?: string;
}

export interface FixtureServer {
  /** Base URL without a trailing slash, for example `http://127.0.0.1:4173`. */
  url: string;
  port: number;
  close(): Promise<void>;
}

/** Map a URL path to a file inside `root`, or `undefined` if it escapes the root. */
export function resolveSafePath(root: string, urlPath: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return undefined;
  }
  if (decoded.includes('\0')) return undefined;
  const rootAbs = resolve(root);
  const full = resolve(rootAbs, '.' + normalize('/' + decoded));
  if (full !== rootAbs && !full.startsWith(rootAbs + sep)) return undefined;
  return full;
}

function send(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(body);
}

async function handle(root: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'Method not allowed');
    return;
  }
  const url = new URL(req.url ?? '/', 'http://fixtures.local');
  let file = resolveSafePath(root, url.pathname);
  if (file === undefined) {
    send(res, 403, 'Forbidden');
    return;
  }
  try {
    let info = await stat(file);
    if (info.isDirectory()) {
      file = join(file, 'index.html');
      info = await stat(file);
    }
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      'content-length': info.size,
      'cache-control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(file).pipe(res);
  } catch {
    send(res, 404, 'Not found');
  }
}

export function startFixtureServer(opts: FixtureServerOptions): Promise<FixtureServer> {
  const host = opts.host ?? '127.0.0.1';
  const server = createServer((req, res) => {
    handle(opts.root, req, res).catch(() => send(res, 500, 'Server error'));
  });
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 0, host, () => {
      const { port } = server.address() as AddressInfo;
      resolvePromise({
        url: `http://${host}:${port}`,
        port,
        close: () =>
          new Promise<void>((done, fail) => {
            server.close((err) => (err ? fail(err) : done()));
          }),
      });
    });
  });
}
