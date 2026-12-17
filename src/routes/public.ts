import { HttpError, json, likeEscape, normalizeArabic, normalizePhone, parseJsonSafe, readJson, str } from '../util.ts';
import { PRODUCT_SELECT, buildQuote, createOrder, getSettings, parseCart, shapeProduct, STATUS_AR } from '../catalog.ts';
import { UNITS } from '../units.ts';
import { rateLimit } from '../auth.ts';

type Row = Record<string, any>;
const clientIp = (req: Request): string => req.headers.get('cf-connecting-ip') || 'local';
const VISIBLE = `p.is_active = 1 AND (c.id IS NULL OR c.is_active = 1)`;

const SORTS: Record<string, string> = {
  newest: 'p.created_at DESC, p.id DESC',
  price_asc: 'eff_price ASC, p.id DESC',
  price_desc: 'eff_price DESC, p.id DESC',
  name: 'p.name_ar COLLATE NOCASE ASC, p.id ASC',
  bestseller: 'p.is_bestseller DESC, p.created_at DESC, p.id DESC',
};

/** Shared server-side product listing (used by both the storefront and the admin table). */
export async function listProducts(env: Env, q: URLSearchParams, opts: { admin: boolean }): Promise<Row> {
  const where: string[] = [];
  const args: unknown[] = [];
  if (!opts.admin) where.push(VISIBLE);
  else {
    const st = q.get('status');
    if (st === 'active') where.push('p.is_active = 1');
    else if (st === 'inactive') where.push('p.is_active = 0');
    else if (st === 'out') where.push('p.is_active = 1 AND (p.is_available = 0 OR (p.track_stock = 1 AND p.stock < p.min_qty))');
  }
  const cat = q.get('category');
  if (cat) {
    if (/^\d+$/.test(cat)) { where.push('p.category_id = ?'); args.push(Number(cat)); }
    else { where.push('c.slug = ?'); args.push(cat); }
  }
  const term = normalizeArabic(q.get('q') || '').slice(0, 80);
  if (term) {
    for (const w of term.split(' ').slice(0, 5)) { where.push(`p.search_text LIKE ? ESCAPE '\\'`); args.push(`%${likeEscape(w)}%`); }
  }
  if (q.get('featured') === '1') where.push('p.is_featured = 1');
  if (q.get('bestseller') === '1') where.push('p.is_bestseller = 1');
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  let order = SORTS[q.get('sort') || 'newest'] || SORTS.newest;
  const onSale = q.get('on_sale') === '1';
  const limit = Math.min(60, Math.max(1, Number(q.get('limit')) || 12));
  const page = Math.max(1, Math.trunc(Number(q.get('page')) || 1));
  const base = `${PRODUCT_SELECT} ${whereSql}`;
  const wrapped = `SELECT * FROM (${base}) p ${onSale ? 'WHERE eff_price < price' : ''}`;
  const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${wrapped})`).bind(...args).first<{ n: number }>())!.n;
  order = order.replace(/p\./g, '');
  const { results } = await env.DB.prepare(`${wrapped} ORDER BY ${order} LIMIT ? OFFSET ?`).bind(...args, limit, (page - 1) * limit).all<Row>();
  return { items: results.map((r) => shapeProduct(r, opts.admin)), total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

async function activeOffers(env: Env): Promise<Row[]> {
  const { results } = await env.DB.prepare(
    `SELECT * FROM offers o WHERE o.is_active = 1
       AND (o.starts_at IS NULL OR o.starts_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       AND (o.ends_at IS NULL OR o.ends_at > strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       AND EXISTS (SELECT 1 FROM offer_products op WHERE op.offer_id = o.id)
     ORDER BY o.id DESC LIMIT 12`,
  ).all<Row>();
  return results.map((o) => ({ id: o.id, title: o.title, description: o.description, image_url: o.image_url, ends_at: o.ends_at }));
}

async function categoriesPublic(env: Env): Promise<Row[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.name_ar, c.name_en, c.slug, c.description, c.image_url,
       (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS product_count
     FROM categories c WHERE c.is_active = 1 ORDER BY c.sort_order, c.id`,
  ).all<Row>();
  return results;
}

