import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEnv, client } from './harness.ts';
import { normalizePhone, waNumber, normalizeArabic } from '../src/util.ts';

const results: { name: string; ok: boolean; err?: string }[] = [];
async function t(name: string, fn: () => Promise<void>): Promise<void> {
  try { await fn(); results.push({ name, ok: true }); console.log('  PASS', name); }
  catch (e) { results.push({ name, ok: false, err: String((e as Error).message) }); console.log('  FAIL', name, '\n      ', (e as Error).message.split('\n')[0]); }
}

const dbFile = path.join(os.tmpdir(), `souq-test-${Date.now()}.sqlite`);
const { env, raw } = makeEnv(dbFile);
const pub = client(env);
const adm = client(env);
const PW = 'Str0ngPassw0rd!';

/* ---------- baseline: no fake data ---------- */
await t('Fresh DB has no products/orders/customers (no fake data)', async () => {
  for (const tbl of ['products', 'orders', 'customers', 'order_items']) assert.equal((raw.prepare(`SELECT COUNT(*) n FROM ${tbl}`).get() as any).n, 0);
  assert.equal((raw.prepare('SELECT COUNT(*) n FROM categories').get() as any).n, 4);
});

/* ---------- 1. Admin auth ---------- */
await t('1a. Setup rejects wrong token / weak password', async () => {
  assert.equal((await adm.call('POST', '/api/admin/setup', { setup_token: 'nope', username: 'owner', password: PW })).status, 403);
  assert.equal((await adm.call('POST', '/api/admin/setup', { setup_token: 'test-setup-token-123', username: 'owner', password: 'short' })).status, 400);
});
await t('1b. Setup creates the first admin once only; password is hashed', async () => {
  assert.equal((await adm.call('POST', '/api/admin/setup', { setup_token: 'test-setup-token-123', username: 'owner', password: PW })).status, 201);
  assert.equal((await adm.call('POST', '/api/admin/setup', { setup_token: 'test-setup-token-123', username: 'owner2', password: PW })).status, 403);
  const row = raw.prepare('SELECT password_hash FROM admin_users').get() as any;
  assert.match(row.password_hash, /^pbkdf2\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.ok(!row.password_hash.includes(PW));
});
await t('1c. Login: wrong password 401, rate limit 429, success sets HttpOnly/Strict/Secure cookie', async () => {
  const bad = client(env);
  for (let i = 0; i < 6; i++) assert.equal((await bad.call('POST', '/api/admin/login', { username: 'ghost', password: 'x' }, { ip: '9.9.9.9' })).status, 401);
  assert.equal((await bad.call('POST', '/api/admin/login', { username: 'ghost', password: 'x' }, { ip: '9.9.9.9' })).status, 429);
  assert.equal((await adm.call('POST', '/api/admin/login', { username: 'owner', password: 'wrong-password1' })).status, 401);
  const ok = await adm.call('POST', '/api/admin/login', { username: 'owner', password: PW });
  assert.equal(ok.status, 200);
  const sc = ok.headers.get('set-cookie')!;
  assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Strict/); assert.match(sc, /Secure/);
  const token = adm.cookie.split('=')[1];
  assert.ok(!(raw.prepare('SELECT token_hash FROM admin_sessions').all() as any[]).some((r) => r.token_hash === token), 'raw token must not be stored');
});

/* ---------- 21. API security ---------- */
await t('21a. Protected routes reject anonymous users (401)', async () => {
  for (const [m, p] of [['GET', '/api/admin/products'], ['GET', '/api/admin/orders'], ['GET', '/api/admin/stats'], ['PUT', '/api/admin/settings'], ['POST', '/api/admin/upload'], ['GET', '/api/admin/customers']] as const)
    assert.equal((await pub.call(m, p, m === 'GET' ? undefined : {})).status, 401, `${m} ${p}`);
});
await t('21b. CSRF: missing X-Requested-With or foreign Origin is rejected', async () => {
  assert.equal((await adm.call('POST', '/api/admin/categories', { name_ar: 'x' }, { noCsrf: true })).status, 403);
  assert.equal((await adm.call('POST', '/api/admin/categories', { name_ar: 'x' }, { headers: { origin: 'https://evil.example' } })).status, 403);
});
await t('21c. Security headers on API and pages', async () => {
  const r = await pub.call('GET', '/api/public/categories');
  for (const h of ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'strict-transport-security', 'referrer-policy']) assert.ok(r.headers.get(h), h);
  assert.match(r.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
});
await t('21d. Public API never leaks secrets / admin fields', async () => {
  const home = await pub.call('GET', '/api/public/home');
  const s = JSON.stringify(home.body);
  assert.ok(!/password|token|CF_IMAGES|test-setup/i.test(s));
});

