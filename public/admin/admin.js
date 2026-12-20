(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const money = (n) => `${nf.format(n || 0)} ج.م`;
const qf = (n) => nf.format(Math.round(n * 1000) / 1000);
const dt = (iso) => iso ? new Date(iso).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const waLink = (p, text = '') => `https://wa.me/${String(p || '').replace(/\D/g, '').replace(/^0/, '20')}${text ? '?text=' + encodeURIComponent(text) : ''}`;
const PH = '/img/placeholder.svg';
let ME = null, UNITS = {}, STATUS = {}, IMG_OK = false;
let orderWatchTimer = null, lastSeenOrderId = null, unseenOrders = 0;
function updateOrdersBadge() {
  const b = document.querySelector('.nav [data-t="orders"]');
  if (!b) return;
  let badge = b.querySelector('.order-notice');
  if (unseenOrders > 0) {
    if (!badge) { badge = document.createElement('span'); badge.className = 'order-notice'; badge.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;margin-inline-start:7px;padding:0 6px;border-radius:20px;background:#dc2626;color:#fff;font-size:12px;font-weight:700'; b.append(badge); }
    badge.textContent = unseenOrders > 99 ? '99+' : String(unseenOrders);
  } else if (badge) badge.remove();
}
function startOrderWatch() {
  if (orderWatchTimer) clearInterval(orderWatchTimer);
  const check = async () => {
    if (!ME) return;
    try {
      const d = await api('/api/admin/orders?limit=1&page=1');
      const newest = d.items && d.items[0];
      if (!newest) { if (lastSeenOrderId === null) lastSeenOrderId = 0; return; }
      const id = Number(newest.id);
      if (lastSeenOrderId === null) { lastSeenOrderId = id; return; }
      if (id > lastSeenOrderId) {
        const added = Math.max(1, id - lastSeenOrderId);
        lastSeenOrderId = id;
        unseenOrders += added;
        updateOrdersBadge();
        toast('🔔 طلب جديد وصل! رقم الطلب: ' + newest.order_number);
        if ('Notification' in window && Notification.permission === 'granted') {
          try { new Notification('طلب جديد - هايبر الطاهرة', { body: 'طلب رقم ' + newest.order_number + ' من ' + newest.customer_name + ' — ' + money(newest.total), tag: 'hyper-order-' + id }); } catch {}
        }
        if (location.hash === '#orders') window.dispatchEvent(new Event('hyper-new-order'));
      }
    } catch {}
  };
  check();
  orderWatchTimer = setInterval(check, 15000);
}


async function api(path, o = {}) {
  const headers = { 'x-requested-with': 'fetch' };
  let body;
  if (o.form) body = o.form; else if (o.body !== undefined) { body = JSON.stringify(o.body); headers['content-type'] = 'application/json'; }
  const r = await fetch(path, { method: o.method || 'GET', headers, body, credentials: 'same-origin' });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && ME && !path.includes('/login')) { ME = null; start(); throw new Error('انتهت الجلسة. سجّل الدخول مرة أخرى.'); }
  if (!r.ok) throw new Error(d.error || 'حدث خطأ');
  return d;
}
function toast(msg, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; $('#toasts').append(t); setTimeout(() => t.remove(), err ? 4500 : 2200); }
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };

function modal(title, html, { onSave, saveLabel = 'حفظ', wide } = {}) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2><div class="mbody">${html}</div><div class="err-box" hidden></div><div class="acts"><button class="btn sec" data-x>إلغاء</button>${onSave ? `<button class="btn" data-ok>${saveLabel}</button>` : ''}</div></div>`;
  document.body.append(bg);
  const close = () => bg.remove();
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  $('[data-x]', bg).onclick = close;
  const box = $('.err-box', bg);
  if (onSave) $('[data-ok]', bg).onclick = async (e) => {
    e.target.disabled = true; box.hidden = true;
    try { await onSave(bg, close); } catch (ex) { box.textContent = ex.message; box.hidden = false; box.scrollIntoView({ block: 'nearest' }); }
    e.target.disabled = false;
  };
  return { el: bg, close };
}
const confirmBox = (msg, fn, label = 'تأكيد الحذف') => modal('تأكيد', `<p>${esc(msg)}</p>`, { onSave: async (_, close) => { await fn(); close(); }, saveLabel: label });

/* ---------- reusable image field (Cloudflare Images upload or external https URL) ---------- */
function imageField(name, label, val = {}) {
  return `<div class="mini"><b style="font-size:.9rem">${esc(label)}</b><div class="imgf" data-img="${name}">
    <img class="pv" src="${esc(val.url || PH)}" alt="معاينة">
    <div class="ctl"><input type="url" placeholder="رابط الصورة https://…" value="${esc(val.url || '')}" dir="ltr" data-url>
    <input type="hidden" data-ref value="${esc(val.ref || '')}">
    <div class="file-controls"><label class="file-pick">اختيار صورة من الجهاز<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" data-file></label><button type="button" class="btn sm sec" data-clear>إزالة</button></div><small class="upload-state" aria-live="polite">JPG أو PNG أو WebP أو GIF — حتى 10 ميجابايت.</small></div></div></div>`;
}
function bindImages(root) {
  $$('.imgf', root).forEach((box) => {
    const pv = $('.pv', box), url = $('[data-url]', box), ref = $('[data-ref]', box);
    pv.onerror = () => { pv.src = PH; };
    url.oninput = () => { pv.src = url.value || PH; ref.value = ''; };
    $('[data-clear]', box).onclick = () => { url.value = ''; ref.value = ''; pv.src = PH; };
    const f = $('[data-file]', box);
    if (f) f.onchange = async () => {
      const file = f.files && f.files[0]; if (!file) return;
      const state = $('.upload-state', box);
      if (state) state.textContent = 'جاري رفع الصورة...';
      pv.style.opacity = .4; f.disabled = true;
      const fd = new FormData(); fd.append('file', file);
      try {
        const r = await api('/api/admin/upload', { method: 'POST', form: fd });
        url.value = r.url; ref.value = r.ref; pv.src = r.url;
        if (state) state.textContent = 'تم رفع الصورة بنجاح. اضغط «حفظ ونشر» لحفظها بالموقع.';
        toast('تم رفع الصورة — اضغط حفظ ونشر');
      } catch (e) {
        if (state) state.textContent = 'تعذر رفع الصورة: ' + e.message;
        toast(e.message || 'فشل رفع الصورة', true);
      } finally { pv.style.opacity = 1; f.disabled = false; f.value = ''; }
    };
  });
}
const readImage = (root, name) => { const b = $(`[data-img="${name}"]`, root); return { url: $('[data-url]', b).value.trim(), ref: $('[data-ref]', b).value.trim() }; };

