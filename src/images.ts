import { HttpError } from './util.ts';

/**
 * Image storage adapter for Cloudflare Images.
 * Credentials come from Worker secrets (CF_ACCOUNT_ID, CF_IMAGES_TOKEN) and never reach the browser.
 * If they are not configured, the admin UI falls back to pasting external https:// image URLs.
 */
export const imagesConfigured = (env: Env): boolean => !!(env.CF_ACCOUNT_ID && env.CF_IMAGES_TOKEN);

const MAX_BYTES = 10 * 1024 * 1024; // Cloudflare Images limit
function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  return null;
}

export async function uploadImage(env: Env, file: File): Promise<{ url: string; ref: string }> {
  if (!imagesConfigured(env)) throw new HttpError(501, 'رفع الصور غير مفعّل. أضف CF_ACCOUNT_ID و CF_IMAGES_TOKEN أو استخدم رابط صورة خارجي.');
  if (file.size === 0) throw new HttpError(400, 'الملف فارغ');
  if (file.size > MAX_BYTES) throw new HttpError(413, 'حجم الصورة يجب ألا يزيد عن 10 ميجابايت');
  const buf = new Uint8Array(await file.arrayBuffer());
  const type = sniff(buf);
  if (!type) throw new HttpError(415, 'صيغة الصورة غير مدعومة (JPG, PNG, WebP, GIF)');
  const fd = new FormData();
  fd.append('file', new File([buf], file.name || 'image', { type }));
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/images/v1`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.CF_IMAGES_TOKEN}` },
    body: fd,
  });
  const data = (await res.json().catch(() => null)) as { success?: boolean; result?: { id: string; variants: string[] }; errors?: Array<{ code?: number; message?: string }> } | null;
  if (!res.ok || !data?.success || !data.result) {
    const reason = (data?.errors || []).map((e) => [e.code, e.message].filter(Boolean).join(': ')).filter(Boolean).join(' — ');
    const detail = reason || `HTTP ${res.status}`;
    throw new HttpError(502, `فشل رفع الصورة (${detail}). تأكد من صلاحية Cloudflare Images:Edit للمفتاح.`);
  }
  const variant = env.CF_IMAGES_VARIANT || 'public';
  const url = data.result.variants.find((v) => v.endsWith('/' + variant)) || data.result.variants[0];
  if (!url) throw new HttpError(502, 'لم يتم إرجاع رابط للصورة');
  return { url, ref: data.result.id };
}

/** Best-effort removal of a replaced/deleted image. Never throws. */
export async function deleteImage(env: Env, ref: string | null | undefined): Promise<void> {
  if (!ref || !imagesConfigured(env)) return;
  try {
    await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/images/v1/${encodeURIComponent(ref)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${env.CF_IMAGES_TOKEN}` },
    });
  } catch { /* ignore */ }
}