/* ---------- 4/5. Categories ---------- */
let catId = 0;
await t('5a. Add category (slug auto-generated, listed publicly)', async () => {
  const r = await adm.call('POST', '/api/admin/categories', { name_ar: 'العصائر الطبيعية', name_en: 'Fresh Juices', is_active: 1 });
  assert.equal(r.status, 201); catId = r.body.id;
  const pubCats = await pub.call('GET', '/api/public/categories');
  assert.ok(pubCats.body.items.some((c: any) => c.id === catId && c.slug === 'fresh-juices'));
});
await t('6a. Edit category; deactivate hides it publicly; reorder works', async () => {
  assert.equal((await adm.call('PUT', `/api/admin/categories/${catId}`, { name_ar: 'عصائر طازجة', name_en: 'Juices', is_active: 0 })).status, 200);
  assert.ok(!(await pub.call('GET', '/api/public/categories')).body.items.some((c: any) => c.id === catId));
  await adm.call('PUT', `/api/admin/categories/${catId}`, { name_ar: 'عصائر طازجة', name_en: 'Juices', is_active: 1 });
  assert.equal((await adm.call('POST', '/api/admin/categories/reorder', { ids: [catId, 1, 2, 3, 4] })).status, 200);
  assert.equal((await pub.call('GET', '/api/public/categories')).body.items[0].id, catId);
});

/* ---------- 2/3. Products ---------- */
const P = (o: any = {}) => ({ category_id: 1, name_ar: 'تفاح', price: 40, unit: 'kg', stock: 100, ...o });
let apple = 0;
await t('2a. Add product (decimal-weight kg unit with defaults)', async () => {
  const r = await adm.call('POST', '/api/admin/products', P({ name_ar: 'تفّاح أحمر', name_en: 'Red Apple', description: 'تفاح طازج', sale_price: 35, is_featured: 1, image_url: 'https://example.com/a.jpg' }));
  assert.equal(r.status, 201); apple = r.body.id;
  const g = await adm.call('GET', `/api/admin/products/${apple}`);
  assert.equal(g.body.product.min_qty, 0.25); assert.equal(g.body.product.qty_step, 0.25); assert.equal(g.body.product.eff_price, 35);
});
await t('2b. Validation: bad unit, discount > price, unknown category, http image URL', async () => {
  assert.equal((await adm.call('POST', '/api/admin/products', P({ unit: 'barrel' }))).status, 400);
  assert.equal((await adm.call('POST', '/api/admin/products', P({ sale_price: 99 }))).status, 400);
  assert.equal((await adm.call('POST', '/api/admin/products', P({ category_id: 999 }))).status, 400);
  assert.equal((await adm.call('POST', '/api/admin/products', P({ image_url: 'http://insecure.example/a.jpg' }))).status, 400);
  assert.equal((await adm.call('POST', '/api/admin/products', P({ name_ar: '' }))).status, 400);
});
await t('3a. Edit product (price, stock, flags) incl. quick update', async () => {
  assert.equal((await adm.call('PUT', `/api/admin/products/${apple}`, P({ name_ar: 'تفاح أحمر', price: 45, sale_price: null, stock: 80, is_bestseller: 1 }))).status, 200);
  const g = (await adm.call('GET', `/api/admin/products/${apple}`)).body.product;
  assert.equal(g.price, 45); assert.equal(g.stock, 80); assert.equal(g.is_bestseller, 1); assert.equal(g.sale_price, null);
  assert.equal((await adm.call('PATCH', `/api/admin/products/${apple}/quick`, { stock: 60, is_active: 1 })).status, 200);
  assert.equal((await adm.call('PATCH', `/api/admin/products/${apple}/quick`, { sale_price: 500 })).status, 400);
  assert.equal(((await adm.call('GET', `/api/admin/products/${apple}`)).body.product).sale_price, null, 'failed quick update must not change data');
});
await t('4a. Delete product; item disappears; 404 afterwards', async () => {
  const r = await adm.call('POST', '/api/admin/products', P({ name_ar: 'منتج للحذف' }));
  assert.equal((await adm.call('DELETE', `/api/admin/products/${r.body.id}`)).status, 200);
  assert.equal((await adm.call('GET', `/api/admin/products/${r.body.id}`)).status, 404);
  assert.equal((await pub.call('GET', `/api/public/products/${r.body.id}`)).status, 404);
});
await t('5b. Cannot delete a category that still has products (409); empty one deletes', async () => {
  assert.equal((await adm.call('DELETE', '/api/admin/categories/1')).status, 409);
  const c = await adm.call('POST', '/api/admin/categories', { name_ar: 'قسم مؤقت' });
  assert.equal((await adm.call('DELETE', `/api/admin/categories/${c.body.id}`)).status, 200);
});

