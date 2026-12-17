export class HttpError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export async function readJson(req: Request, maxBytes = 200_000): Promise<Record<string, unknown>> {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > maxBytes) throw new HttpError(413, 'حجم الطلب كبير جداً');
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, 'حجم الطلب كبير جداً');
  try {
    const v = JSON.parse(text || '{}');
    if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'بيانات غير صالحة');
  }
}

/* ---------- validation helpers ---------- */
export function str(v: unknown, field: string, o: { max?: number; required?: boolean } = {}): string {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (o.required && !s) throw new HttpError(400, `الحقل مطلوب: ${field}`);
  if (s.length > (o.max ?? 500)) throw new HttpError(400, `النص طويل جداً: ${field}`);
  return s;
}
export function num(v: unknown, field: string, o: { min?: number; max?: number; required?: boolean; def?: number } = {}): number {
  if (v === undefined || v === null || v === '') {
    if (o.required) throw new HttpError(400, `الحقل مطلوب: ${field}`);
    return o.def ?? 0;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new HttpError(400, `قيمة غير صالحة: ${field}`);
  if (o.min !== undefined && n < o.min) throw new HttpError(400, `القيمة أقل من المسموح: ${field}`);
  if (o.max !== undefined && n > o.max) throw new HttpError(400, `القيمة أكبر من المسموح: ${field}`);
  return n;
}
export const flag = (v: unknown, def = 0): number =>
  v === undefined || v === null ? def : v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
export const round3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

export function cleanUrl(v: unknown, field: string): string | null {
  const s = str(v, field, { max: 1000 });
  if (!s) return null;
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:') return u.toString();
  } catch { /* fallthrough */ }
  throw new HttpError(400, `رابط الصورة يجب أن يبدأ بـ https:// : ${field}`);
}

export function isoDate(v: unknown, field: string): string | null {
  const s = str(v, field, { max: 40 });
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `تاريخ غير صالح: ${field}`);
  return d.toISOString();
}

/* ---------- text / phone ---------- */
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export function latinDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d))).replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)));
}
export function normalizeArabic(s: string): string {
  return latinDigits(s)
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}
/** Returns local Egyptian format (01XXXXXXXXX or landline 0XXXXXXXXX) or null. */
export function normalizePhone(raw: string): string | null {
  let p = latinDigits(raw).replace(/[^\d+]/g, '');
  if (p.startsWith('+20')) p = '0' + p.slice(3);
  else if (p.startsWith('0020')) p = '0' + p.slice(4);
  else if (p.startsWith('20') && p.length === 12) p = '0' + p.slice(2);
  else if (/^1[0125]\d{8}$/.test(p)) p = '0' + p;
  if (/^01[0125]\d{8}$/.test(p)) return p;
  if (/^0\d{8,9}$/.test(p)) return p;
  return null;
}
export const waNumber = (local: string): string => (local.startsWith('0') ? '20' + local.slice(1) : local);

export const likeEscape = (s: string): string => s.replace(/[\\%_]/g, (c) => '\\' + c);

export function slugify(s: string): string {
  const base = latinDigits(s).toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return base || 'item';
}

/** Offset (hours) of Africa/Cairo from UTC right now (handles DST). */
export function cairoOffsetHours(date = new Date()): number {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', timeZoneName: 'shortOffset' })
      .formatToParts(date).find((p) => p.type === 'timeZoneName')?.value || 'GMT+2';
    const m = part.match(/GMT([+-]\d+)/);
    return m ? Number(m[1]) : 2;
  } catch { return 2; }
}
export function parseJsonSafe<T>(s: unknown, fallback: T): T {
  if (typeof s !== 'string' || !s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}
