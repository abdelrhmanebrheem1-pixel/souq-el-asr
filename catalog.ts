import { HttpError, normalizePhone, normalizeArabic, parseJsonSafe, round2, round3, str, latinDigits } from './util.ts';
import { UNITS, MAX_QTY, isMultiple, unitLabel } from './units.ts';

/* ---------------- settings ---------------- */
export async function getSettings(env: Env): Promise<Record<string, string>> {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const out: Record<string, string> = {};
  for (const r of results) out[r.key] = r.value;
  return out;
}

/* ---------------- products ---------------- */
const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;
/** Effective unit price = lowest of regular price, sale price, and any currently-active offer price. */
export const EFF = `MIN(p.price, COALESCE(p.sale_price, p.price), COALESCE((
  SELECT MIN(op.offer_price) FROM offer_products op JOIN offers o ON o.id = op.offer_id
  WHERE op.product_id = p.id AND o.is_active = 1
    AND (o.starts_at IS NULL OR o.starts_at <= ${NOW})
    AND (o.ends_at IS NULL OR o.ends_at > ${NOW})), p.price))`;
export const PRODUCT_SELECT = `SELECT p.*, c.name_ar AS category_name, c.slug AS category_slug, ${EFF} AS eff_price
  FROM products p LEFT JOIN categories c ON c.id = p.category_id`;

export interface AltUnit { unit: string; price: number; sale_price: number | null; factor: number }
type Row = Record<string, any>;

export function shapeProduct(r: Row, admin = false): Row {
  const alt = parseJsonSafe<AltUnit[]>(r.alt_units, []).filter((a) => UNITS[a.unit]);
  const available = !!r.is_active && !!r.is_available && (!r.track_stock || r.stock >= r.min_qty);
  const out: Row = {
    id: r.id, category_id: r.category_id, category_name: r.category_name, category_slug: r.category_slug,
    name_ar: r.name_ar, name_en: r.name_en, description: r.description, image_url: r.image_url,
    price: r.price, sale_price: r.sale_price, eff_price: r.eff_price, on_sale: r.eff_price < r.price,
    unit: r.unit, unit_label: unitLabel(r.unit), min_qty: r.min_qty, qty_step: r.qty_step,
    alt_units: alt.map((a) => ({ ...a, label: unitLabel(a.unit), step: UNITS[a.unit].step, min: UNITS[a.unit].min })),
    available, is_featured: r.is_featured, is_bestseller: r.is_bestseller, created_at: r.created_at,
  };
  if (admin) Object.assign(out, {
    stock: r.stock, track_stock: r.track_stock, is_active: r.is_active, is_available: r.is_available,
    image_ref: r.image_ref, updated_at: r.updated_at,
  });
  return out;
}

/* ---------------- quote / pricing (server-authoritative) ---------------- */
export interface CartInput { product_id: number; unit?: string; qty: number }
export interface QuoteLine {
  product_id: number; unit: string; unit_label: string; qty: number; name: string; image_url: string | null;
  unit_price: number; line_total: number; stock_deduct: number; track_stock: number; error?: string;
}
export interface Quote {
  lines: QuoteLine[]; subtotal: number; delivery_fee: number; total: number;
  min_order: number; free_delivery_over: number; ok: boolean; errors: string[];
}

export function parseCart(raw: unknown): CartInput[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new HttpError(400, 'السلة فارغة');
  if (raw.length > 100) throw new HttpError(400, 'عدد المنتجات في السلة كبير جداً');
  return raw.map((x: any) => ({
    product_id: Math.trunc(Number(x?.product_id)),
    unit: typeof x?.unit === 'string' ? x.unit : undefined,
    qty: Number(x?.qty),
  }));
}

export function deliveryFor(settings: Record<string, string>, area: string, subtotal: number): number {
  const areas = parseJsonSafe<{ name: string; fee: number }[]>(settings.delivery_areas, []);
  const hit = area ? areas.find((a) => a.name === area) : undefined;
  const base = hit ? Number(hit.fee) : Number(settings.delivery_fee || 0);
  const free = Number(settings.free_delivery_over || 0);
  if (free > 0 && subtotal >= free) return 0;
  return round2(Math.max(0, base || 0));
}