/* ---------- 9/10/11. Search, pagination, >20 products ---------- */
await t('10. Create 55 more products across categories', async () => {
  for (let i = 1; i <= 55; i++) {
    const r = await adm.call('POST', '/api/admin/products', P({ category_id: (i % 4) + 1, name_ar: `منتج رقم ${i}`, name_en: `Item ${i}`, price: 10 + i, unit: i % 3 ? 'kg' : 'piece', stock: 50, is_active: i === 7 ? 0 : 1 }));
    assert.equal(r.status, 201);
  }
});
await t('9/10. Public pagination reaches every active product (>20), no duplicates', async () => {
  const active = (raw.prepare('SELECT COUNT(*) n FROM products p JOIN categories c ON c.id=p.category_id WHERE p.is_active=1 AND c.is_active=1').get() as any).n;
  assert.ok(active > 50);
  const seen = new Set<number>(); let page = 1, pages = 1;
  do { const r = await pub.call('GET', `/api/public/products?limit=12&page=${page}`); pages = r.body.pages; assert.equal(r.body.total, active); r.body.items.forEach((x: any) => seen.add(x.id)); page++; } while (page <= pages);
  assert.equal(seen.size, active); assert.ok(pages >= 5);
  const adminAll = await adm.call('GET', '/api/admin/products?limit=60&page=2');
  assert.equal(adminAll.body.total, 56); assert.equal(adminAll.body.items.length, 56 - 60 < 0 ? 0 : 0);
});
await t('11a. Admin product table paginates all 56 records', async () => {
  const a = await adm.call('GET', '/api/admin/products?limit=20&page=1'); const c = await adm.call('GET', '/api/admin/products?limit=20&page=3');
  assert.equal(a.body.total, 56); assert.equal(a.body.items.length, 20); assert.equal(c.body.items.length, 16);
});
await t('9. Search is server-side, Arabic-normalized, across the whole catalog', async () => {
  const r = await pub.call('GET', '/api/public/products?q=' + encodeURIComponent('منتج رقم 42'));
  assert.ok(r.body.items.some((x: any) => x.name_ar === 'منتج رقم 42'));
  const s = await pub.call('GET', '/api/public/products?q=' + encodeURIComponent('تفاح احمر'));      // أ→ا, ّ stripped
  assert.ok(s.body.items.some((x: any) => x.id === apple));
  assert.equal((await pub.call('GET', '/api/public/products?q=zzzz-none')).body.total, 0);
  assert.equal((await pub.call('GET', "/api/public/products?q=%25%27%3B--")).status, 200, 'special chars are safe');
});
await t('11b. Category filter, sorting, inactive products hidden', async () => {
  const r = await pub.call('GET', '/api/public/products?category=2&limit=60');
  assert.ok(r.body.items.length > 5 && r.body.items.every((x: any) => x.category_id === 2));
  const bySlug = await pub.call('GET', '/api/public/products?category=fruits&limit=60'); assert.ok(bySlug.body.items.every((x: any) => x.category_id === 1));
  const asc = (await pub.call('GET', '/api/public/products?sort=price_asc&limit=60')).body.items.map((x: any) => x.eff_price);
  assert.deepEqual(asc, [...asc].sort((a: number, b: number) => a - b));
  assert.ok(!(await pub.call('GET', '/api/public/products?q=' + encodeURIComponent('منتج رقم 7') + '&limit=60')).body.items.some((x: any) => x.name_ar === 'منتج رقم 7'));
});

