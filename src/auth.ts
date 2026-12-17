import { HttpError, num } from './util.ts';

const enc = new TextEncoder();
const ITER = 100_000; // Cloudflare Workers caps PBKDF2 at 100,000 iterations
const toHex = (b: ArrayBuffer | Uint8Array): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h: string): Uint8Array<ArrayBuffer> => new Uint8Array((h.match(/.{2}/g) || []).map((x) => parseInt(x, 16)));

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
  return toHex(bits);
}
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${toHex(salt)}$${await pbkdf2(password, salt, ITER)}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, it, salt, hash] = stored.split('$');
  if (alg !== 'pbkdf2' || !salt || !hash) return false;
  const calc = await pbkdf2(password, fromHex(salt), Number(it));
  return timingSafeEqual(calc, hash);
}
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export async function sha256Hex(s: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}
export function validatePassword(p: string): void {
  if (p.length < 10) throw new HttpError(400, 'كلمة المرور يجب ألا تقل عن 10 أحرف');
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) throw new HttpError(400, 'كلمة المرور يجب أن تحتوي على أحرف وأرقام');
}

export const COOKIE = 'sea_session';
export function cookieHeader(token: string, maxAge: number, secure: boolean): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}
export function readCookie(req: Request, name: string): string | null {
  const m = (req.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(name + '='));
  return m ? m.slice(name.length + 1) : null;
}

export interface AdminUser { id: number; username: string; display_name: string | null }

export async function createSession(env: Env, userId: number): Promise<{ token: string; maxAge: number }> {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const days = num(env.SESSION_DAYS, 'SESSION_DAYS', { min: 1, max: 30, def: 7 });
  const maxAge = Math.round(days * 86400);
  const exp = new Date(Date.now() + maxAge * 1000).toISOString();
  await env.DB.prepare('INSERT INTO admin_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256Hex(token), userId, exp).run();
  await env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').bind(new Date().toISOString()).run();
  return { token, maxAge };
}

export async function getAdmin(env: Env, req: Request): Promise<AdminUser | null> {
  const token = readCookie(req, COOKIE);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  return env.DB.prepare(
    `SELECT u.id, u.username, u.display_name FROM admin_sessions s
     JOIN admin_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).bind(await sha256Hex(token), new Date().toISOString()).first<AdminUser>();
}

/** Fixed-window rate limiter stored in D1. Throws 429 when exceeded. */
export async function rateLimit(env: Env, key: string, max: number, windowSec: number): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?').bind(key).first<{ count: number; window_start: number }>();
  if (!row || now - row.window_start >= windowSec) {
    await env.DB.prepare('INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start')
      .bind(key, now).run();
    return;
  }
  if (row.count >= max) throw new HttpError(429, 'محاولات كثيرة. حاول مرة أخرى بعد قليل.');
  await env.DB.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
}
export async function clearRateLimit(env: Env, key: string): Promise<void> {
  await env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(key).run();
}