export async function buildQuote(env: Env, items: CartInput[], area: string, settings?: Record<string, string>): Promise<Quote> {
  settings ??= await getSettings(env);
  const ids = [...new Set(items.map((i) => i.product_id).filter((n) => Number.isInteger(n) && n > 0))];
  const rows: Row[] = [];
  if (ids.length) {
    const ph = ids.map(() => '?').join(',');
    const { results } = await env.DB.prepare(`${PRODUCT_SELECT} WHERE p.id IN (${ph})`).bind(...ids).all<Row>();
    rows.push(...results);
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  const needByProduct = new Map<number, number>();
  const lines: QuoteLine[] = [];
  const errors: string[] = [];

  for (const it of items) {
    const p = byId.get(it.product_id);
    const base = { product_id: it.product_id, unit: it.unit || '', unit_label: '', qty: it.qty, name: '', image_url: null as string | null, unit_price: 0, line_total: 0, stock_deduct: 0, track_stock: 0 };
    const fail = (msg: string, name = ''): void => { lines.push({ ...base, name, error: msg }); errors.push(name ? `${name}: ${msg}` : msg); };
    if (!p || !p.is_active) { fail('المنتج غير متاح'); continue; }
    const name: string = p.name_ar;
    if (!p.is_available) { fail('غير متوفر حالياً', name); continue; }
    const unit = it.unit || p.unit;
    let price = p.eff_price as number, factor = 1, step = p.qty_step as number, min = p.min_qty as number;
    if (unit !== p.unit) {
      const alt = parseJsonSafe<AltUnit[]>(p.alt_units, []).find((a) => a.unit === unit && UNITS[a.unit]);
      if (!alt) { fail('وحدة البيع غير صالحة', name); continue; }
      price = alt.sale_price != null && alt.sale_price < alt.price ? alt.sale_price : alt.price;
      factor = alt.factor; step = UNITS[unit].step; min = UNITS[unit].min;
    }
    const qty = it.qty;
    if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_QTY) { fail('كمية غير صالحة', name); continue; }
    if (qty < min - 1e-9) { fail(`الحد الأدنى ${min} ${unitLabel(unit)}`, name); continue; }
    if (!isMultiple(qty, step)) { fail(`الكمية يجب أن تكون من مضاعفات ${step}`, name); continue; }
    const deduct = p.track_stock ? round3(qty * factor) : 0;
    if (p.track_stock) needByProduct.set(p.id, round3((needByProduct.get(p.id) || 0) + deduct));
    lines.push({ ...base, unit, unit_label: unitLabel(unit), qty: round3(qty), name, image_url: p.image_url, unit_price: round2(price), line_total: round2(price * qty), stock_deduct: deduct, track_stock: p.track_stock });
  }
  for (const [pid, need] of needByProduct) {
    const p = byId.get(pid)!;
    if (need > p.stock + 1e-9) {
      const msg = p.stock > 0 ? `المتاح فقط ${p.stock} ${unitLabel(p.unit)}` : 'نفذت الكمية';
      errors.push(`${p.name_ar}: ${msg}`);
      for (const l of lines) if (l.product_id === pid && !l.error) l.error = msg;
    }
  }
  const subtotal = round2(lines.filter((l) => !l.error).reduce((s, l) => s + l.line_total, 0));
  const delivery_fee = subtotal > 0 ? deliveryFor(settings, area, subtotal) : 0;
  const min_order = Number(settings.min_order || 0);
  if (min_order > 0 && subtotal < min_order && !errors.length) errors.push(`الحد الأدنى للطلب ${min_order} جنيه`);
  return {
    lines, subtotal, delivery_fee, total: round2(subtotal + delivery_fee), min_order,
    free_delivery_over: Number(settings.free_delivery_over || 0), ok: errors.length === 0, errors,
  };
}