/* ---------- 13/14. Quote, units, offers ---------- */
let jar = 0, honey = 0;
await t('13a. Quantity & unit calculations (kg decimals, step/min rules)', async () => {
  const q = (items: any[]) => pub.call('POST', '/api/public/quote', { items });
  let r = await q([{ product_id: apple, qty: 1.5 }]); assert.equal(r.body.subtotal, 67.5); assert.ok(r.body.ok);
  r = await q([{ product_id: apple, qty: 0.5 }]); assert.equal(r.body.subtotal, 22.5);
  r = await q([{ product_id: apple, qty: 0.1 }]); assert.equal(r.body.ok, false);          // below min/step
  r = await q([{ product_id: apple, qty: 0.3 }]); assert.equal(r.body.ok, false);          // not a multiple of 0.25
  r = await q([{ product_id: apple, qty: -2 }]); assert.equal(r.body.ok, false);
  r = await q([{ product_id: apple, qty: 'abc' }]); assert.equal(r.body.ok, false);
  r = await q([{ product_id: 99999, qty: 1 }]); assert.equal(r.body.ok, false);
  assert.equal((await pub.call('POST', '/api/public/quote', { items: [] })).status, 400);
});
await t('13b. Alternative units (honey per jar, ghee per kg or pack) use their own price & stock factor', async () => {
  honey = (await adm.call('POST', '/api/admin/products', P({ category_id: 4, name_ar: 'عسل نحل', unit: 'jar', price: 220, stock: 20 }))).body.id;
  jar = (await adm.call('POST', '/api/admin/products', P({ category_id: 4, name_ar: 'سمن صعيدي', unit: 'kg', price: 300, stock: 10, alt_units: [{ unit: 'half_kg', price: 155, factor: 0.5 }] }))).body.id;
  const r = await pub.call('POST', '/api/public/quote', { items: [{ product_id: jar, unit: 'half_kg', qty: 3 }, { product_id: honey, qty: 2 }] });
  assert.equal(r.body.lines[0].line_total, 465); assert.equal(r.body.lines[0].stock_deduct, 1.5); assert.equal(r.body.lines[1].line_total, 440);
  assert.equal((await pub.call('POST', '/api/public/quote', { items: [{ product_id: jar, unit: 'liter', qty: 1 }] })).body.ok, false);
});
await t('14a. Offers: active offer lowers price; expired/inactive/future do not', async () => {
  const day = 86400_000, now = Date.now();
  const mk = (o: any) => adm.call('POST', '/api/admin/offers', { title: 'عرض', products: [{ product_id: apple, offer_price: o.price }], ...o });
  const quote = async () => (await pub.call('POST', '/api/public/quote', { items: [{ product_id: apple, qty: 1 }] })).body.lines[0].unit_price;
  assert.equal(await quote(), 45);
  assert.equal((await mk({ price: 30, ends_at: new Date(now - day).toISOString() })).status, 201); assert.equal(await quote(), 45, 'expired');
  assert.equal((await mk({ price: 30, is_active: 0 })).status, 201); assert.equal(await quote(), 45, 'inactive');
  assert.equal((await mk({ price: 30, starts_at: new Date(now + day).toISOString() })).status, 201); assert.equal(await quote(), 45, 'future');
  const ok = await mk({ price: 28, ends_at: new Date(now + day).toISOString() }); assert.equal(ok.status, 201);
  assert.equal(await quote(), 28, 'active');
  const home = await pub.call('GET', '/api/public/home');
  assert.equal(home.body.offers.length, 1); assert.ok(home.body.offerProducts.some((p: any) => p.id === apple && p.on_sale));
  assert.equal((await adm.call('POST', '/api/admin/offers', { title: 'x', products: [{ product_id: apple, offer_price: 50 }] })).status, 400, 'offer price must be below price');
  // admin can edit & delete the active offer; price returns to normal
  assert.equal((await adm.call('PUT', `/api/admin/offers/${ok.body.id}`, { title: 'عرض معدل', is_active: 0, products: [] })).status, 200);
  assert.equal(await quote(), 45);
  assert.equal((await adm.call('DELETE', `/api/admin/offers/${ok.body.id}`)).status, 200);
});