export async function handlePublic(req: Request, env: Env, url: URL, path: string): Promise<Response | null> {
  const m = req.method;

  if (m === 'GET' && path === '/api/public/home') {
    const settings = await getSettings(env);
    const cats = await categoriesPublic(env);
    const one = async (qs: string): Promise<Row[]> => (await listProducts(env, new URLSearchParams(qs), { admin: false })).items;
    const sections = [];
    for (const c of cats.slice(0, 4)) sections.push({ category: c, items: await one(`category=${c.id}&limit=8&sort=bestseller`) });
    const offerProducts = await one('on_sale=1&limit=8&sort=newest');
    return json({
      settings, categories: cats, units: UNITS, sections,
      featured: await one('featured=1&limit=8'), bestsellers: await one('bestseller=1&limit=8'),
      latest: await one('limit=8&sort=newest'), offerProducts, offers: await activeOffers(env),
    });
  }
  if (m === 'GET' && path === '/api/public/categories') return json({ items: await categoriesPublic(env) });
  if (m === 'GET' && path === '/api/public/offers') return json({ items: await activeOffers(env) });
  if (m === 'GET' && path === '/api/public/products') return json(await listProducts(env, url.searchParams, { admin: false }));

  const pm = path.match(/^\/api\/public\/products\/(\d+)$/);
  if (m === 'GET' && pm) {
    const r = await env.DB.prepare(`${PRODUCT_SELECT} WHERE p.id = ? AND ${VISIBLE}`).bind(Number(pm[1])).first<Row>();
    if (!r) throw new HttpError(404, 'المنتج غير موجود');
    const { results: imgs } = await env.DB.prepare('SELECT url FROM product_images WHERE product_id = ? ORDER BY sort_order, id').bind(r.id).all<Row>();
    const related = await listProducts(env, new URLSearchParams(`category=${r.category_id ?? ''}&limit=5`), { admin: false });
    return json({ product: { ...shapeProduct(r), images: imgs.map((i) => i.url) }, related: related.items.filter((x: Row) => x.id !== r.id).slice(0, 4) });
  }

  if (m === 'POST' && path === '/api/public/quote') {
    const b = await readJson(req);
    const q = await buildQuote(env, parseCart(b.items), str(b.area, 'area', { max: 100 }));
    return json(q);
  }

  if (m === 'POST' && path === '/api/public/orders') {
    await rateLimit(env, `order:${clientIp(req)}`, 10, 3600);
    const b = await readJson(req);
    const r = await createOrder(env, b);
    return json({ order_number: r.order_number, total: r.total, subtotal: r.quote.subtotal, delivery_fee: r.quote.delivery_fee }, 201);
  }

  const tm = path.match(/^\/api\/public\/orders\/([A-Za-z0-9-]+)$/);
  if (m === 'GET' && tm) {
    await rateLimit(env, `track:${clientIp(req)}`, 30, 600);
    const phone = normalizePhone(url.searchParams.get('phone') || '');
    const o = await env.DB.prepare('SELECT id, order_number, status, total, delivery_fee, subtotal, created_at, phone FROM orders WHERE order_number = ?').bind(tm[1].toUpperCase()).first<Row>();
    if (!o || !phone || o.phone !== phone) throw new HttpError(404, 'لم يتم العثور على الطلب. تأكد من رقم الطلب ورقم الهاتف.');
    const { results: items } = await env.DB.prepare('SELECT name_ar, unit_label, quantity, line_total FROM order_items WHERE order_id = ?').bind(o.id).all<Row>();
    const { results: hist } = await env.DB.prepare('SELECT status, created_at FROM order_status_history WHERE order_id = ? ORDER BY id').bind(o.id).all<Row>();
    return json({ order: { order_number: o.order_number, status: o.status, status_label: STATUS_AR[o.status], total: o.total, subtotal: o.subtotal, delivery_fee: o.delivery_fee, created_at: o.created_at }, items, history: hist.map((h) => ({ ...h, label: STATUS_AR[h.status] })) });
  }
  return null;
}
export { parseJsonSafe };
