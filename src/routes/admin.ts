import { HttpError, json, readJson, str, num, flag, cleanUrl, isoDate, normalizeArabic, normalizePhone, parseJsonSafe, round2, round3, slugify, cairoOffsetHours, likeEscape } from '../util.ts';
import { COOKIE, clearRateLimit, cookieHeader, createSession, getAdmin, hashPassword, rateLimit, sha256Hex, timingSafeEqual, validatePassword, verifyPassword, readCookie } from '../auth.ts';
import type { AdminUser } from '../auth.ts';
import { PRODUCT_SELECT, STATUSES, STATUS_AR, shapeProduct } from '../catalog.ts';
import { UNITS } from '../units.ts';
import { deleteImage, imagesConfigured, uploadImage } from '../images.ts';
import { listProducts } from './public.ts';

type Row = Record<string, any>;
const ip = (req: Request): string => req.headers.get('cf-connecting-ip') || 'local';
const ID = (s: string): number => Math.trunc(Number(s));
const nowIso = (): string => new Date().toISOString();

export async function handleAdmin(req: Request, env: Env, url: URL, path: string): Promise<Response | null> {
  const m = req.method;
  const secure = url.protocol === 'https:';

  /* ----- unauthenticated: setup & login ----- */
  if (m === 'GET' && path === '/api/admin/status') {
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_users').first<{ n: number }>())!.n;
    return json({ needs_setup: n === 0, setup_enabled: !!env.SETUP_TOKEN });
  }
  if (m === 'POST' && path === '/api/admin/setup') {
    await rateLimit(env, `setup:${ip(req)}`, 5, 900);
    const b = await readJson(req);
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_users').first<{ n: number }>())!.n;
    if (n > 0) throw new HttpError(403, 'تم إنشاء حساب المدير مسبقاً');
    if (!env.SETUP_TOKEN || !timingSafeEqual(String(b.setup_token || ''), env.SETUP_TOKEN)) throw new HttpError(403, 'رمز الإعداد غير صحيح');
    const username = str(b.username, 'اسم المستخدم', { required: true, max: 40 }).toLowerCase();
    if (!/^[a-z0-9_.-]{3,40}$/.test(username)) throw new HttpError(400, 'اسم المستخدم: حروف إنجليزية وأرقام فقط (3-40)');
    const password = String(b.password || '');
    validatePassword(password);
    const hash = await hashPassword(password);
    // INSERT ... WHERE NOT EXISTS keeps setup single-use even under concurrent calls.
    const r = await env.DB.prepare('INSERT INTO admin_users (username, password_hash, display_name) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM admin_users)')
      .bind(username, hash, str(b.display_name, 'الاسم', { max: 60 }) || username).run();
    if (!r.meta.changes) throw new HttpError(403, 'تم إنشاء حساب المدير مسبقاً');
    return json({ ok: true }, 201);
  }
  if (m === 'POST' && path === '/api/admin/login') {
    const b = await readJson(req, 5000);
    const username = str(b.username, 'username', { max: 40 }).toLowerCase();
    const key = `login:${ip(req)}:${username}`;
    await rateLimit(env, key, 6, 600);
    const u = await env.DB.prepare('SELECT id, username, display_name, password_hash FROM admin_users WHERE username = ?').bind(username).first<Row>();
    // Always run a hash verification to keep timing similar for unknown users.
    const ok = await verifyPassword(String(b.password || ''), u?.password_hash || 'pbkdf2$100000$00$00');
    if (!u || !ok) throw new HttpError(401, 'اسم المستخدم أو كلمة المرور غير صحيحة');
    await clearRateLimit(env, key);
    const s = await createSession(env, u.id);
    await env.DB.prepare('UPDATE admin_users SET last_login_at = ? WHERE id = ?').bind(nowIso(), u.id).run();
    return json({ ok: true, user: { username: u.username, display_name: u.display_name } }, 200, { 'set-cookie': cookieHeader(s.token, s.maxAge, secure) });
  }

  /* ----- everything below requires a valid session ----- */
  const admin = await getAdmin(env, req);
  if (!admin) throw new HttpError(401, 'يجب تسجيل الدخول');
  if (m !== 'GET' && m !== 'HEAD') {
    // CSRF defence in depth: SameSite=Strict cookie + custom header + same-origin Origin check.
    if (req.headers.get('x-requested-with') !== 'fetch') throw new HttpError(403, 'طلب غير مسموح');
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) throw new HttpError(403, 'طلب غير مسموح');
  }

  if (m === 'GET' && path === '/api/admin/me') return json({ user: admin, units: UNITS, statuses: STATUS_AR, images_configured: imagesConfigured(env) });
  if (m === 'POST' && path === '/api/admin/logout') {
    const t = readCookie(req, COOKIE);
    if (t) await env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await sha256Hex(t)).run();
    return json({ ok: true }, 200, { 'set-cookie': cookieHeader('', 0, secure) });
  }
  if (m === 'POST' && path === '/api/admin/change-password') {
    const b = await readJson(req, 5000);
    const u = await env.DB.prepare('SELECT password_hash FROM admin_users WHERE id = ?').bind(admin.id).first<Row>();
    if (!u || !(await verifyPassword(String(b.current_password || ''), u.password_hash))) throw new HttpError(403, 'كلمة المرور الحالية غير صحيحة');
    const np = String(b.new_password || '');
    validatePassword(np);
    const cur = readCookie(req, COOKIE)!;
    await env.DB.batch([
      env.DB.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').bind(await hashPassword(np), admin.id),
      env.DB.prepare('DELETE FROM admin_sessions WHERE user_id = ? AND token_hash != ?').bind(admin.id, await sha256Hex(cur)),
    ]);
    return json({ ok: true });
  }

  if (path === '/api/admin/upload-status' && m === 'GET') return json({ configured: imagesConfigured(env) });
  if (path === '/api/admin/upload' && m === 'POST') {
    await rateLimit(env, `upload:${admin.id}`, 60, 600);
    const fd = await req.formData().catch(() => null);
    const f = fd?.get('file');
    if (!f || typeof f === 'string') throw new HttpError(400, 'لم يتم اختيار ملف');
    return json(await uploadImage(env, f as File, url.origin), 201);
  }

  if (path === '/api/admin/stats' && m === 'GET') return json(await stats(env));
  const r = await products(req, env, url, path, m) ?? await categories(req, env, path, m) ?? await offers(req, env, path, m)
    ?? await orders(req, env, url, path, m, admin) ?? await customers(env, url, path, m) ?? await settingsRoutes(req, env, path, m);
  return r;
}