/* ---------- settings (11/12 homepage image) ---------- */
await t('7/8. Settings: hero image, delivery, phones — reflected publicly; invalid input rejected', async () => {
  assert.equal((await adm.call('PUT', '/api/admin/settings', { hero_image_url: 'http://insecure/x.jpg' })).status, 400);
  assert.equal((await adm.call('PUT', '/api/admin/settings', { whatsapp: 'abc' })).status, 400);
  const r = await adm.call('PUT', '/api/admin/settings', {
    hero_image_url: 'https://imagedelivery.net/h/abc/public', hero_image_mobile_url: 'https://imagedelivery.net/h/m/public',
    delivery_fee: 25, min_order: 50, whatsapp: '٠١٠١٢٣٤٥٦٧٨', phone: '+201001234567', store_name: 'سوق العصر',
    delivery_areas: [{ name: 'الفيوم', fee: 20 }, { name: 'سنورس', fee: 40 }],
    payment_methods: [{ code: 'cod', label: 'الدفع عند الاستلام', enabled: true }, { code: 'instapay', label: 'إنستاباي', enabled: false }],
  });
  assert.equal(r.status, 200);
  const s = (await pub.call('GET', '/api/public/home')).body.settings;
  assert.equal(s.hero_image_url, 'https://imagedelivery.net/h/abc/public'); assert.equal(s.whatsapp, '01012345678'); assert.equal(s.phone, '01001234567');
  assert.equal((await adm.call('PUT', '/api/admin/settings', { payment_methods: [{ code: 'cod', label: 'x', enabled: false }] })).status, 400);
  // replace + fall back to the configurable fallback
  await adm.call('PUT', '/api/admin/settings', { hero_image_url: 'https://imagedelivery.net/h/new/public' });
  assert.equal((await pub.call('GET', '/api/public/home')).body.settings.hero_image_url, 'https://imagedelivery.net/h/new/public');
  assert.equal((await pub.call('GET', '/api/public/home')).body.settings.hero_fallback_url, '/img/hero-fallback.svg');
});

