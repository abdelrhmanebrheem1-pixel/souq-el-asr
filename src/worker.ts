import { HttpError, json } from './util.ts';
import { handlePublic } from './routes/public.ts';
import { handleAdmin } from './routes/admin.ts';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

function withSecurity(res: Response, url: URL): Response {
  const h = new Headers(res.headers);
  h.set('Content-Security-Policy', CSP);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (url.protocol === 'https:') h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (url.pathname.startsWith('/admin')) h.set('Cache-Control', 'no-store');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

async function route(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\\/+$/, '') || '/';
  if (path.startsWith('/api/')) {
    try {
      const res = (path.startsWith('/api/admin') ? await handleAdmin(req, env, url, path) : await handlePublic(req, env, url, path));
      return res ?? json({ error: 'غير موجود' }, 404);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, details: e.details }, e.status);
      console.error('Unhandled error', e);
      return json({ error: 'حدث خطأ غير متوقع. حاول مرة أخرى.' }, 500);
    }
  }
  const media = url.pathname.match(/^\\/media\\/([0-9a-f-]{36})$/i);
  if (media) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405 });
    const { value, metadata } = await env.IMAGE_STORE.getWithMetadata(media[1], 'arrayBuffer');
    if (!value) return new Response('Not Found', { status: 404 });
    return new Response(req.method === 'HEAD' ? null : value, {
      headers: {
        'Content-Type': metadata?.contentType || 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405 });
  if (url.pathname === '/admin') return Response.redirect(url.origin + '/admin/', 301);
  return env.ASSETS.fetch(req);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    return withSecurity(await route(req, env, url), url);
  },
};