/* ---------------- order creation ---------------- */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function orderNumber(): string {
  const d = new Date(Date.now() + 2 * 3600_000);
  const ymd = `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const r = crypto.getRandomValues(new Uint8Array(5));
  return `SA-${ymd}-${[...r].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('')}`;
}

export async function createOrder(env: Env, body: Record<string, unknown>): Promise<{ order_number: string; total: number; quote: Quote }> {
  const settings = await getSettings(env);
  const cart = parseCart(body.items);
  const name = str(body.customer_name, 'اسم العميل', { required: true, max: 100 });
  const phone = normalizePhone(str(body.phone, 'رقم الهاتف', { required: true, max: 30 }));
  if (!phone) throw new HttpError(400, 'رقم الهاتف غير صحيح');
  const phone2raw = str(body.phone2, 'رقم هاتف إضافي', { max: 30 });
  const phone2 = phone2raw ? normalizePhone(phone2raw) : null;
  if (phone2raw && !phone2) throw new HttpError(400, 'رقم الهاتف الإضافي غير صحيح');
  const address = str(body.address, 'عنوان التوصيل', { required: true, max: 400 });
  const area = str(body.area, 'المنطقة', { max: 100 });
  const notes = str(body.notes, 'ملاحظات', { max: 500 });
  const areas = parseJsonSafe<{ name: string }[]>(settings.delivery_areas, []);
  if (areas.length && !areas.some((a) => a.name === area)) throw new HttpError(400, 'اختر المنطقة من القائمة');
  const methods = parseJsonSafe<{ code: string; label: string; enabled: boolean }[]>(settings.payment_methods, []);
  const pm = methods.find((m) => m.enabled && m.code === body.payment_method);
  if (!pm) throw new HttpError(400, 'طريقة الدفع غير متاحة');

  const quote = await buildQuote(env, cart, area, settings);
  if (!quote.ok) throw new HttpError(409, quote.errors[0] || 'تعذر إتمام الطلب', { errors: quote.errors, lines: quote.lines });

  for (let attempt = 0; attempt < 4; attempt++) {
    const no = orderNumber();
    const stmts: D1PreparedStatement[] = [];
    // Atomic stock decrement. products.stock has CHECK(stock >= 0): if a concurrent order consumed the
    // stock after our read, the UPDATE fails and D1 rolls the whole batch back.
    const deductByProduct = new Map<number, number>();
    for (const l of quote.lines) if (l.stock_deduct > 0) deductByProduct.set(l.product_id, round3((deductByProduct.get(l.product_id) || 0) + l.stock_deduct));
    for (const [pid, d] of deductByProduct) stmts.push(env.DB.prepare('UPDATE products SET stock = ROUND(stock - ?, 3), updated_at = strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\') WHERE id = ? AND track_stock = 1').bind(d, pid));
    stmts.push(env.DB.prepare(
      `INSERT INTO customers (name, phone, phone2, address, area, last_order_at) VALUES (?,?,?,?,?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT(phone) DO UPDATE SET name=excluded.name, phone2=excluded.phone2, address=excluded.address, area=excluded.area, last_order_at=excluded.last_order_at`,
    ).bind(name, phone, phone2, address, area || null));
    stmts.push(env.DB.prepare(
      `INSERT INTO orders (order_number, customer_id, customer_name, phone, phone2, address, area, notes, payment_method, subtotal, delivery_fee, total)
       VALUES (?, (SELECT id FROM customers WHERE phone = ?), ?,?,?,?,?,?,?,?,?,?)`,
    ).bind(no, phone, name, phone, phone2, address, area || null, notes || null, pm.code, quote.subtotal, quote.delivery_fee, quote.total));
    for (const l of quote.lines) {
      stmts.push(env.DB.prepare(
        `INSERT INTO order_items (order_id, product_id, name_ar, unit, unit_label, quantity, unit_price, line_total, stock_deduct)
         VALUES ((SELECT id FROM orders WHERE order_number = ?), ?,?,?,?,?,?,?,?)`,
      ).bind(no, l.product_id, l.name, l.unit, l.unit_label, l.qty, l.unit_price, l.line_total, l.stock_deduct));
    }
    stmts.push(env.DB.prepare(`INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES ((SELECT id FROM orders WHERE order_number = ?), 'new', 'تم إنشاء الطلب', 'customer')`).bind(no));
    try {
      await env.DB.batch(stmts);
      return { order_number: no, total: quote.total, quote };
    } catch (e) {
      const msg = String((e as Error).message || e);
      if (/CHECK constraint failed/i.test(msg) && /stock/i.test(msg)) throw new HttpError(409, 'نفذت كمية أحد المنتجات للتو. راجع سلتك وحاول مرة أخرى.');
      if (/UNIQUE constraint failed: orders\.order_number/i.test(msg)) continue;
      throw e;
    }
  }
  throw new HttpError(500, 'تعذر إنشاء رقم طلب فريد');
}

export const STATUSES = ['new', 'confirmed', 'preparing', 'out_for_delivery', 'completed', 'cancelled'] as const;
export const STATUS_AR: Record<string, string> = {
  new: 'جديد', confirmed: 'تم التأكيد', preparing: 'جاري التجهيز', out_for_delivery: 'خرج للتوصيل', completed: 'مكتمل', cancelled: 'ملغي',
};
export { normalizeArabic, latinDigits };