/* ---------- 15/16. Checkout & orders ---------- */
const order = (o: any = {}) => ({ customer_name: 'أحمد علي', phone: '01001112223', address: 'شارع الجمهورية، الفيوم', area: 'الفيوم', payment_method: 'cod', items: [{ product_id: apple, qty: 2 }], ...o });
let orderId = 0, orderNo = '';
await t('15a. Checkout validates input (phone, area, payment method, min order, empty cart)', async () => {
  const bad = async (o: any, code = 400) => assert.equal((await pub.call('POST', '/api/public/orders', order(o), { ip: '5.5.5.5' })).status, code, JSON.stringify(o).slice(0, 80));
  await bad({ phone: '123' }); await bad({ customer_name: '' }); await bad({ address: '' }); await bad({ area: 'القاهرة' });
  await bad({ payment_method: 'instapay' }); await bad({ payment_method: 'bitcoin' }); await bad({ items: [] });
  await bad({ items: [{ product_id: honey, qty: 0.2 }] }, 409); // below min order & invalid qty
  await bad({ phone2: 'xx' });
});
await t('15b/16. Order created: server computes prices (client prices ignored), stock deducted, customer saved', async () => {
  const before = (raw.prepare('SELECT stock FROM products WHERE id=?').get(apple) as any).stock;
  const r = await pub.call('POST', '/api/public/orders', order({ items: [{ product_id: apple, qty: 2, unit_price: 0.01, price: 0.01 }], total: 1, delivery_fee: 0, notes: 'بدون أكياس' }), { ip: '6.6.6.6' });
  assert.equal(r.status, 201); orderNo = r.body.order_number;
  assert.match(orderNo, /^SA-\d{6}-[A-Z2-9]{5}$/);
  assert.equal(r.body.subtotal, 90); assert.equal(r.body.delivery_fee, 20); assert.equal(r.body.total, 110);
  const o = raw.prepare('SELECT * FROM orders WHERE order_number=?').get(orderNo) as any; orderId = o.id;
  assert.equal(o.total, 110); assert.equal(o.status, 'new'); assert.equal(o.payment_method, 'cod');
  const it = raw.prepare('SELECT * FROM order_items WHERE order_id=?').all(orderId) as any[];
  assert.equal(it.length, 1); assert.equal(it[0].unit_price, 45); assert.equal(it[0].unit_label, 'كيلو'); assert.equal(it[0].quantity, 2);
  assert.equal((raw.prepare('SELECT stock FROM products WHERE id=?').get(apple) as any).stock, before - 2);
  assert.equal((raw.prepare('SELECT COUNT(*) n FROM customers WHERE phone=?').get('01001112223') as any).n, 1);
  assert.equal((raw.prepare('SELECT COUNT(*) n FROM order_status_history WHERE order_id=?').get(orderId) as any).n, 1);
});
await t('15c. Same customer phone re-uses customer record (no duplicates); Arabic-digit phone normalized', async () => {
  const r = await pub.call('POST', '/api/public/orders', order({ phone: '٠١٠٠١١١٢٢٢٣', customer_name: 'أحمد علي محمد', items: [{ product_id: honey, qty: 1 }] }), { ip: '6.6.6.7' });
  assert.equal(r.status, 201);
  assert.equal((raw.prepare('SELECT COUNT(*) n FROM customers').get() as any).n, 1);
  assert.equal((raw.prepare('SELECT COUNT(*) n FROM orders WHERE customer_id IS NOT NULL').get() as any).n, 2);
});
await t('19a. Over-ordering stock is rejected with 409 and changes nothing', async () => {
  const p = (await adm.call('POST', '/api/admin/products', P({ name_ar: 'محدود', stock: 3, unit: 'piece', price: 100 }))).body.id;
  const r = await pub.call('POST', '/api/public/orders', order({ items: [{ product_id: p, qty: 4 }] }), { ip: '7.7.7.7' });
  assert.equal(r.status, 409);
  assert.equal((raw.prepare('SELECT stock FROM products WHERE id=?').get(p) as any).stock, 3);
  assert.equal((raw.prepare("SELECT COUNT(*) n FROM orders WHERE order_number=?").get('x') as any).n, 0);
});
await t('19b. Concurrent orders cannot oversell (atomic stock guard)', async () => {
  const p = (await adm.call('POST', '/api/admin/products', P({ name_ar: 'سباق', stock: 3, unit: 'piece', price: 100 }))).body.id;
  const ordersBefore = (raw.prepare('SELECT COUNT(*) n FROM orders').get() as any).n;
  const rs = await Promise.all([1, 2, 3, 4].map((i) => pub.call('POST', '/api/public/orders', order({ phone: `0100000000${i}`, items: [{ product_id: p, qty: 2 }] }), { ip: `8.8.8.${i}` })));
  const ok = rs.filter((r) => r.status === 201).length;
  assert.equal(ok, 1, rs.map((r) => r.status).join(','));
  assert.equal((raw.prepare('SELECT stock FROM products WHERE id=?').get(p) as any).stock, 1);
  assert.equal((raw.prepare('SELECT COUNT(*) n FROM orders').get() as any).n, ordersBefore + 1, 'failed orders leave no partial rows');
});
await t('19c. Multi-line cart on one product is checked cumulatively', async () => {
  const r = await pub.call('POST', '/api/public/quote', { items: [{ product_id: jar, unit: 'half_kg', qty: 12 }, { product_id: jar, unit: 'kg', qty: 5 }] }); // 6 + 5 = 11 > stock 10
  assert.equal(r.body.ok, false);
});
await t('16a. Admin orders list/detail/search/filter', async () => {
  const l = await adm.call('GET', '/api/admin/orders'); assert.equal(l.body.total, 3);
  assert.equal((await adm.call('GET', `/api/admin/orders?q=${orderNo}`)).body.total, 1);
  assert.equal((await adm.call('GET', '/api/admin/orders?q=01001112223')).body.total, 2);
  assert.equal((await adm.call('GET', '/api/admin/orders?status=completed')).body.total, 0);
  const d = (await adm.call('GET', `/api/admin/orders/${orderId}`)).body;
  assert.equal(d.items[0].name_ar, 'تفاح أحمر'); assert.equal(d.order.address, 'شارع الجمهورية، الفيوم'); assert.equal(d.order.notes, 'بدون أكياس');
});
await t('16b. Status updates write history; invalid status rejected', async () => {
  for (const s of ['confirmed', 'preparing', 'out_for_delivery', 'completed']) assert.equal((await adm.call('PATCH', `/api/admin/orders/${orderId}/status`, { status: s })).status, 200);
  assert.equal((await adm.call('PATCH', `/api/admin/orders/${orderId}/status`, { status: 'teleported' })).status, 400);
  const d = (await adm.call('GET', `/api/admin/orders/${orderId}`)).body;
  assert.deepEqual(d.history.map((h: any) => h.status), ['new', 'confirmed', 'preparing', 'out_for_delivery', 'completed']);
  assert.equal(d.history[1].changed_by, 'owner');
});
await t('19d. Cancelling restores stock exactly once; cancelled orders are terminal', async () => {
  const mk = await pub.call('POST', '/api/public/orders', order({ phone: '01155556666', items: [{ product_id: jar, unit: 'half_kg', qty: 4 }] }), { ip: '4.4.4.4' });
  const id = (raw.prepare('SELECT id FROM orders WHERE order_number=?').get(mk.body.order_number) as any).id;
  const stock = () => (raw.prepare('SELECT stock FROM products WHERE id=?').get(jar) as any).stock;
  const s0 = stock();
  const [a, b] = await Promise.all([1, 2].map(() => adm.call('PATCH', `/api/admin/orders/${id}/status`, { status: 'cancelled' })));
  assert.deepEqual([a.status, b.status].sort(), [200, 200]);
  assert.equal(stock(), s0 + 2, 'restored 4 × 0.5 kg exactly once');
  assert.equal((await adm.call('PATCH', `/api/admin/orders/${id}/status`, { status: 'new' })).status, 409);
  assert.equal(stock(), s0 + 2);
});
await t('Order tracking requires matching phone', async () => {
  assert.equal((await pub.call('GET', `/api/public/orders/${orderNo}?phone=01009999999`)).status, 404);
  const ok = await pub.call('GET', `/api/public/orders/${orderNo}?phone=01001112223`);
  assert.equal(ok.status, 200); assert.equal(ok.body.order.status, 'completed'); assert.equal(ok.body.history.length, 5);
});