/* ===================== statistics ===================== */
async function stats(env: Env): Promise<Row> {
  const off = cairoOffsetHours();
  const mod = `${off >= 0 ? '+' : ''}${off} hours`;
  const one = async (sql: string, ...a: unknown[]): Promise<Row> => (await env.DB.prepare(sql).bind(...a).first<Row>())!;
  const o = await one(`SELECT
      COUNT(*) AS total_orders,
      COALESCE(SUM(CASE WHEN date(created_at, ?1) = date('now', ?1) THEN 1 ELSE 0 END),0) AS today_orders,
      COALESCE(SUM(status = 'new'),0) AS new_orders,
      COALESCE(SUM(status = 'completed'),0) AS completed_orders,
      COALESCE(SUM(status = 'cancelled'),0) AS cancelled_orders,
      COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total END),0) AS total_sales,
      COALESCE(SUM(CASE WHEN status = 'completed' THEN total END),0) AS completed_sales
    FROM orders`, mod);
  const customers = (await one('SELECT COUNT(*) AS n FROM customers')).n;
  const pr = await one(`SELECT COUNT(*) AS total,
      COALESCE(SUM(is_active = 1 AND (is_available = 0 OR (track_stock = 1 AND stock < min_qty))),0) AS out_of_stock FROM products`);
  const { results: dayRows } = await env.DB.prepare(
    `SELECT date(created_at, ?1) AS d, COUNT(*) AS orders, COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total END),0) AS sales
     FROM orders WHERE date(created_at, ?1) >= date('now', ?1, '-29 days') GROUP BY d`).bind(mod).all<Row>();
  const map = new Map(dayRows.map((r) => [r.d, r]));
  const todayCairo = new Date(Date.now() + off * 3600_000);
  const daily = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(todayCairo.getTime() - i * 86400_000).toISOString().slice(0, 10);
    const r = map.get(d);
    daily.push({ date: d, orders: r?.orders ?? 0, sales: round2(r?.sales ?? 0) });
  }
  const { results: monthly } = await env.DB.prepare(
    `SELECT strftime('%Y-%m', created_at, ?1) AS month, COUNT(*) AS orders, COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total END),0) AS sales
     FROM orders GROUP BY month ORDER BY month DESC LIMIT 12`).bind(mod).all<Row>();
  const { results: topProducts } = await env.DB.prepare(
    `SELECT i.name_ar AS name, ROUND(SUM(i.quantity),3) AS qty, COUNT(DISTINCT i.order_id) AS orders, ROUND(SUM(i.line_total),2) AS sales
     FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.status != 'cancelled' GROUP BY i.product_id, i.name_ar ORDER BY orders DESC, qty DESC LIMIT 10`).all<Row>();
  const { results: topCats } = await env.DB.prepare(
    `SELECT COALESCE(c.name_ar, 'منتجات محذوفة') AS name, COUNT(DISTINCT i.order_id) AS orders, ROUND(SUM(i.line_total),2) AS sales
     FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id LEFT JOIN categories c ON c.id = p.category_id
     WHERE o.status != 'cancelled' GROUP BY c.id ORDER BY sales DESC LIMIT 8`).all<Row>();
  const { results: latest } = await env.DB.prepare('SELECT id, order_number, customer_name, total, status, created_at FROM orders ORDER BY id DESC LIMIT 8').all<Row>();
  return {
    totals: { ...o, total_sales: round2(o.total_sales), completed_sales: round2(o.completed_sales), customers, products: pr.total, out_of_stock: pr.out_of_stock },
    daily, monthly, top_products: topProducts, top_categories: topCats, latest_orders: latest,
  };
}