function pager(el, d, go) {
  if (d.pages <= 1) { el.innerHTML = ''; return; }
  const pg = []; for (let i = 1; i <= d.pages; i++) if (i === 1 || i === d.pages || Math.abs(i - d.page) <= 2) pg.push(i); else if (pg[pg.length - 1] !== '…') pg.push('…');
  el.innerHTML = `<button ${d.page <= 1 ? 'disabled' : ''} data-p="${d.page - 1}">السابق</button>${pg.map((n) => n === '…' ? '<span>…</span>' : `<button class="${n === d.page ? 'on' : ''}" data-p="${n}">${nf.format(n)}</button>`).join('')}<button ${d.page >= d.pages ? 'disabled' : ''} data-p="${d.page + 1}">التالي</button>`;
  el.onclick = (e) => { const b = e.target.closest('[data-p]'); if (b && !b.disabled) go(+b.dataset.p); };
}
const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const statusPill = (s) => `<span class="pill ${s}">${esc(STATUS[s] || s)}</span>`;

/* ---------- login / setup ---------- */
async function start() {
  try { const m = await api('/api/admin/me'); ME = m.user; UNITS = m.units; STATUS = m.statuses; IMG_OK = m.images_configured; return layout(); } catch { /* not logged in */ }
  const st = await fetch('/api/admin/status').then((r) => r.json()).catch(() => ({}));
  const setup = st.needs_setup;
  $('#root').innerHTML = `<div class="login"><h1>لوحة تحكم هايبر الطاهرة 🌿</h1><form class="card" id="lf" style="display:grid;gap:12px">
    <h2 style="margin:0">${setup ? 'إنشاء حساب المدير' : 'تسجيل الدخول'}</h2>
    ${setup ? '<div class="note">أول استخدام: أدخل رمز الإعداد (SETUP_TOKEN) الذي ضبطته كسر في Cloudflare.</div><label class="f">رمز الإعداد<input name="setup_token" type="password" required autocomplete="off" dir="ltr"></label>' : ''}
    <label class="f">اسم المستخدم<input name="username" required autocomplete="username" dir="ltr"></label>
    <label class="f">كلمة المرور${setup ? ' (10 أحرف على الأقل، حروف وأرقام)' : ''}<input name="password" type="password" required autocomplete="${setup ? 'new-password' : 'current-password'}" dir="ltr"></label>
    <div class="err-box" id="le" hidden></div><button class="btn">${setup ? 'إنشاء الحساب' : 'دخول'}</button></form></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); $('#le').hidden = true;
    try {
      if (setup) await api('/api/admin/setup', { method: 'POST', body: f });
      await api('/api/admin/login', { method: 'POST', body: { username: f.username, password: f.password } });
      start();
    } catch (ex) { $('#le').textContent = ex.message; $('#le').hidden = false; }
  };
}

/* ---------- layout ---------- */
const TABS = [['stats', 'الإحصائيات'], ['orders', 'الطلبات'], ['products', 'المنتجات'], ['categories', 'الأقسام'], ['offers', 'العروض والخصومات'], ['customers', 'العملاء'], ['media', 'صور الموقع والبنرات'], ['settings', 'إعدادات المتجر']];
const VIEWS = {};
function layout() {
  $('#root').innerHTML = `<div class="top"><div class="bar"><h1>لوحة تحكم هايبر الطاهرة 🌿</h1><span class="who">${esc(ME.display_name || ME.username)}</span><a class="btn sm sec" href="/" target="_blank" rel="noopener" style="background:transparent;color:#fff;border-color:#9fb59a">المتجر</a><button class="btn sm sec" id="notif" style="background:transparent;color:#fff;border-color:#9fb59a">تفعيل إشعارات الطلبات</button><button class="btn sm sec" id="pw" style="background:transparent;color:#fff;border-color:#9fb59a">كلمة المرور</button><button class="btn sm" id="out" style="background:#0D2F20">خروج</button></div>
    <nav class="nav" aria-label="التنقل">${TABS.map(([k, l]) => `<button data-t="${k}">${l}</button>`).join('')}</nav></div><main id="view"></main>`;
  $('.nav').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) location.hash = '#' + b.dataset.t; };
  $('#out').onclick = guard(async () => { await api('/api/admin/logout', { method: 'POST', body: {} }); ME = null; start(); });
  $('#notif').onclick = async () => {
    if (!('Notification' in window)) { toast('المتصفح لا يدعم إشعارات النظام', true); return; }
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') { toast('تم تفعيل إشعارات الطلبات على هذا الجهاز'); new Notification('هايبر الطاهرة', { body: 'تم تفعيل إشعارات الطلبات بنجاح' }); }
      else toast('لم يتم السماح بالإشعارات. فعّلها من إعدادات المتصفح.', true);
    } catch { toast('تعذر تفعيل الإشعارات على هذا الجهاز', true); }
  };
  $('#pw').onclick = () => modal('تغيير كلمة المرور', `<div class="mini"><label class="f">كلمة المرور الحالية<input type="password" id="p0" autocomplete="current-password"></label><label class="f">كلمة المرور الجديدة (10 أحرف+، حروف وأرقام)<input type="password" id="p1" autocomplete="new-password"></label></div>`, { onSave: async (bg, close) => { await api('/api/admin/change-password', { method: 'POST', body: { current_password: $('#p0', bg).value, new_password: $('#p1', bg).value } }); toast('تم تغيير كلمة المرور'); close(); } });
  window.onhashchange = show; show(); startOrderWatch();
}
function show() {
  const k = (location.hash.slice(1) || 'stats').split('?')[0];
  const key = VIEWS[k] ? k : 'stats';
  if (key === 'orders' && unseenOrders) { unseenOrders = 0; updateOrdersBadge(); }
  $$('.nav button').forEach((b) => b.classList.toggle('on', b.dataset.t === key));
  VIEWS[key]($('#view')).catch((e) => { $('#view').innerHTML = `<div class="err-box">${esc(e.message)}</div>`; });
}

/* ---------- statistics ---------- */
function bars(data, key, fmt) {
  const max = Math.max(1, ...data.map((d) => d[key]));
  return `<div class="bars" role="img" aria-label="رسم بياني">${data.map((d) => `<i style="height:${Math.max(2, (d[key] / max) * 100)}%" title="${d.date}: ${fmt(d[key])}"></i>`).join('')}</div><div class="axis"><span>${data[0].date.slice(5)}</span><span>${data[data.length - 1].date.slice(5)}</span></div>`;
}
VIEWS.stats = async (el) => {
  const s = await api('/api/admin/stats'), t = s.totals;
  const tile = (n, l, c = '') => `<div class="stat ${c}"><b>${typeof n === 'number' ? nf.format(n) : n}</b><span>${l}</span></div>`;
  el.innerHTML = `<div class="stats">${tile(t.total_orders, 'إجمالي الطلبات')}${tile(t.today_orders, 'طلبات اليوم')}${tile(t.new_orders, 'الطلبات الجديدة', 'warn')}${tile(t.completed_orders, 'الطلبات المكتملة')}${tile(money(t.total_sales), 'إجمالي المبيعات (غير الملغاة)')}${tile(t.cancelled_orders, 'الطلبات الملغاة', 'bad')}${tile(t.customers, 'عدد العملاء')}${tile(t.products, 'عدد المنتجات')}${tile(t.out_of_stock, 'منتجات غير متوفرة', 'bad')}</div>
  <div class="two"><div class="card"><h3>الطلبات — آخر 30 يوماً</h3>${bars(s.daily, 'orders', nf.format)}</div><div class="card"><h3>المبيعات — آخر 30 يوماً</h3>${bars(s.daily, 'sales', money)}</div></div>
  <div class="two"><div class="card"><h3>إحصائيات شهرية</h3><div class="tw"><table><thead><tr><th>الشهر</th><th>الطلبات</th><th>المبيعات</th></tr></thead><tbody>${s.monthly.map((m) => `<tr><td>${esc(m.month)}</td><td>${nf.format(m.orders)}</td><td>${money(m.sales)}</td></tr>`).join('') || '<tr><td colspan="3">لا توجد بيانات بعد</td></tr>'}</tbody></table></div></div>
  <div class="card"><h3>أكثر المنتجات طلباً</h3><div class="tw"><table><thead><tr><th>المنتج</th><th>عدد الطلبات</th><th>الكمية</th></tr></thead><tbody>${s.top_products.map((p) => `<tr><td>${esc(p.name)}</td><td>${nf.format(p.orders)}</td><td>${qf(p.qty)}</td></tr>`).join('') || '<tr><td colspan="3">لا توجد بيانات بعد</td></tr>'}</tbody></table></div></div></div>
  <div class="two"><div class="card"><h3>الأقسام الأكثر مبيعاً</h3><div class="tw"><table><thead><tr><th>القسم</th><th>الطلبات</th><th>المبيعات</th></tr></thead><tbody>${s.top_categories.map((c) => `<tr><td>${esc(c.name)}</td><td>${nf.format(c.orders)}</td><td>${money(c.sales)}</td></tr>`).join('') || '<tr><td colspan="3">لا توجد بيانات بعد</td></tr>'}</tbody></table></div></div>
  <div class="card"><h3>آخر الطلبات</h3><div class="tw"><table><tbody>${s.latest_orders.map((o) => `<tr><td><a href="#orders" data-o="${o.id}">${esc(o.order_number)}</a></td><td>${esc(o.customer_name)}</td><td>${money(o.total)}</td><td>${statusPill(o.status)}</td></tr>`).join('') || '<tr><td>لا توجد طلبات بعد</td></tr>'}</tbody></table></div></div></div>`;
  el.onclick = (e) => { const a = e.target.closest('[data-o]'); if (a) { e.preventDefault(); location.hash = '#orders'; setTimeout(() => orderDetail(+a.dataset.o), 100); } };
};

/* ---------- orders ---------- */
let OQ = { page: 1, status: '', q: '', from: '', to: '' };
VIEWS.orders = async (el) => {
  el.innerHTML = `<div class="card"><div class="row"><input id="oq" type="search" placeholder="بحث: رقم الطلب / الاسم / الهاتف" value="${esc(OQ.q)}" style="flex:1;min-width:200px"><select id="os"><option value="">كل الحالات</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${OQ.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select><label class="chk">من <input type="date" id="of" value="${OQ.from}"></label><label class="chk">إلى <input type="date" id="ot" value="${OQ.to}"></label></div></div><div class="card"><div class="tw" id="ol"></div><div class="pager" id="op"></div></div>`;
  const load = guard(async () => {
    const qs = new URLSearchParams({ page: OQ.page, limit: 20 }); for (const k of ['status', 'q', 'from', 'to']) if (OQ[k]) qs.set(k, OQ[k]);
    const d = await api('/api/admin/orders?' + qs);
    $('#ol').innerHTML = `<table class="resp"><thead><tr><th>رقم الطلب</th><th>العميل</th><th>الهاتف</th><th>التاريخ</th><th>المنتجات</th><th>الإجمالي</th><th>الدفع</th><th>الحالة</th><th></th></tr></thead><tbody>${d.items.map((o) => `<tr><td data-label="رقم الطلب"><b>${esc(o.order_number)}</b></td><td data-label="العميل">${esc(o.customer_name)}</td><td data-label="الهاتف" dir="ltr">${esc(o.phone)}</td><td data-label="التاريخ">${dt(o.created_at)}</td><td data-label="المنتجات">${nf.format(o.item_count)}</td><td data-label="الإجمالي">${money(o.total)}</td><td data-label="الدفع">${esc(o.payment_method === 'cod' ? 'عند الاستلام' : o.payment_method)}</td><td data-label="الحالة">${statusPill(o.status)}</td><td><button class="btn sm" data-o="${o.id}">تفاصيل</button> <a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(o.phone, 'مرحباً ' + o.customer_name + '، بخصوص طلبك رقم ' + o.order_number)}">واتساب</a></td></tr>`).join('') || '<tr><td colspan="9">لا توجد طلبات</td></tr>'}</tbody></table>`;
    pager($('#op'), d, (p) => { OQ.page = p; load(); });
  });
  const reset = () => { OQ.page = 1; load(); };
  $('#oq').oninput = debounce((e) => { OQ.q = e.target.value; reset(); });
  $('#os').onchange = (e) => { OQ.status = e.target.value; reset(); };
  $('#of').onchange = (e) => { OQ.from = e.target.value; reset(); };
  $('#ot').onchange = (e) => { OQ.to = e.target.value; reset(); };
  $('#ol').onclick = (e) => { const b = e.target.closest('[data-o]'); if (b) orderDetail(+b.dataset.o, load); };
  load();
  window.addEventListener('hyper-new-order', load);
};
const guardedDetail = guard(async (id, after) => {
  const d = await api('/api/admin/orders/' + id), o = d.order;
  const items = d.items.map((i) => `<tr><td>${esc(i.name_ar)}</td><td>${qf(i.quantity)} ${esc(i.unit_label)}</td><td>${money(i.unit_price)}</td><td>${money(i.line_total)}</td></tr>`).join('');
  const m = modal('طلب ' + o.order_number, `<div class="grid2"><dl class="kv"><dt>العميل</dt><dd>${esc(o.customer_name)}</dd><dt>الهاتف</dt><dd dir="ltr" style="text-align:right">${esc(o.phone)}${o.phone2 ? ' / ' + esc(o.phone2) : ''}</dd><dt>العنوان</dt><dd>${esc(o.address)}${o.area ? ' — ' + esc(o.area) : ''}</dd><dt>ملاحظات</dt><dd>${esc(o.notes || '—')}</dd><dt>التاريخ</dt><dd>${dt(o.created_at)}</dd><dt>الدفع</dt><dd>${esc(o.payment_method === 'cod' ? 'الدفع عند الاستلام' : o.payment_method)}</dd></dl>
    <div><label class="f">حالة الطلب<select id="ns">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label class="f" style="margin-top:8px">ملاحظة (اختياري)<input id="nn" maxlength="300"></label>${o.status === 'cancelled' ? '<div class="note" style="margin-top:8px">الطلب الملغي لا يمكن تغيير حالته.</div>' : ''}</div></div>
    <div class="tw" style="margin-top:12px"><table><thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${items}</tbody><tfoot><tr><td colspan="3">المجموع</td><td>${money(o.subtotal)}</td></tr><tr><td colspan="3">التوصيل</td><td>${money(o.delivery_fee)}</td></tr><tr><td colspan="3"><b>الإجمالي النهائي</b></td><td><b>${money(o.total)}</b></td></tr></tfoot></table></div>
    <h3 style="margin:14px 0 6px">سجل الحالات</h3><ul style="margin:0;padding-inline-start:20px">${d.history.map((h) => `<li>${statusPill(h.status)} ${dt(h.created_at)} ${h.changed_by ? '— ' + esc(h.changed_by) : ''} ${h.note ? '— ' + esc(h.note) : ''}</li>`).join('')}</ul>
    <div class="row noprint" style="margin-top:14px"><a class="btn wa" target="_blank" rel="noopener" href="${waLink(o.phone, 'مرحباً ' + o.customer_name + '، بخصوص طلبك رقم ' + o.order_number)}">مراسلة العميل على واتساب</a><button class="btn sec" id="pr">طباعة الفاتورة</button></div>`,
    { saveLabel: 'تحديث الحالة', onSave: async (bg, close) => {
      const status = $('#ns', bg).value; if (status === o.status) { close(); return; }
      await api(`/api/admin/orders/${id}/status`, { method: 'PATCH', body: { status, note: $('#nn', bg).value } });
      toast('تم تحديث حالة الطلب'); close(); after?.();
    } });
  $('#pr', m.el).onclick = () => invoice(d);
});
const orderDetail = (id, after) => guardedDetail(id, after);
function invoice(d) {
  const o = d.order, s = d.store, w = window.open('', '_blank'); if (!w) { toast('اسمح بالنوافذ المنبثقة للطباعة', true); return; }
  w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>فاتورة ${esc(o.order_number)}</title><style>body{font-family:Tahoma,Arial,sans-serif;max-width:720px;margin:24px auto;padding:0 16px;color:#111}h1{margin:0;color:#14442E}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{border:1px solid #bbb;padding:8px;text-align:right}th{background:#EEF0EC}.r{display:flex;justify-content:space-between;gap:16px}.t{font-size:1.2rem;font-weight:700}</style></head><body>
  <div class="r"><div><h1>${esc(s.store_name)}</h1><div>${esc(s.store_name_en)}</div><div>${esc(s.phone || '')} ${esc(s.address || '')}</div></div><div><b>فاتورة رقم ${esc(o.order_number)}</b><div>${dt(o.created_at)}</div></div></div><hr>
  <p><b>العميل:</b> ${esc(o.customer_name)} — ${esc(o.phone)}<br><b>العنوان:</b> ${esc(o.address)} ${esc(o.area || '')}<br><b>الدفع:</b> ${o.payment_method === 'cod' ? 'الدفع عند الاستلام' : esc(o.payment_method)}</p>
  <table><thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${d.items.map((i) => `<tr><td>${esc(i.name_ar)}</td><td>${qf(i.quantity)} ${esc(i.unit_label)}</td><td>${money(i.unit_price)}</td><td>${money(i.line_total)}</td></tr>`).join('')}</tbody></table>
  <div class="r"><span>المجموع</span><span>${money(o.subtotal)}</span></div><div class="r"><span>التوصيل</span><span>${money(o.delivery_fee)}</span></div><div class="r t"><span>الإجمالي</span><span>${money(o.total)}</span></div><p style="text-align:center;margin-top:32px">شكراً لتعاملكم مع ${esc(s.store_name)}</p></body></html>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
}

/* ---------- products ---------- */
let PQ = { page: 1, q: '', category: '', status: '', sort: 'newest' };
let CATS = [];
const loadCats = async () => { CATS = (await api('/api/admin/categories')).items; };
VIEWS.products = async (el) => {
  await loadCats();
  el.innerHTML = `<div class="card"><div class="row sp"><div class="row" style="flex:1"><input id="pq" type="search" placeholder="بحث عن منتج" value="${esc(PQ.q)}" style="flex:1;min-width:180px"><select id="pc"><option value="">كل الأقسام</option>${CATS.map((c) => `<option value="${c.id}" ${String(c.id) === PQ.category ? 'selected' : ''}>${esc(c.name_ar)}</option>`).join('')}</select><select id="ps"><option value="">كل الحالات</option><option value="active" ${PQ.status === 'active' ? 'selected' : ''}>مفعّل</option><option value="inactive" ${PQ.status === 'inactive' ? 'selected' : ''}>غير مفعّل</option><option value="out" ${PQ.status === 'out' ? 'selected' : ''}>غير متوفر</option></select><select id="po">${[['newest', 'الأحدث'], ['name', 'الاسم'], ['price_asc', 'السعر ↑'], ['price_desc', 'السعر ↓']].map(([v, l]) => `<option value="${v}" ${PQ.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div><button class="btn" id="padd">+ إضافة منتج</button></div></div><div class="card"><div class="tw" id="pl"></div><div class="pager" id="pp"></div></div>`;
  const load = guard(async () => {
    const qs = new URLSearchParams({ page: PQ.page, limit: 20, sort: PQ.sort }); for (const k of ['q', 'category', 'status']) if (PQ[k]) qs.set(k, PQ[k]);
    const d = await api('/api/admin/products?' + qs);
    $('#pl').innerHTML = `<table class="resp"><thead><tr><th>الصورة</th><th>المنتج</th><th>القسم</th><th>السعر</th><th>سعر الخصم</th><th>الوحدة</th><th>المخزون</th><th>الحالة</th><th>الإجراءات</th></tr></thead><tbody>${d.items.map((p) => `<tr><td data-label="الصورة"><img class="th" src="${esc(p.image_url || PH)}" alt="" loading="lazy" data-fb></td><td data-label="المنتج"><b>${esc(p.name_ar)}</b>${p.is_featured ? ' ⭐' : ''}${p.is_bestseller ? ' 🔥' : ''}</td><td data-label="القسم">${esc(p.category_name || '—')}</td><td data-label="السعر">${money(p.price)}</td><td data-label="سعر الخصم">${p.sale_price != null ? money(p.sale_price) : '—'}${p.on_sale && p.sale_price == null ? ' <small>(عرض)</small>' : ''}</td><td data-label="الوحدة">${esc(p.unit_label)}</td><td data-label="المخزون">${p.track_stock ? qf(p.stock) : 'غير محدود'}</td><td data-label="الحالة">${p.is_active ? (p.available ? '<span class="pill completed">مفعّل</span>' : '<span class="pill preparing">غير متوفر</span>') : '<span class="pill off">معطّل</span>'}</td><td><button class="btn sm" data-e="${p.id}">تعديل</button> <button class="btn sm sec" data-t="${p.id}" data-a="${p.is_active}">${p.is_active ? 'تعطيل' : 'تفعيل'}</button> <button class="btn sm danger" data-d="${p.id}" data-n="${esc(p.name_ar)}">حذف</button></td></tr>`).join('') || '<tr><td colspan="9">لا توجد منتجات</td></tr>'}</tbody></table><p style="color:var(--muted)">إجمالي: ${nf.format(d.total)} منتج</p>`;
    $$('#pl img[data-fb]').forEach((i) => { i.onerror = () => { i.src = PH; }; });
    pager($('#pp'), d, (p) => { PQ.page = p; load(); });
  });
  const reset = () => { PQ.page = 1; load(); };
  $('#pq').oninput = debounce((e) => { PQ.q = e.target.value; reset(); });
  $('#pc').onchange = (e) => { PQ.category = e.target.value; reset(); };
  $('#ps').onchange = (e) => { PQ.status = e.target.value; reset(); };
  $('#po').onchange = (e) => { PQ.sort = e.target.value; reset(); };
  $('#padd').onclick = () => productForm(null, load);
  $('#pl').onclick = guard(async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.e) productForm(+b.dataset.e, load);
    if (b.dataset.t) { await api(`/api/admin/products/${b.dataset.t}/quick`, { method: 'PATCH', body: { is_active: b.dataset.a === '1' ? 0 : 1 } }); toast('تم التحديث'); load(); }
    if (b.dataset.d) confirmBox(`هل تريد حذف المنتج "${b.dataset.n}" نهائياً؟ الطلبات السابقة ستحتفظ ببياناتها.`, async () => { await api('/api/admin/products/' + b.dataset.d, { method: 'DELETE' }); toast('تم حذف المنتج'); load(); });
  });
  load();
};
async function productForm(id, after) {
  const p = id ? (await api('/api/admin/products/' + id)).product : { category_id: CATS[0]?.id, unit: 'kg', price: '', sale_price: '', stock: 0, track_stock: 1, is_active: 1, is_available: 1, alt_units: [], images: [] };
  const uopts = (sel) => Object.entries(UNITS).map(([k, u]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${u.label}</option>`).join('');
  const altRow = (a = {}) => `<div class="alt-row"><select data-au>${uopts(a.unit || 'half_kg')}</select><input data-ap type="number" step="0.01" min="0" placeholder="السعر" value="${a.price ?? ''}"><input data-af type="number" step="0.001" min="0.001" placeholder="معامل المخزون" title="كم وحدة أساسية تستهلكها هذه الوحدة" value="${a.factor ?? 1}"><button type="button" class="btn sm danger" data-rmalt>×</button></div>`;
  const extra = (u = {}) => imageField('x' + Math.random().toString(36).slice(2, 7), 'صورة إضافية', u);
  const m = modal(id ? 'تعديل منتج' : 'إضافة منتج', `<div class="mini">
    <div class="grid2"><label class="f">اسم المنتج (عربي) *<input id="f_name" maxlength="150" value="${esc(p.name_ar)}"></label><label class="f">الاسم الإنجليزي (اختياري)<input id="f_en" dir="ltr" maxlength="150" value="${esc(p.name_en)}"></label></div>
    <label class="f">الوصف<textarea id="f_desc" rows="3" maxlength="3000">${esc(p.description)}</textarea></label>
    <div class="grid2"><label class="f">القسم *<select id="f_cat">${CATS.map((c) => `<option value="${c.id}" ${c.id === p.category_id ? 'selected' : ''}>${esc(c.name_ar)}</option>`).join('')}</select></label><label class="f">وحدة البيع *<select id="f_unit">${uopts(p.unit)}</select></label></div>
    <div class="grid3"><label class="f">السعر (ج.م) *<input id="f_price" type="number" step="0.01" min="0" value="${p.price}"></label><label class="f">سعر الخصم<input id="f_sale" type="number" step="0.01" min="0" value="${p.sale_price ?? ''}"></label><label class="f">المخزون (بالوحدة الأساسية)<input id="f_stock" type="number" step="0.001" min="0" value="${p.stock ?? 0}"></label></div>
    <div class="grid2"><label class="f">أقل كمية للطلب<input id="f_min" type="number" step="0.001" min="0.001" value="${p.min_qty ?? UNITS[p.unit].min}"></label><label class="f">خطوة الزيادة (مثلاً 0.25 كجم)<input id="f_step" type="number" step="0.001" min="0.001" value="${p.qty_step ?? UNITS[p.unit].step}"></label></div>
    <div><b style="font-size:.9rem">وحدات بيع إضافية (اختياري — مثال: السمن بالكيلو أو بالعبوة)</b><div id="alts">${(p.alt_units || []).map(altRow).join('')}</div><button type="button" class="btn sm sec" id="addalt">+ وحدة إضافية</button></div>
    ${imageField('main', 'الصورة الرئيسية', { url: p.image_url, ref: p.image_ref })}
    <div><div id="extras" class="mini">${(p.images || []).map(extra).join('')}</div><button type="button" class="btn sm sec" id="addimg" style="margin-top:8px">+ صورة إضافية</button></div>
    <div class="row"><label class="chk"><input type="checkbox" id="f_active" ${p.is_active ? 'checked' : ''}> مفعّل (ظاهر في المتجر)</label><label class="chk"><input type="checkbox" id="f_avail" ${p.is_available ? 'checked' : ''}> متاح للطلب</label><label class="chk"><input type="checkbox" id="f_track" ${p.track_stock ? 'checked' : ''}> تتبّع المخزون</label><label class="chk"><input type="checkbox" id="f_feat" ${p.is_featured ? 'checked' : ''}> منتج مميز</label><label class="chk"><input type="checkbox" id="f_best" ${p.is_bestseller ? 'checked' : ''}> الأكثر مبيعاً</label></div></div>`,
    { onSave: async (bg, close) => {
      const alts = $$('.alt-row', bg).map((r) => ({ unit: $('[data-au]', r).value, price: $('[data-ap]', r).value, factor: $('[data-af]', r).value || 1 }));
      const main = readImage(bg, 'main');
      const images = $$('#extras .imgf', bg).map((b) => readImage(bg, b.dataset.img)).filter((i) => i.url);
      const body = { name_ar: $('#f_name', bg).value, name_en: $('#f_en', bg).value, description: $('#f_desc', bg).value, category_id: $('#f_cat', bg).value, unit: $('#f_unit', bg).value,
        price: $('#f_price', bg).value, sale_price: $('#f_sale', bg).value, stock: $('#f_stock', bg).value, min_qty: $('#f_min', bg).value, qty_step: $('#f_step', bg).value, alt_units: alts,
        image_url: main.url, image_ref: main.ref, images, is_active: $('#f_active', bg).checked, is_available: $('#f_avail', bg).checked, track_stock: $('#f_track', bg).checked, is_featured: $('#f_feat', bg).checked, is_bestseller: $('#f_best', bg).checked };
      await api(id ? '/api/admin/products/' + id : '/api/admin/products', { method: id ? 'PUT' : 'POST', body });
      toast(id ? 'تم حفظ التعديلات' : 'تمت إضافة المنتج'); close(); after?.();
    } });
  bindImages(m.el);
  $('#f_unit', m.el).onchange = (e) => { $('#f_min', m.el).value = UNITS[e.target.value].min; $('#f_step', m.el).value = UNITS[e.target.value].step; };
  $('#addalt', m.el).onclick = () => $('#alts', m.el).insertAdjacentHTML('beforeend', altRow());
  $('#alts', m.el).onclick = (e) => { if (e.target.dataset.rmalt !== undefined) e.target.closest('.alt-row').remove(); };
  $('#addimg', m.el).onclick = () => { $('#extras', m.el).insertAdjacentHTML('beforeend', extra()); bindImages($('#extras', m.el).lastElementChild); };
}

/* ---------- categories ---------- */
VIEWS.categories = async (el) => {
  el.innerHTML = `<div class="card"><div class="row sp"><h3 style="margin:0">الأقسام</h3><button class="btn" id="ca">+ إضافة قسم</button></div></div><div class="card"><div class="tw" id="cl"></div></div>`;
  const load = guard(async () => {
    CATS = (await api('/api/admin/categories')).items;
    $('#cl').innerHTML = `<table class="resp"><thead><tr><th>الترتيب</th><th>الصورة</th><th>القسم</th><th>المنتجات</th><th>الحالة</th><th>الإجراءات</th></tr></thead><tbody>${CATS.map((c, i) => `<tr><td data-label="الترتيب"><button class="btn sm sec" data-up="${i}" ${i ? '' : 'disabled'} aria-label="أعلى">▲</button> <button class="btn sm sec" data-dn="${i}" ${i < CATS.length - 1 ? '' : 'disabled'} aria-label="أسفل">▼</button></td><td data-label="الصورة"><img class="th" src="${esc(c.image_url || PH)}" alt="" data-fb></td><td data-label="القسم"><b>${esc(c.name_ar)}</b><br><small>${esc(c.name_en || '')}</small></td><td data-label="المنتجات">${nf.format(c.product_count)}</td><td data-label="الحالة">${c.is_active ? '<span class="pill completed">مفعّل</span>' : '<span class="pill off">معطّل</span>'}</td><td><button class="btn sm" data-e="${c.id}">تعديل</button> <button class="btn sm danger" data-d="${c.id}" data-n="${esc(c.name_ar)}">حذف</button></td></tr>`).join('')}</tbody></table>`;
    $$('#cl img[data-fb]').forEach((i) => { i.onerror = () => { i.src = PH; }; });
  });
  const form = (c) => { const x = c || { is_active: 1 };
    const m = modal(c ? 'تعديل قسم' : 'إضافة قسم', `<div class="mini"><div class="grid2"><label class="f">الاسم (عربي) *<input id="c_ar" maxlength="100" value="${esc(x.name_ar)}"></label><label class="f">الاسم الإنجليزي<input id="c_en" dir="ltr" maxlength="100" value="${esc(x.name_en)}"></label></div><label class="f">وصف قصير<input id="c_d" maxlength="500" value="${esc(x.description)}"></label>${imageField('c', 'صورة القسم', { url: x.image_url, ref: x.image_ref })}<label class="chk"><input type="checkbox" id="c_a" ${x.is_active ? 'checked' : ''}> مفعّل (ظاهر في المتجر)</label></div>`, {
      onSave: async (bg, close) => { const im = readImage(bg, 'c');
        await api(c ? '/api/admin/categories/' + c.id : '/api/admin/categories', { method: c ? 'PUT' : 'POST', body: { name_ar: $('#c_ar', bg).value, name_en: $('#c_en', bg).value, description: $('#c_d', bg).value, image_url: im.url, image_ref: im.ref, is_active: $('#c_a', bg).checked } });
        toast('تم الحفظ'); close(); load(); } });
    bindImages(m.el); };
  $('#ca').onclick = () => form(null);
  $('#cl').onclick = guard(async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const mv = async (i, j) => { const ids = CATS.map((c) => c.id); [ids[i], ids[j]] = [ids[j], ids[i]]; await api('/api/admin/categories/reorder', { method: 'POST', body: { ids } }); load(); };
    if (b.dataset.up) mv(+b.dataset.up, +b.dataset.up - 1);
    if (b.dataset.dn) mv(+b.dataset.dn, +b.dataset.dn + 1);
    if (b.dataset.e) form(CATS.find((c) => c.id === +b.dataset.e));
    if (b.dataset.d) confirmBox(`حذف القسم "${b.dataset.n}"؟`, async () => { await api('/api/admin/categories/' + b.dataset.d, { method: 'DELETE' }); toast('تم حذف القسم'); load(); });
  });
  load();
};

/* ---------- offers ---------- */
const toLocal = (iso) => { if (!iso) return ''; const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const fromLocal = (v) => v ? new Date(v).toISOString() : '';
VIEWS.offers = async (el) => {
  el.innerHTML = `<div class="card"><div class="row sp"><h3 style="margin:0">العروض والخصومات</h3><button class="btn" id="oa">+ إضافة عرض</button></div><p style="color:var(--muted);margin:6px 0 0">العروض النشطة تظهر تلقائياً في الصفحة الرئيسية، وتنتهي تلقائياً بعد تاريخ الانتهاء.</p></div><div class="card"><div class="tw" id="ofl"></div></div>`;
  const load = guard(async () => {
    const d = await api('/api/admin/offers');
    $('#ofl').innerHTML = `<table class="resp"><thead><tr><th>العرض</th><th>المنتجات</th><th>من</th><th>إلى</th><th>الحالة</th><th>الإجراءات</th></tr></thead><tbody>${d.items.map((o) => `<tr><td data-label="العرض"><b>${esc(o.title)}</b></td><td data-label="المنتجات">${nf.format(o.product_count)}</td><td data-label="من">${o.starts_at ? dt(o.starts_at) : '—'}</td><td data-label="إلى">${o.ends_at ? dt(o.ends_at) : 'مفتوح'}</td><td data-label="الحالة">${o.expired ? '<span class="pill off">منتهي</span>' : o.running ? '<span class="pill completed">يعمل الآن</span>' : '<span class="pill preparing">غير نشط / مجدول</span>'}</td><td><button class="btn sm" data-e="${o.id}">تعديل</button> <button class="btn sm danger" data-d="${o.id}" data-n="${esc(o.title)}">حذف</button></td></tr>`).join('') || '<tr><td colspan="6">لا توجد عروض</td></tr>'}</tbody></table>`;
  });
  const form = guard(async (id) => {
    const d = id ? await api('/api/admin/offers/' + id) : { offer: { is_active: 1 }, products: [] };
    const o = d.offer; let rows = d.products.map((p) => ({ ...p }));
    const m = modal(id ? 'تعديل عرض' : 'إضافة عرض', `<div class="mini"><label class="f">عنوان العرض *<input id="o_t" maxlength="120" value="${esc(o.title)}"></label><label class="f">وصف<input id="o_d" maxlength="500" value="${esc(o.description)}"></label>
      <div class="grid2"><label class="f">يبدأ في<input type="datetime-local" id="o_s" value="${toLocal(o.starts_at)}"></label><label class="f">ينتهي في<input type="datetime-local" id="o_e" value="${toLocal(o.ends_at)}"></label></div>
      ${imageField('o', 'صورة العرض (اختياري)', { url: o.image_url })}<label class="chk"><input type="checkbox" id="o_a" ${o.is_active ? 'checked' : ''}> مفعّل</label>
      <div><b>منتجات العرض</b><input id="o_q" type="search" placeholder="ابحث لإضافة منتج…" style="width:100%;margin:6px 0"><div id="o_res"></div><div id="o_rows"></div></div></div>`,
      { onSave: async (bg, close) => { const im = readImage(bg, 'o');
        if (!rows.length) throw new Error('أضف منتجاً واحداً على الأقل إلى العرض');
        await api(id ? '/api/admin/offers/' + id : '/api/admin/offers', { method: id ? 'PUT' : 'POST', body: { title: $('#o_t', bg).value, description: $('#o_d', bg).value, starts_at: fromLocal($('#o_s', bg).value), ends_at: fromLocal($('#o_e', bg).value), image_url: im.url, is_active: $('#o_a', bg).checked, products: rows.map((r) => ({ product_id: r.product_id, offer_price: r.offer_price })) } });
        toast('تم حفظ العرض'); close(); load(); } });
    bindImages(m.el);
    const draw = () => { $('#o_rows', m.el).innerHTML = rows.map((r, i) => `<div class="row" style="margin:6px 0"><span style="flex:1">${esc(r.name_ar)} <small>(السعر ${money(r.price)})</small></span><input type="number" step="0.01" min="0" data-i="${i}" value="${r.offer_price}" style="width:110px" aria-label="سعر العرض"><button type="button" class="btn sm danger" data-rm="${i}">×</button></div>`).join(''); };
    draw();
    $('#o_rows', m.el).oninput = (e) => { if (e.target.dataset.i) rows[+e.target.dataset.i].offer_price = e.target.value; };
    $('#o_rows', m.el).onclick = (e) => { if (e.target.dataset.rm) { rows.splice(+e.target.dataset.rm, 1); draw(); } };
    $('#o_q', m.el).oninput = debounce(guard(async (e) => { const q = e.target.value.trim(); if (!q) { $('#o_res', m.el).innerHTML = ''; return; }
      const r = await api('/api/admin/products?limit=8&q=' + encodeURIComponent(q));
      $('#o_res', m.el).innerHTML = r.items.map((p) => `<button type="button" class="btn sm sec" style="margin:2px" data-add="${p.id}">${esc(p.name_ar)} — ${money(p.price)}</button>`).join('') || '<small>لا نتائج</small>';
      $('#o_res', m.el).onclick = (ev) => { const b = ev.target.closest('[data-add]'); if (!b) return; const p = r.items.find((x) => x.id === +b.dataset.add); if (rows.some((x) => x.product_id === p.id)) return; rows.push({ product_id: p.id, name_ar: p.name_ar, price: p.price, offer_price: Math.round(p.price * 0.9 * 100) / 100 }); draw(); };
    }));
  });
  $('#oa').onclick = () => form(null);
  $('#ofl').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.e) form(+b.dataset.e); if (b.dataset.d) confirmBox(`حذف العرض "${b.dataset.n}"؟`, guard(async () => { await api('/api/admin/offers/' + b.dataset.d, { method: 'DELETE' }); toast('تم حذف العرض'); load(); })); };
  load();
};

/* ---------- customers ---------- */
let CQ = { page: 1, q: '' };
VIEWS.customers = async (el) => {
  el.innerHTML = `<div class="card"><input id="cq" type="search" placeholder="بحث بالاسم أو الهاتف" value="${esc(CQ.q)}" style="width:100%"></div><div class="card"><div class="tw" id="cul"></div><div class="pager" id="cup"></div></div>`;
  const load = guard(async () => {
    const d = await api(`/api/admin/customers?page=${CQ.page}&q=${encodeURIComponent(CQ.q)}`);
    $('#cul').innerHTML = `<table class="resp"><thead><tr><th>العميل</th><th>الهاتف</th><th>المنطقة</th><th>الطلبات</th><th>إجمالي الشراء</th><th>آخر طلب</th><th></th></tr></thead><tbody>${d.items.map((c) => `<tr><td data-label="العميل"><b>${esc(c.name)}</b></td><td data-label="الهاتف" dir="ltr">${esc(c.phone)}</td><td data-label="المنطقة">${esc(c.area || '—')}</td><td data-label="الطلبات">${nf.format(c.orders_count)}</td><td data-label="إجمالي الشراء">${money(c.total_spent)}</td><td data-label="آخر طلب">${dt(c.last_order_at)}</td><td><a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(c.phone, 'مرحباً ' + c.name)}">واتساب</a></td></tr>`).join('') || '<tr><td colspan="7">لا يوجد عملاء بعد</td></tr>'}</tbody></table><p style="color:var(--muted)">إجمالي العملاء: ${nf.format(d.total)}</p>`;
    pager($('#cup'), d, (p) => { CQ.page = p; load(); });
  });
  $('#cq').oninput = debounce((e) => { CQ = { page: 1, q: e.target.value }; load(); });
  load();
};

/* ---------- media: hero, logo, banners ---------- */
VIEWS.media = async (el) => {
  const { settings: s } = await api('/api/admin/settings');
  let banners = []; try { banners = JSON.parse(s.banners || '[]'); } catch {}
  const bn = (b = {}) => `<div class="card" style="background:#FAFBF8;margin:8px 0">${imageField('b' + Math.random().toString(36).slice(2, 7), 'صورة البانر', { url: b.image_url })}<div class="grid2" style="margin-top:8px"><label class="f">عنوان البانر<input data-bt maxlength="120" value="${esc(b.title)}"></label><label class="f">رابط عند الضغط (اختياري)<input data-bl dir="ltr" maxlength="300" value="${esc(b.link)}" placeholder="#/shop?on_sale=1"></label></div><button class="btn sm danger" data-rmb style="margin-top:8px">حذف البانر</button></div>`;
  el.innerHTML = `${IMG_OK ? '' : '<div class="note">رفع الملفات يتطلب ضبط Cloudflare Images (CF_ACCOUNT_ID و CF_IMAGES_TOKEN). حتى ذلك الحين يمكنك استخدام روابط https لصور مستضافة خارجياً.</div>'}
  <div class="card"><h3>صورة الصفحة الرئيسية (Hero)</h3><div class="grid2">${imageField('hero', 'صورة الكمبيوتر والتابلت', { url: s.hero_image_url })}${imageField('heromobile', 'صورة الموبايل (اختياري)', { url: s.hero_image_mobile_url })}</div>
    <div class="grid2" style="margin-top:10px"><label class="f">العنوان الرئيسي<input id="h_t" maxlength="150" value="${esc(s.hero_title)}"></label><label class="f">النص الفرعي<input id="h_s" maxlength="300" value="${esc(s.hero_subtitle)}"></label></div>
    <p style="color:var(--muted)">إذا تُركت الصورة فارغة تظهر الصورة الاحتياطية: <code dir="ltr">${esc(s.hero_fallback_url)}</code></p><button class="btn" id="hs">حفظ ونشر</button></div>
  <div class="card"><h3>شعار المتجر</h3>${imageField('logo', 'الشعار', { url: s.logo_url })}<button class="btn" id="ls" style="margin-top:10px">حفظ الشعار</button></div>
  <div class="card"><h3>البنرات الترويجية (الصفحة الرئيسية)</h3><div id="bns">${banners.map(bn).join('')}</div><div class="row" style="margin-top:8px"><button class="btn sec" id="bnadd">+ إضافة بانر</button><button class="btn" id="bnsave">حفظ البنرات</button></div></div>`;
  bindImages(el);
  const save = guard(async (body, msg) => { await api('/api/admin/settings', { method: 'PUT', body }); toast(msg); });
  $('#hs').onclick = () => save({ hero_image_url: readImage(el, 'hero').url, hero_image_mobile_url: readImage(el, 'heromobile').url, hero_title: $('#h_t').value, hero_subtitle: $('#h_s').value }, 'تم نشر صورة الصفحة الرئيسية');
  $('#ls').onclick = () => save({ logo_url: readImage(el, 'logo').url }, 'تم حفظ الشعار');
  $('#bnadd').onclick = () => { $('#bns').insertAdjacentHTML('beforeend', bn()); bindImages($('#bns').lastElementChild); };
  $('#bns').onclick = (e) => { if (e.target.dataset.rmb !== undefined) e.target.closest('.card').remove(); };
  $('#bnsave').onclick = () => save({ banners: $$('#bns > .card').map((c) => ({ image_url: $('[data-url]', c).value.trim(), title: $('[data-bt]', c).value, link: $('[data-bl]', c).value })).filter((b) => b.image_url) }, 'تم حفظ البنرات');
};

/* ---------- settings ---------- */
VIEWS.settings = async (el) => {
  const { settings: s } = await api('/api/admin/settings');
  const J = (k, d) => { try { return JSON.parse(s[k]); } catch { return d; } };
  const areas = J('delivery_areas', []), pms = J('payment_methods', []), why = J('why_us', []);
  const T = (k, l, extra = '') => `<label class="f">${l}<input id="s_${k}" value="${esc(s[k])}" ${extra}></label>`;
  const areaRow = (a = {}) => `<div class="area-row"><input data-an placeholder="اسم المنطقة" value="${esc(a.name)}"><input data-af type="number" min="0" step="0.5" placeholder="رسوم التوصيل" value="${a.fee ?? ''}"><button type="button" class="btn sm danger" data-rm>×</button></div>`;
  const whyRow = (w = {}) => `<div class="area-row" style="grid-template-columns:1fr 2fr auto"><input data-wt placeholder="العنوان" value="${esc(w.title)}"><input data-wx placeholder="النص" value="${esc(w.text)}"><button type="button" class="btn sm danger" data-rm>×</button></div>`;
  el.innerHTML = `<div class="card"><h3>بيانات المتجر</h3><div class="grid2">${T('store_name', 'اسم المتجر')}${T('store_name_en', 'الاسم بالإنجليزية', 'dir="ltr"')}${T('tagline', 'الشعار النصي')}${T('opening_hours', 'مواعيد العمل')}</div><label class="f" style="margin-top:10px">وصف المتجر<textarea id="s_description" rows="2">${esc(s.description)}</textarea></label><label class="f" style="margin-top:10px">نبذة عن المتجر<textarea id="s_about" rows="4">${esc(s.about)}</textarea></label></div>
  <div class="card"><h3>التواصل</h3><div class="grid2">${T('phone', 'رقم الهاتف', 'dir="ltr"')}${T('whatsapp', 'رقم واتساب', 'dir="ltr"')}${T('address', 'العنوان')}${T('facebook', 'فيسبوك (رابط)', 'dir="ltr"')}${T('instagram', 'إنستجرام (رابط)', 'dir="ltr"')}${T('tiktok', 'تيك توك (رابط)', 'dir="ltr"')}${T('youtube', 'يوتيوب (رابط)', 'dir="ltr"')}</div></div>
  <div class="card"><h3>التوصيل والطلبات</h3><div class="grid3"><label class="f">رسوم التوصيل الافتراضية<input id="s_delivery_fee" type="number" min="0" step="0.5" value="${esc(s.delivery_fee)}"></label><label class="f">توصيل مجاني فوق (0 = غير مفعّل)<input id="s_free_delivery_over" type="number" min="0" value="${esc(s.free_delivery_over)}"></label><label class="f">الحد الأدنى للطلب<input id="s_min_order" type="number" min="0" value="${esc(s.min_order)}"></label></div><label class="f" style="margin-top:10px">معلومات التوصيل<textarea id="s_delivery_info" rows="2">${esc(s.delivery_info)}</textarea></label>
    <h3 style="margin-top:14px">مناطق التوصيل (اختياري — إذا أضفت مناطق يختار العميل منها)</h3><div id="areas">${areas.map(areaRow).join('')}</div><button class="btn sm sec" id="addarea">+ منطقة</button></div>
  <div class="card"><h3>طرق الدفع</h3>${pms.map((m) => `<label class="chk" style="margin:6px 0"><input type="checkbox" data-pm="${esc(m.code)}" ${m.enabled ? 'checked' : ''}> ${esc(m.label)}</label>`).join('')}<small style="color:var(--muted)">الطرق المفعّلة تظهر للعميل في صفحة إتمام الطلب. الدفع الإلكتروني الفعلي غير مدمج — تُسجَّل الطريقة فقط ويؤكدها فريقك.</small></div>
  <div class="card"><h3>لماذا هايبر الطاهرة؟ (الصفحة الرئيسية)</h3><div id="whys">${why.map(whyRow).join('')}</div><button class="btn sm sec" id="addwhy">+ ميزة</button></div>
  <button class="btn" id="ssave" style="min-width:200px">حفظ الإعدادات</button>`;
  el.onclick = (e) => { if (e.target.dataset.rm !== undefined) e.target.closest('.area-row').remove(); };
  $('#addarea').onclick = () => $('#areas').insertAdjacentHTML('beforeend', areaRow());
  $('#addwhy').onclick = () => $('#whys').insertAdjacentHTML('beforeend', whyRow());
  $('#ssave').onclick = guard(async () => {
    const body = {}; for (const k of ['store_name', 'store_name_en', 'tagline', 'opening_hours', 'description', 'about', 'phone', 'whatsapp', 'address', 'facebook', 'instagram', 'tiktok', 'youtube', 'delivery_fee', 'free_delivery_over', 'min_order', 'delivery_info']) body[k] = $('#s_' + k).value;
    body.delivery_areas = $$('#areas .area-row').map((r) => ({ name: $('[data-an]', r).value, fee: $('[data-af]', r).value || 0 })).filter((a) => a.name.trim());
    body.payment_methods = pms.map((m) => ({ ...m, enabled: $(`[data-pm="${m.code}"]`).checked }));
    body.why_us = $$('#whys .area-row').map((r) => ({ title: $('[data-wt]', r).value, text: $('[data-wx]', r).value })).filter((w) => w.title.trim());
    await api('/api/admin/settings', { method: 'PUT', body }); toast('تم حفظ الإعدادات');
  });
};

start();
})();