/* ---------- 18/19. Stats ---------- */
await t('18. Dashboard statistics match raw database records', async () => {
  const s = (await adm.call('GET', '/api/admin/stats')).body;
  const q = (sql: string) => (raw.prepare(sql).get() as any).n;
  assert.equal(s.totals.total_orders, q('SELECT COUNT(*) n FROM orders'));
  assert.equal(s.totals.cancelled_orders, q("SELECT COUNT(*) n FROM orders WHERE status='cancelled'"));
  assert.equal(s.totals.completed_orders, q("SELECT COUNT(*) n FROM orders WHERE status='completed'"));
  assert.equal(s.totals.new_orders, q("SELECT COUNT(*) n FROM orders WHERE status='new'"));
  assert.equal(s.totals.total_sales, q("SELECT SUM(total) n FROM orders WHERE status!='cancelled'"));
  assert.equal(s.totals.customers, q('SELECT COUNT(*) n FROM customers'));
  assert.equal(s.totals.products, q('SELECT COUNT(*) n FROM products'));
  assert.equal(s.totals.today_orders, s.totals.total_orders, 'all test orders were created today');
  assert.equal(s.daily.length, 30); assert.equal(s.daily.reduce((a: number, d: any) => a + d.orders, 0), s.totals.total_orders);
  assert.ok(s.top_products.length > 0 && s.top_categories.length > 0 && s.latest_orders.length > 0 && s.monthly.length === 1);
  assert.ok(s.totals.out_of_stock >= 0);
});
await t('Customers list with order counts and spend', async () => {
  const c = (await adm.call('GET', '/api/admin/customers?q=0100111')).body;
  assert.equal(c.total, 1); assert.equal(c.items[0].orders_count, 2); assert.ok(c.items[0].total_spent > 0);
});

