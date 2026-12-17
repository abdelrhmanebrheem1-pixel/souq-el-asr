import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { createD1 } from './d1shim.ts';
import worker from '../src/worker.ts';

const root = path.resolve(import.meta.dirname, '..');
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

export function makeEnv(dbFile = ':memory:', extra: Record<string, unknown> = {}): { env: Env; raw: DatabaseSync } {
  const raw = new DatabaseSync(dbFile);
  const existing = raw.prepare("SELECT name FROM sqlite_master WHERE name='settings'").get();
  if (!existing) {
    for (const f of fs.readdirSync(path.join(root, 'migrations')).sort()) raw.exec(fs.readFileSync(path.join(root, 'migrations', f), 'utf8'));
  }
  const ASSETS = {
    async fetch(req: Request | string) {
      const u = new URL(typeof req === 'string' ? req : req.url);
      let p = u.pathname; if (p.endsWith('/')) p += 'index.html';
      const file = path.join(root, 'public', p);
      if (!file.startsWith(path.join(root, 'public')) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
      return new Response(fs.readFileSync(file), { headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' } });
    },
  };
  return { env: { DB: createD1(raw), ASSETS, SETUP_TOKEN: 'test-setup-token-123', ...extra } as Env, raw };
}

export interface Res { status: number; body: any; headers: Headers }
export function client(env: Env, origin = 'https://souq.test') {
  let cookie = '';
  async function call(method: string, p: string, body?: unknown, opt: { raw?: boolean; headers?: Record<string, string>; noCsrf?: boolean; ip?: string } = {}): Promise<Res> {
    const headers: Record<string, string> = { 'cf-connecting-ip': opt.ip || '1.1.1.1', ...(opt.headers || {}) };
    if (cookie) headers.cookie = cookie;
    if (method !== 'GET' && !opt.noCsrf) headers['x-requested-with'] = 'fetch';
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { payload = JSON.stringify(body); headers['content-type'] = 'application/json'; }
    const res = await worker.fetch(new Request(origin + p, { method, headers, body: payload }), env);
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.startsWith('sea_session=;') || /Max-Age=0/.test(sc) ? '' : sc.split(';')[0];
    const text = await res.text();
    let parsed: any = text; try { parsed = JSON.parse(text); } catch { /* html */ }
    return { status: res.status, body: parsed, headers: res.headers };
  }
  return { call, get cookie() { return cookie; }, clearCookie() { cookie = ''; } };
}
