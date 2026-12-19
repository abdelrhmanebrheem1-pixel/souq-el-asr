import { HttpError } from './util.ts';

/** Image storage backed by the ZIZO-ONLINE-IMAGES KV namespace. */
export const imagesConfigured = (env: Env): boolean => !!env.IMAGE_STORE;

const MAX_BYTES = 8 * 1024 * 1024;
function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  return null;
}

export async function uploadImage(env: Env, file: File, origin: string): Promise<{ url: string; ref: string }> {
  if (!imagesConfigured(env)) throw new HttpError(501, 'تخزين الصور غير مفعّل حالياً.');
  if (file.size === 0) throw new HttpError(400, 'الملف فارغ');
  if (file.size > MAX_BYTES) throw new HttpError(413, 'حجم الصورة يجب ألا يزيد عن 8 ميجابايت');
  const buf = new Uint8Array(await file.arrayBuffer());
  const type = sniff(buf);
  if (!type) throw new HttpError(415, 'صيغة الصورة غير مدعومة (JPG, PNG, WebP, GIF)');
  const ref = crypto.randomUUID();
  await env.IMAGE_STORE.put(ref, buf, { metadata: { contentType: type } });
  return { url: `${origin}/media/${ref}`, ref };
}

/** Best-effort removal of a replaced/deleted image. */
export async function deleteImage(env: Env, ref: string | null | undefined): Promise<void> {
  if (!ref || !imagesConfigured(env)) return;
  try { await env.IMAGE_STORE.delete(ref); } catch { /* ignore */ }
}