/* ---------- 12. Image storage ---------- */
await t('12a. Upload without Cloudflare Images configured → 501 with guidance (external URL fallback available)', async () => {
  const fd = new FormData(); fd.append('file', new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], 'a.jpg', { type: 'image/jpeg' }));
  assert.equal((await adm.call('POST', '/api/admin/upload', fd)).status, 501);
  assert.equal((await adm.call('GET', '/api/admin/upload-status')).body.configured, false);
});
await t('12b. Upload with configured adapter (mocked Cloudflare API): validates type, returns delivery URL, never leaks token', async () => {
  const { env: env2 } = makeEnv(':memory:', { CF_ACCOUNT_ID: 'acc123', CF_IMAGES_TOKEN: 'secret-token-xyz' });
  const a2 = client(env2);
  await a2.call('POST', '/api/admin/setup', { setup_token: 'test-setup-token-123', username: 'owner', password: PW });
  await a2.call('POST', '/api/admin/login', { username: 'owner', password: PW });
  const calls: any[] = []; const realFetch = globalThis.fetch;
  globalThis.fetch = (async (u: any, init: any) => { calls.push({ u: String(u), auth: init?.headers?.Authorization, method: init?.method });
    return new Response(JSON.stringify({ success: true, result: { id: 'img-1', variants: ['https://imagedelivery.net/HASH/img-1/thumb', 'https://imagedelivery.net/HASH/img-1/public'] } }), { status: 200 }); }) as any;
  try {
    const good = new FormData(); good.append('file', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])], 'x.png', { type: 'image/png' }));
    const r = await a2.call('POST', '/api/admin/upload', good);
    assert.equal(r.status, 201); assert.equal(r.body.url, 'https://imagedelivery.net/HASH/img-1/public'); assert.equal(r.body.ref, 'img-1');
    assert.ok(calls[0].u.includes('/accounts/acc123/images/v1')); assert.equal(calls[0].auth, 'Bearer secret-token-xyz');
    assert.ok(!JSON.stringify(r.body).includes('secret-token'));
    const evil = new FormData(); evil.append('file', new File(['<script>alert(1)</script>'], 'x.png', { type: 'image/png' }));
    assert.equal((await a2.call('POST', '/api/admin/upload', evil)).status, 415);
    // replacing a product image deletes the old Cloudflare image (best effort)
    const pr = await a2.call('POST', '/api/admin/products', P({ image_url: 'https://imagedelivery.net/HASH/old/public', image_ref: 'old' }));
    await a2.call('PUT', `/api/admin/products/${pr.body.id}`, P({ image_url: 'https://imagedelivery.net/HASH/img-1/public', image_ref: 'img-1' }));
    assert.ok(calls.some((c) => c.method === 'DELETE' && c.u.endsWith('/images/v1/old')));
  } finally { globalThis.fetch = realFetch; }
});

/* ---------- 17. WhatsApp link helpers ---------- */
await t('17. Phone normalization and WhatsApp number format', async () => {
  assert.equal(normalizePhone('+20 100 111 2223'), '01001112223'); assert.equal(normalizePhone('1001112223'), '01001112223');
  assert.equal(normalizePhone('٠١٠٠١١١٢٢٢٣'), '01001112223'); assert.equal(normalizePhone('0840123456'), '0840123456'); assert.equal(normalizePhone('12345'), null);
  assert.equal(waNumber('01001112223'), '201001112223'); assert.equal(normalizeArabic('إِبراهيم أحمد ة'), 'ابراهيم احمد ه');
});

/* ---------- 22. Persistence ---------- */
await t('22. Data persists after closing and re-opening the SQLite file', async () => {
  raw.close();
  const re = makeEnv(dbFile);
  const n = (re.raw.prepare('SELECT COUNT(*) n FROM products').get() as any).n, o = (re.raw.prepare('SELECT COUNT(*) n FROM orders').get() as any).n;
  assert.ok(n >= 58 && o >= 4); re.raw.close();
});

/* ---------- static assets (filled by frontend step) ---------- */
await t('Static: storefront, admin and fallback images are served; /admin redirects', async () => {
  const { env: e3 } = makeEnv(':memory:'); const c = client(e3);
  for (const p of ['/', '/admin/', '/app.js', '/style.css', '/admin/admin.js', '/admin/admin.css', '/img/hero-fallback.svg', '/img/placeholder.svg']) assert.equal((await c.call('GET', p)).status, 200, p);
  assert.equal((await c.call('GET', '/admin')).status, 301);
  assert.equal((await c.call('GET', '/api/nope')).status, 404);
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.rmSync(dbFile, { force: true });
process.exit(failed.length ? 1 : 0);