/* ===================== products ===================== */
function parseAlt(v: unknown, primary: string): string | null {
  if (v == null || v === '') return null;
  if (!Array.isArray(v)) throw new HttpError(400, 'وحدات البيع الإضافية غير صالحة');
  const seen = new Set<string>([primary]);
  const out = v.slice(0, 6).map((a: any) => {
    const unit = String(a?.unit || '');
    if (!UNITS[unit]) throw new HttpError(400, 'وحدة بيع إضافية غير معروفة');
    if (seen.has(unit)) throw new HttpError(400, 'وحدة البيع مكررة');
    seen.add(unit);
    const price = num(a.price, 'سعر الوحدة الإضافية', { min: 0, max: 1e6, required: true });
    const sp = a.sale_price === '' || a.sale_price == null ? null : num(a.sale_price, 'سعر الخصم', { min: 0, max: price });
    return { unit, price, sale_price: sp, factor: round3(num(a.factor, 'معامل المخزون', { min: 0.001, max: 1000, def: 1 })) };
  });
  return out.length ? JSON.stringify(out) : null;
}

async function resolveCategory(env: Env, v: unknown): Promise<number> {
  const id = Math.trunc(Number(v));
  const c = await env.DB.prepare('SELECT id FROM categories WHERE id = ?').bind(id).first();
  if (!c) throw new HttpError(400, 'القسم غير موجود');
  return id;
}

async function products(req: Request, env: Env, url: URL, path: string, m: string): Promise<Response | null> {
  if (!path.startsWith('/api/admin/products')) return null;
  if (m === 'GET' && path === '/api/admin/products') return json(await listProducts(env, url.searchParams, { admin: true }));
  const mm = path.match(/^\/api\/admin\/products\/(\d+)(\/quick)?$/);
  if (m === 'GET' && mm && !mm[2]) {
    const r = await env.DB.prepare(`${PRODUCT_SELECT} WHERE p.id = ?`).bind(ID(mm[1])).first<Row>();
    if (!r) throw new HttpError(404, 'المنتج غير موجود');
    const { results } = await env.DB.prepare('SELECT url, image_ref AS ref FROM product_images WHERE product_id = ? ORDER BY sort_order, id').bind(r.id).all<Row>();
    return json({ product: { ...shapeProduct(r, true), images: results } });
  }
  if (m === 'POST' && path === '/api/admin/products') {
    const b = await readJson(req);
    const d = await productData(env, b);
    const res = await env.DB.prepare(
      `INSERT INTO products (category_id,name_ar,name_en,search_text,description,image_url,image_ref,price,sale_price,unit,min_qty,qty_step,alt_units,track_stock,stock,is_active,is_available,is_featured,is_bestseller)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(...d.values).run();
    const id = res.meta.last_row_id;
    await saveImages(env, id, b.images);
    return json({ id }, 201);
  }
  if (m === 'PUT' && mm && !mm[2]) {
    const id = ID(mm[1]);
    const old = await env.DB.prepare('SELECT image_ref FROM products WHERE id = ?').bind(id).first<Row>();
    if (!old) throw new HttpError(404, 'المنتج غير موجود');
    const b = await readJson(req);
    const d = await productData(env, b);
    await env.DB.prepare(
      `UPDATE products SET category_id=?,name_ar=?,name_en=?,search_text=?,description=?,image_url=?,image_ref=?,price=?,sale_price=?,unit=?,min_qty=?,qty_step=?,alt_units=?,track_stock=?,stock=?,is_active=?,is_available=?,is_featured=?,is_bestseller=?,updated_at=? WHERE id=?`,
    ).bind(...d.values, nowIso(), id).run();
    if (old.image_ref && old.image_ref !== d.values[6]) await deleteImage(env, old.image_ref);
    await saveImages(env, id, b.images);
    return json({ ok: true });
  }
  if (m === 'PATCH' && mm && mm[2]) {
    const id = ID(mm[1]);
    const b = await readJson(req, 5000);
    const cur = await env.DB.prepare('SELECT price, sale_price FROM products WHERE id = ?').bind(id).first<Row>();
    if (!cur) throw new HttpError(404, 'المنتج غير موجود');
    const sets: string[] = []; const a: unknown[] = [];
    let price = cur.price as number, sale = cur.sale_price as number | null;
    if ('price' in b) { price = num(b.price, 'السعر', { min: 0, max: 1e6, required: true }); sets.push('price=?'); a.push(price); }
    if ('sale_price' in b) { sale = b.sale_price === '' || b.sale_price == null ? null : num(b.sale_price, 'سعر الخصم', { min: 0, max: 1e6 }); sets.push('sale_price=?'); a.push(sale); }
    if (sale !== null && sale > price) throw new HttpError(400, 'سعر الخصم يجب ألا يزيد عن السعر الأصلي');
    if ('stock' in b) { sets.push('stock=?'); a.push(round3(num(b.stock, 'المخزون', { min: 0, max: 1e7, required: true }))); }
    if ('is_active' in b) { sets.push('is_active=?'); a.push(flag(b.is_active)); }
    if ('is_featured' in b) { sets.push('is_featured=?'); a.push(flag(b.is_featured)); }
    if ('is_bestseller' in b) { sets.push('is_bestseller=?'); a.push(flag(b.is_bestseller)); }
    if (!sets.length) throw new HttpError(400, 'لا توجد تغييرات');
    await env.DB.prepare(`UPDATE products SET ${sets.join(',')}, updated_at=? WHERE id=?`).bind(...a, nowIso(), id).run();
    return json({ ok: true });
  }
  if (m === 'DELETE' && mm && !mm[2]) {
    const id = ID(mm[1]);
    const p = await env.DB.prepare('SELECT image_ref FROM products WHERE id = ?').bind(id).first<Row>();
    if (!p) throw new HttpError(404, 'المنتج غير موجود');
    const { results: imgs } = await env.DB.prepare('SELECT image_ref FROM product_images WHERE product_id = ?').bind(id).all<Row>();
    await env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id).run(); // order_items keep their snapshot (product_id → NULL)
    for (const ref of [p.image_ref, ...imgs.map((i) => i.image_ref)]) await deleteImage(env, ref);
    return json({ ok: true });
  }
  return null;
}

async function productData(env: Env, b: Record<string, unknown>): Promise<{ values: unknown[] }> {
  const name = str(b.name_ar, 'اسم المنتج', { required: true, max: 150 });
  const nameEn = str(b.name_en, 'الاسم الإنجليزي', { max: 150 });
  const desc = str(b.description, 'الوصف', { max: 3000 });
  const price = num(b.price, 'السعر', { min: 0, max: 1e6, required: true });
  const sp = b.sale_price === '' || b.sale_price == null ? null : num(b.sale_price, 'سعر الخصم', { min: 0, max: 1e6 });
  if (sp !== null && sp > price) throw new HttpError(400, 'سعر الخصم يجب ألا يزيد عن السعر الأصلي');
  const unit = str(b.unit, 'الوحدة', { required: true, max: 20 });
  if (!UNITS[unit]) throw new HttpError(400, 'وحدة البيع غير معروفة');
  const step = round3(num(b.qty_step, 'خطوة الكمية', { min: 0.001, max: 1000, def: UNITS[unit].step }));
  const min = round3(num(b.min_qty, 'الحد الأدنى للكمية', { min: 0.001, max: 1000, def: UNITS[unit].min }));
  const track = flag(b.track_stock, 1);
  return {
    values: [
      await resolveCategory(env, b.category_id), name, nameEn || null, normalizeArabic(`${name} ${nameEn} ${desc}`), desc || null,
      cleanUrl(b.image_url, 'الصورة الرئيسية'), str(b.image_ref, 'ref', { max: 100 }) || null,
      price, sp, unit, min, step, parseAlt(b.alt_units, unit), track,
      round3(num(b.stock, 'المخزون', { min: 0, max: 1e7, def: 0 })), flag(b.is_active, 1), flag(b.is_available, 1), flag(b.is_featured), flag(b.is_bestseller),
    ],
  };
}

async function saveImages(env: Env, productId: number, imgs: unknown): Promise<void> {
  if (!Array.isArray(imgs)) return;
  const old = (await env.DB.prepare('SELECT image_ref FROM product_images WHERE product_id = ?').bind(productId).all<Row>()).results.map((r) => r.image_ref).filter(Boolean);
  const stmts = [env.DB.prepare('DELETE FROM product_images WHERE product_id = ?').bind(productId)];
  const keep = new Set<string>();
  imgs.slice(0, 10).forEach((i: any, idx) => {
    const url = cleanUrl(i?.url, 'صورة إضافية');
    if (!url) return;
    const ref = str(i?.ref, 'ref', { max: 100 }) || null;
    if (ref) keep.add(ref);
    stmts.push(env.DB.prepare('INSERT INTO product_images (product_id, url, image_ref, sort_order) VALUES (?,?,?,?)').bind(productId, url, ref, idx));
  });
  await env.DB.batch(stmts);
  for (const ref of old) if (!keep.has(ref)) await deleteImage(env, ref);
}

/* ===================== categories ===================== */
async function categories(req: Request, env: Env, path: string, m: string): Promise<Response | null> {
  if (!path.startsWith('/api/admin/categories')) return null;
  if (m === 'GET' && path === '/api/admin/categories') {
    const { results } = await env.DB.prepare('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count FROM categories c ORDER BY sort_order, id').all<Row>();
    return json({ items: results });
  }
  if (m === 'POST' && path === '/api/admin/categories/reorder') {
    const b = await readJson(req, 10000);
    const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(Number.isInteger) : [];
    if (!ids.length) throw new HttpError(400, 'ترتيب غير صالح');
    await env.DB.batch(ids.map((id, i) => env.DB.prepare('UPDATE categories SET sort_order = ? WHERE id = ?').bind(i + 1, id)));
    return json({ ok: true });
  }
  const mm = path.match(/^\/api\/admin\/categories\/(\d+)$/);
  const read = async (b: Record<string, unknown>): Promise<unknown[]> => [
    str(b.name_ar, 'اسم القسم', { required: true, max: 100 }), str(b.name_en, 'الاسم الإنجليزي', { max: 100 }) || null,
    str(b.description, 'الوصف', { max: 500 }) || null, cleanUrl(b.image_url, 'صورة القسم'), str(b.image_ref, 'ref', { max: 100 }) || null,
    flag(b.is_active, 1),
  ];
  const uniqueSlug = async (name: string, nameEn: string, exceptId = 0): Promise<string> => {
    const base = slugify(nameEn || name);
    let s = base;
    for (let i = 2; await env.DB.prepare('SELECT 1 FROM categories WHERE slug = ? AND id != ?').bind(s, exceptId).first(); i++) s = `${base}-${i}`;
    return s;
  };
  if (m === 'POST' && path === '/api/admin/categories') {
    const b = await readJson(req);
    const v = await read(b);
    const max = (await env.DB.prepare('SELECT COALESCE(MAX(sort_order),0) AS n FROM categories').first<Row>())!.n;
    const res = await env.DB.prepare('INSERT INTO categories (name_ar,name_en,description,image_url,image_ref,is_active,slug,sort_order) VALUES (?,?,?,?,?,?,?,?)')
      .bind(...v, await uniqueSlug(String(v[0]), String(v[1] || '')), max + 1).run();
    return json({ id: res.meta.last_row_id }, 201);
  }
  if (m === 'PUT' && mm) {
    const id = ID(mm[1]);
    const old = await env.DB.prepare('SELECT image_ref FROM categories WHERE id = ?').bind(id).first<Row>();
    if (!old) throw new HttpError(404, 'القسم غير موجود');
    const v = await read(await readJson(req));
    await env.DB.prepare('UPDATE categories SET name_ar=?,name_en=?,description=?,image_url=?,image_ref=?,is_active=? WHERE id=?').bind(...v, id).run();
    if (old.image_ref && old.image_ref !== v[4]) await deleteImage(env, old.image_ref);
    return json({ ok: true });
  }
  if (m === 'DELETE' && mm) {
    const id = ID(mm[1]);
    const c = await env.DB.prepare('SELECT image_ref, (SELECT COUNT(*) FROM products WHERE category_id = categories.id) AS n FROM categories WHERE id = ?').bind(id).first<Row>();
    if (!c) throw new HttpError(404, 'القسم غير موجود');
    if (c.n > 0) throw new HttpError(409, `لا يمكن حذف قسم يحتوي على ${c.n} منتج. انقل المنتجات أو عطّل القسم بدلاً من حذفه.`);
    await env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
    await deleteImage(env, c.image_ref);
    return json({ ok: true });
  }
  return null;
}

/* ===================== offers ===================== */
async function offers(req: Request, env: Env, path: string, m: string): Promise<Response | null> {
  if (!path.startsWith('/api/admin/offers')) return null;
  const mm = path.match(/^\/api\/admin\/offers\/(\d+)$/);
  if (m === 'GET' && path === '/api/admin/offers') {
    const { results } = await env.DB.prepare(
      `SELECT o.*, (SELECT COUNT(*) FROM offer_products WHERE offer_id = o.id) AS product_count,
        CASE WHEN o.is_active = 1 AND (o.starts_at IS NULL OR o.starts_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND (o.ends_at IS NULL OR o.ends_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')) THEN 1 ELSE 0 END AS running,
        CASE WHEN o.ends_at IS NOT NULL AND o.ends_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 1 ELSE 0 END AS expired
       FROM offers o ORDER BY o.id DESC`).all<Row>();
    return json({ items: results });
  }
  if (m === 'GET' && mm) {
    const o = await env.DB.prepare('SELECT * FROM offers WHERE id = ?').bind(ID(mm[1])).first<Row>();
    if (!o) throw new HttpError(404, 'العرض غير موجود');
    const { results } = await env.DB.prepare('SELECT op.product_id, op.offer_price, p.name_ar, p.price, p.unit FROM offer_products op JOIN products p ON p.id = op.product_id WHERE op.offer_id = ?').bind(o.id).all<Row>();
    return json({ offer: o, products: results });
  }
  const parse = async (b: Record<string, unknown>) => {
    const starts = isoDate(b.starts_at, 'بداية العرض'), ends = isoDate(b.ends_at, 'نهاية العرض');
    if (starts && ends && ends <= starts) throw new HttpError(400, 'تاريخ النهاية يجب أن يكون بعد البداية');
    const items = Array.isArray(b.products) ? b.products.slice(0, 200) : [];
    const prods: { id: number; price: number }[] = [];
    for (const it of items as any[]) {
      const id = Math.trunc(Number(it?.product_id));
      const p = await env.DB.prepare('SELECT price FROM products WHERE id = ?').bind(id).first<Row>();
      if (!p) throw new HttpError(400, 'منتج غير موجود في العرض');
      const price = num(it.offer_price, 'سعر العرض', { min: 0, required: true });
      if (price >= p.price) throw new HttpError(400, 'سعر العرض يجب أن يكون أقل من السعر الأصلي');
      prods.push({ id, price: round2(price) });
    }
    return {
      v: [str(b.title, 'عنوان العرض', { required: true, max: 120 }), str(b.description, 'الوصف', { max: 500 }) || null, cleanUrl(b.image_url, 'صورة العرض'), starts, ends, flag(b.is_active, 1)],
      prods,
    };
  };
  if (m === 'POST' && path === '/api/admin/offers') {
    const { v, prods } = await parse(await readJson(req));
    const res = await env.DB.prepare('INSERT INTO offers (title,description,image_url,starts_at,ends_at,is_active) VALUES (?,?,?,?,?,?)').bind(...v).run();
    const id = res.meta.last_row_id;
    if (prods.length) await env.DB.batch(prods.map((p) => env.DB.prepare('INSERT OR REPLACE INTO offer_products (offer_id, product_id, offer_price) VALUES (?,?,?)').bind(id, p.id, p.price)));
    return json({ id }, 201);
  }
  if (m === 'PUT' && mm) {
    const id = ID(mm[1]);
    if (!(await env.DB.prepare('SELECT 1 FROM offers WHERE id = ?').bind(id).first())) throw new HttpError(404, 'العرض غير موجود');
    const { v, prods } = await parse(await readJson(req));
    await env.DB.batch([
      env.DB.prepare('UPDATE offers SET title=?,description=?,image_url=?,starts_at=?,ends_at=?,is_active=? WHERE id=?').bind(...v, id),
      env.DB.prepare('DELETE FROM offer_products WHERE offer_id = ?').bind(id),
      ...prods.map((p) => env.DB.prepare('INSERT OR REPLACE INTO offer_products (offer_id, product_id, offer_price) VALUES (?,?,?)').bind(id, p.id, p.price)),
    ]);
    return json({ ok: true });
  }
  if (m === 'DELETE' && mm) {
    const r = await env.DB.prepare('DELETE FROM offers WHERE id = ?').bind(ID(mm[1])).run();
    if (!r.meta.changes) throw new HttpError(404, 'العرض غير موجود');
    return json({ ok: true });
  }
  return null;
}

/* ===================== orders ===================== */
async function orders(req: Request, env: Env, url: URL, path: string, m: string, admin: AdminUser): Promise<Response | null> {
  if (!path.startsWith('/api/admin/orders')) return null;
  if (m === 'GET' && path === '/api/admin/orders') {
    const q = url.searchParams;
    const where: string[] = []; const a: unknown[] = [];
    const st = q.get('status');
    if (st && (STATUSES as readonly string[]).includes(st)) { where.push('o.status = ?'); a.push(st); }
    const term = (q.get('q') || '').trim().slice(0, 60);
    if (term) {
      const like = `%${likeEscape(term)}%`;
      where.push(`(o.order_number LIKE ? ESCAPE '\\' OR o.customer_name LIKE ? ESCAPE '\\' OR o.phone LIKE ? ESCAPE '\\')`);
      a.push(like, like, like.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))));
    }
    const from = q.get('from'), to = q.get('to');
    const mod = `${cairoOffsetHours() >= 0 ? '+' : ''}${cairoOffsetHours()} hours`;
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) { where.push('date(o.created_at, ?) >= ?'); a.push(mod, from); }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) { where.push('date(o.created_at, ?) <= ?'); a.push(mod, to); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const limit = Math.min(100, Math.max(1, Number(q.get('limit')) || 20));
    const page = Math.max(1, Math.trunc(Number(q.get('page')) || 1));
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM orders o ${w}`).bind(...a).first<Row>())!.n;
    const { results } = await env.DB.prepare(
      `SELECT o.id, o.order_number, o.customer_name, o.phone, o.total, o.status, o.payment_method, o.created_at,
        (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) AS item_count FROM orders o ${w} ORDER BY o.id DESC LIMIT ? OFFSET ?`,
    ).bind(...a, limit, (page - 1) * limit).all<Row>();
    return json({ items: results, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  }
  const mm = path.match(/^\/api\/admin\/orders\/(\d+)(\/status)?$/);
  if (!mm) return null;
  const id = ID(mm[1]);
  if (m === 'GET' && !mm[2]) {
    const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<Row>();
    if (!o) throw new HttpError(404, 'الطلب غير موجود');
    const items = (await env.DB.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').bind(id).all<Row>()).results;
    const history = (await env.DB.prepare('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id').bind(id).all<Row>()).results;
    const settings = Object.fromEntries((await env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('store_name','store_name_en','phone','address','logo_url')").all<Row>()).results.map((r) => [r.key, r.value]));
    return json({ order: o, items, history, store: settings });
  }
  if (m === 'PATCH' && mm[2]) {
    const b = await readJson(req, 3000);
    const status = String(b.status || '');
    if (!(STATUSES as readonly string[]).includes(status)) throw new HttpError(400, 'حالة غير صالحة');
    const note = str(b.note, 'ملاحظة', { max: 300 });
    const o = await env.DB.prepare('SELECT status FROM orders WHERE id = ?').bind(id).first<Row>();
    if (!o) throw new HttpError(404, 'الطلب غير موجود');
    if (o.status === status) return json({ ok: true, unchanged: true });
    if (o.status === 'cancelled') throw new HttpError(409, 'لا يمكن تغيير حالة طلب ملغي. أنشئ طلباً جديداً.');
    const stmts: D1PreparedStatement[] = [];
    if (status === 'cancelled') {
      // Idempotent stock restoration: guarded by orders.stock_released, so concurrent cancels cannot double-restore.
      stmts.push(env.DB.prepare(
        `UPDATE products SET stock = ROUND(stock + (SELECT COALESCE(SUM(stock_deduct),0) FROM order_items WHERE order_id = ?1 AND product_id = products.id), 3)
         WHERE track_stock = 1 AND id IN (SELECT product_id FROM order_items WHERE order_id = ?1 AND stock_deduct > 0)
           AND (SELECT stock_released FROM orders WHERE id = ?1) = 0`).bind(id));
      stmts.push(env.DB.prepare(`UPDATE orders SET status='cancelled', stock_released=1, updated_at=? WHERE id=?`).bind(nowIso(), id));
    } else stmts.push(env.DB.prepare('UPDATE orders SET status=?, updated_at=? WHERE id=?').bind(status, nowIso(), id));
    stmts.push(env.DB.prepare('INSERT INTO order_status_history (order_id,status,note,changed_by) VALUES (?,?,?,?)').bind(id, status, note || null, admin.username));
    await env.DB.batch(stmts);
    return json({ ok: true });
  }
  return null;
}

/* ===================== customers ===================== */
async function customers(env: Env, url: URL, path: string, m: string): Promise<Response | null> {
  if (m !== 'GET' || path !== '/api/admin/customers') return null;
  const q = url.searchParams;
  const term = (q.get('q') || '').trim().slice(0, 60);
  const where = term ? `WHERE c.name LIKE ?1 ESCAPE '\\' OR c.phone LIKE ?1 ESCAPE '\\'` : '';
  const args = term ? [`%${likeEscape(term)}%`] : [];
  const limit = Math.min(100, Math.max(1, Number(q.get('limit')) || 20));
  const page = Math.max(1, Math.trunc(Number(q.get('page')) || 1));
  const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM customers c ${where}`).bind(...args).first<Row>())!.n;
  const { results } = await env.DB.prepare(
    `SELECT c.*, (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS orders_count,
       (SELECT COALESCE(SUM(total),0) FROM orders o WHERE o.customer_id = c.id AND o.status != 'cancelled') AS total_spent
     FROM customers c ${where} ORDER BY c.last_order_at DESC, c.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`).bind(...args).all<Row>();
  return json({ items: results, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
}

/* ===================== settings ===================== */
const TEXT_KEYS: Record<string, number> = {
  store_name: 80, store_name_en: 80, tagline: 120, description: 600, about: 2000, phone: 30, whatsapp: 30, address: 300,
  facebook: 300, instagram: 300, tiktok: 300, youtube: 300, hero_title: 150, hero_subtitle: 300,
  delivery_info: 600, opening_hours: 200,
};
const URL_KEYS = ['logo_url', 'hero_image_url', 'hero_image_mobile_url', 'hero_fallback_url'];
const NUM_KEYS = ['delivery_fee', 'free_delivery_over', 'min_order'];

async function settingsRoutes(req: Request, env: Env, path: string, m: string): Promise<Response | null> {
  if (path !== '/api/admin/settings') return null;
  if (m === 'GET') {
    const { results } = await env.DB.prepare('SELECT key, value FROM settings').all<Row>();
    return json({ settings: Object.fromEntries(results.map((r) => [r.key, r.value])) });
  }
  if (m !== 'PUT') return null;
  const b = await readJson(req, 100_000);
  const up: [string, string][] = [];
  for (const [k, max] of Object.entries(TEXT_KEYS)) if (k in b) {
    let v = str(b[k], k, { max });
    if ((k === 'phone' || k === 'whatsapp') && v) { const n = normalizePhone(v); if (!n) throw new HttpError(400, 'رقم الهاتف غير صحيح'); v = n; }
    if (['facebook', 'instagram', 'tiktok', 'youtube'].includes(k) && v) v = cleanUrl(v, k) || '';
    up.push([k, v]);
  }
  for (const k of URL_KEYS) if (k in b) up.push([k, cleanUrl(b[k], k) || '']);
  for (const k of NUM_KEYS) if (k in b) up.push([k, String(round2(num(b[k], k, { min: 0, max: 1e6 })))]);
  if ('delivery_areas' in b) {
    const arr = Array.isArray(b.delivery_areas) ? b.delivery_areas.slice(0, 100) : [];
    up.push(['delivery_areas', JSON.stringify(arr.map((a: any) => ({ name: str(a?.name, 'المنطقة', { required: true, max: 80 }), fee: round2(num(a?.fee, 'رسوم التوصيل', { min: 0, max: 1e5 })) })))]);
  }
  if ('payment_methods' in b) {
    const arr = Array.isArray(b.payment_methods) ? b.payment_methods.slice(0, 10) : [];
    const pm = arr.map((a: any) => ({ code: str(a?.code, 'code', { required: true, max: 30 }).replace(/[^a-z0-9_]/gi, ''), label: str(a?.label, 'اسم طريقة الدفع', { required: true, max: 60 }), enabled: !!a?.enabled }));
    if (!pm.some((p) => p.enabled)) throw new HttpError(400, 'يجب تفعيل طريقة دفع واحدة على الأقل');
    up.push(['payment_methods', JSON.stringify(pm)]);
  }
  if ('banners' in b) {
    const arr = Array.isArray(b.banners) ? b.banners.slice(0, 10) : [];
    up.push(['banners', JSON.stringify(arr.map((a: any) => ({ image_url: cleanUrl(a?.image_url, 'صورة البانر'), title: str(a?.title, 'عنوان البانر', { max: 120 }), link: str(a?.link, 'رابط البانر', { max: 300 }) })).filter((x) => x.image_url))]);
  }
  if ('why_us' in b) {
    const arr = Array.isArray(b.why_us) ? b.why_us.slice(0, 8) : [];
    up.push(['why_us', JSON.stringify(arr.map((a: any) => ({ title: str(a?.title, 'العنوان', { required: true, max: 60 }), text: str(a?.text, 'النص', { max: 200 }) })))]);
  }
  if (!up.length) throw new HttpError(400, 'لا توجد تغييرات');
  await env.DB.batch(up.map(([k, v]) => env.DB.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v)));
  return json({ ok: true });
}
export { parseJsonSafe };
