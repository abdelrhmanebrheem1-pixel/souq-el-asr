(() => {
'use strict';
/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const money = (n) => `${nf.format(n)} ج.م`;
const qtyFmt = (n) => nf.format(Math.round(n * 1000) / 1000);
const PLACEHOLDER = '/img/placeholder.svg';
const img = (u, alt = '') => `<img src="${esc(u || PLACEHOLDER)}" alt="${esc(alt)}" loading="lazy" data-fb>`;
const waNum = (p) => (p || '').replace(/\D/g, '').replace(/^0/, '20');
let S = null;       // settings
let UNITS = {};
let CATS = [];

async function api(path, opts = {}) {
  const r = await fetch(path, { method: opts.method || 'GET', headers: opts.body ? { 'content-type': 'application/json' } : {}, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || 'حدث خطأ'); e.status = r.status; e.data = data; throw e; }
  return data;
}
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; $('#toast-root').append(t); setTimeout(() => t.remove(), 2200);
}
document.addEventListener('error', (e) => { const t = e.target; if (t.tagName === 'IMG' && t.dataset.fb !== undefined && !t.dataset.done) { t.dataset.done = 1; t.src = PLACEHOLDER; } }, true);

/* ---------- cart (ids + quantities only; prices always come from the server) ---------- */
const CART_KEY = 'sea_cart_v1';
let cart = [];
try { cart = JSON.parse(localStorage.getItem(CART_KEY) || '[]').filter((x) => x && x.id && x.qty > 0); } catch { cart = []; }
const saveCart = () => { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch {} updateBadge(); };
const updateBadge = () => { const b = $('#cart-n'); if (b) b.textContent = nf.format(cart.length); };
function addToCart(p, unit, qty) {
  unit = unit || p.unit;
  const ex = cart.find((c) => c.id === p.id && c.unit === unit);
  if (ex) ex.qty = Math.round((ex.qty + qty) * 1000) / 1000; else cart.push({ id: p.id, unit, qty });
  saveCart(); toast(`تمت إضافة ${p.name_ar} إلى السلة`);
}
const unitInfo = (p, unit) => (unit === p.unit ? { step: p.qty_step, min: p.min_qty, label: p.unit_label } : (() => { const a = p.alt_units.find((x) => x.unit === unit); return { step: a.step, min: a.min, label: a.label }; })());

/* ---------- shell ---------- */
function shell(content) {
  const logo = S.logo_url ? `<img src="${esc(S.logo_url)}" alt="${esc(S.store_name)}" data-fb>` :
    `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="#14442E"/><path d="M32 50V30M32 38c-9 0-13-6-13-12 8 0 13 4 13 12zM32 32c8 0 12-5 12-11-7 0-12 4-12 11z" fill="none" stroke="#F6F1E4" stroke-width="3" stroke-linecap="round"/></svg>`;
  const wa = waNum(S.whatsapp);
  return `
  <header class="site-header">
    <div class="wrap head-row">
      <a class="brand" href="#/" aria-label="${esc(S.store_name)}">${logo}<span><b>${esc(S.store_name)}</b><small>${esc(S.store_name_en)}</small></span></a>
      <form class="search" id="hsearch" role="search"><label class="sr" for="hq">بحث</label><input id="hq" type="search" placeholder="ابحث عن منتج… تفاح، جبنة، عسل" autocomplete="off"><button aria-label="بحث">🔍</button></form>
      <a class="cart-btn" href="#/cart" aria-label="السلة"><span aria-hidden="true">🧺</span><span class="lbl">السلة</span><span class="n" id="cart-n">${nf.format(cart.length)}</span></a>
    </div>
    <nav class="cats-nav" aria-label="الأقسام"><div class="wrap">
      <a href="#/shop" data-nav="all">كل المنتجات</a>${CATS.map((c) => `<a href="#/shop?category=${c.id}" data-nav="${c.id}">${esc(c.name_ar)}</a>`).join('')}
      <a href="#/shop?on_sale=1" data-nav="sale">العروض</a>
    </div></nav>
  </header>
  <main id="main">${content}</main>
  <footer>
    <div class="wrap cols4">
      <div><h4>${esc(S.store_name)}</h4><p>${esc(S.description)}</p></div>
      <div><h4>الأقسام</h4>${CATS.map((c) => `<a href="#/shop?category=${c.id}">${esc(c.name_ar)}</a>`).join('')}</div>
      <div><h4>خدمة العملاء</h4><a href="#/track">تتبع طلبك</a><a href="#/cart">السلة</a>${S.delivery_info ? `<p style="margin:6px 0 0">${esc(S.delivery_info)}</p>` : ''}</div>
      <div><h4>تواصل معنا</h4>${S.phone ? `<a href="tel:${esc(S.phone)}">📞 ${esc(S.phone)}</a>` : ''}${wa ? `<a href="https://wa.me/${wa}" target="_blank" rel="noopener">💬 واتساب</a>` : ''}${S.address ? `<p style="margin:4px 0">📍 ${esc(S.address)}</p>` : ''}
        ${['facebook', 'instagram', 'tiktok', 'youtube'].filter((k) => S[k]).map((k) => `<a href="${esc(S[k])}" target="_blank" rel="noopener">${{ facebook: 'فيسبوك', instagram: 'إنستجرام', tiktok: 'تيك توك', youtube: 'يوتيوب' }[k]}</a>`).join('')}</div>
    </div>
    <div class="wrap copy">© ${new Date().getFullYear()} ${esc(S.store_name)} | ${esc(S.store_name_en)} — جميع الحقوق محفوظة</div>
  </footer>
  ${wa ? `<a class="wa-float" href="https://wa.me/${wa}?text=${encodeURIComponent('مرحباً، أريد الطلب من ' + S.store_name)}" target="_blank" rel="noopener" aria-label="اطلب عبر واتساب">💬 <span>اطلب عبر واتساب</span></a>` : ''}`;
}

/* ---------- product card ---------- */
function card(p) {
  const pct = p.on_sale ? Math.round((1 - p.eff_price / p.price) * 100) : 0;
  const buy = p.available
    ? `<div class="buy"><div class="stepper" data-id="${p.id}" data-step="${p.qty_step}" data-min="${p.min_qty}"><button type="button" data-d="-1" aria-label="تقليل">−</button><span>${qtyFmt(p.min_qty)}</span><button type="button" data-d="1" aria-label="زيادة">+</button></div><button class="btn sm" data-add="${p.id}">أضف للسلة</button></div>`
    : `<div class="buy"><button class="btn sm block" disabled>غير متوفر حالياً</button></div>`;
  return `<article class="card">
    <a class="img" href="#/product/${p.id}">${img(p.image_url, p.name_ar)}${pct ? `<span class="tag">خصم ${nf.format(pct)}٪</span>` : ''}${!p.available ? '<span class="tag out">نفذت الكمية</span>' : ''}</a>
    <div class="body"><span class="cat">${esc(p.category_name || '')}</span>
      <h3><a href="#/product/${p.id}">${esc(p.name_ar)}</a></h3>
      <div class="price"><b>${money(p.eff_price)}</b>${p.on_sale ? `<s>${money(p.price)}</s>` : ''}<small>/ ${esc(p.unit_label)}</small></div>${buy}</div></article>`;
}
function bindCards(root, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  root.addEventListener('click', (e) => {
    const st = e.target.closest('.stepper button');
    if (st) {
      const box = st.parentElement, span = $('span', box), step = +box.dataset.step, min = +box.dataset.min;
      const cur = parseFloat(span.dataset.v || box.dataset.min);
      const next = Math.max(min, Math.round((cur + (+st.dataset.d) * step) * 1000) / 1000);
      span.dataset.v = next; span.textContent = qtyFmt(next); return;
    }
    const add = e.target.closest('[data-add]');
    if (add) { const p = byId.get(+add.dataset.add); const sp = $('.stepper span', add.parentElement); addToCart(p, p.unit, parseFloat(sp.dataset.v || p.min_qty)); }
  });
}

/* ---------- views ---------- */
const views = {};
const setMain = (html) => { $('#app').innerHTML = shell(html); updateBadge(); };

views.home = async () => {
  const d = await api('/api/public/home');
  S = d.settings; UNITS = d.units; CATS = d.categories;
  document.title = `${S.store_name} | ${S.store_name_en}`;
  const all = [...d.sections.flatMap((s) => s.items), ...d.featured, ...d.bestsellers, ...d.latest, ...d.offerProducts];
  const grid = (items) => `<div class="grid">${items.map(card).join('')}</div>`;
  const sec = (title, items, link) => items.length ? `<section class="section wrap"><div class="sec-head"><h2>${esc(title)}</h2>${link ? `<a href="${link}">عرض الكل ←</a>` : ''}</div>${grid(items)}</section>` : '';
  const hero = S.hero_image_url || S.hero_fallback_url || '/img/hero-fallback.svg';
  const banners = (() => { try { return JSON.parse(S.banners || '[]'); } catch { return []; } })();
  const why = (() => { try { return JSON.parse(S.why_us || '[]'); } catch { return []; } })();
  const until = (iso) => iso ? `<span class="until">ينتهي ${new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' })}</span>` : '';
  const wa = waNum(S.whatsapp);
  const catSecs = d.sections.map((s) => sec(s.category.name_ar, s.items, `#/shop?category=${s.category.id}`)).join('');
  setMain(`
  <section class="hero"><div class="wrap">
    <div class="hero-copy"><h1>${esc(S.hero_title)}</h1><p>${esc(S.hero_subtitle)}</p>
      <div class="hero-actions"><a class="btn alt" href="#/shop">تسوّق الآن</a>${wa ? `<a class="btn ghost" style="color:#fff;border-color:#fff" href="https://wa.me/${wa}" target="_blank" rel="noopener">اطلب عبر واتساب</a>` : ''}</div></div>
    <div class="arch"><picture>${S.hero_image_mobile_url ? `<source media="(max-width:700px)" srcset="${esc(S.hero_image_mobile_url)}">` : ''}<img src="${esc(hero)}" alt="منتجات سوق العصر الطازجة" fetchpriority="high" id="hero-img"></picture></div>
  </div></section>
  <div class="trust"><div class="wrap"><span>🌿 طازج يومياً</span><span>🚚 توصيل لباب البيت</span><span>🧼 نظافة وأمانة</span><span>💵 الدفع عند الاستلام</span></div></div>
  <section class="section wrap"><div class="sec-head"><h2>تسوّق حسب القسم</h2></div>
    <div class="cat-grid">${CATS.map((c) => `<a class="cat-tile" href="#/shop?category=${c.id}"><span class="cat-stamp">${c.image_url ? img(c.image_url, c.name_ar) : `<span class="ph">${esc(c.name_ar[0])}</span>`}</span><b>${esc(c.name_ar)}</b><small>${nf.format(c.product_count)} منتج</small></a>`).join('')}</div></section>
  ${d.offers.length || d.offerProducts.length ? `<section class="section wrap" id="offers"><div class="sec-head"><h2>عروض وخصومات</h2><a href="#/shop?on_sale=1">كل العروض ←</a></div>
    ${d.offers.length ? `<div class="offer-band">${d.offers.map((o) => `<div class="offer">${o.image_url ? img(o.image_url, o.title) : ''}<div><h3>${esc(o.title)}</h3>${o.description ? `<p>${esc(o.description)}</p>` : ''}${until(o.ends_at)}</div></div>`).join('')}</div>` : ''}
    ${d.offerProducts.length ? grid(d.offerProducts) : ''}</section>` : ''}
  ${catSecs}
  ${sec('الأكثر مبيعاً', d.bestsellers, '#/shop?bestseller=1')}
  ${sec('منتجات مميزة', d.featured, '#/shop?featured=1')}
  ${sec('وصل حديثاً', d.latest, '#/shop?sort=newest')}
  ${banners.length ? `<div class="wrap banners">${banners.map((b) => { const inner = `${img(b.image_url, b.title)}${b.title ? `<span>${esc(b.title)}</span>` : ''}`; return b.link && /^(https:\/\/|#\/|\/)/.test(b.link) ? `<a href="${esc(b.link)}">${inner}</a>` : `<div>${inner}</div>`; }).join('')}</div>` : ''}
  ${why.length ? `<section class="section wrap"><div class="sec-head"><h2>لماذا ${esc(S.store_name)}؟</h2></div><div class="why">${why.map((w) => `<div><h3>${esc(w.title)}</h3><p>${esc(w.text)}</p></div>`).join('')}</div></section>` : ''}
  <section class="section wrap"><div class="about"><div><h2>عن ${esc(S.store_name)}</h2><p>${esc(S.about)}</p></div>
    <div class="contact-list"><h3 style="color:#fff">تواصل معنا</h3>
      ${S.phone ? `<a href="tel:${esc(S.phone)}">📞 ${esc(S.phone)}</a>` : ''}${wa ? `<a href="https://wa.me/${wa}" target="_blank" rel="noopener">💬 واتساب: ${esc(S.whatsapp)}</a>` : ''}
      ${S.address ? `<div>📍 ${esc(S.address)}</div>` : ''}${S.opening_hours ? `<div>🕒 ${esc(S.opening_hours)}</div>` : ''}${S.delivery_info ? `<div>🚚 ${esc(S.delivery_info)}</div>` : ''}</div></div></section>`);
  bindCards($('#main'), all);
};

const sortOpts = [['newest', 'الأحدث'], ['bestseller', 'الأكثر مبيعاً'], ['price_asc', 'السعر: من الأقل'], ['price_desc', 'السعر: من الأعلى'], ['name', 'الاسم']];
views.shop = async (params) => {
  const p = Object.fromEntries(params);
  p.page = p.page || '1'; p.sort = p.sort || 'newest';
  const qs = new URLSearchParams({ limit: '12', page: p.page, sort: p.sort });
  for (const k of ['category', 'q', 'on_sale', 'featured', 'bestseller']) if (p[k]) qs.set(k, p[k]);
  const d = await api('/api/public/products?' + qs);
  const link = (o) => '#/shop?' + new URLSearchParams(Object.fromEntries(Object.entries({ ...p, ...o }).filter(([k, v]) => v && !(k === 'page' && v === '1')))).toString();
  const cat = CATS.find((c) => String(c.id) === p.category);
  const title = p.q ? `نتائج البحث: ${p.q}` : cat ? cat.name_ar : p.on_sale ? 'العروض والخصومات' : p.bestseller ? 'الأكثر مبيعاً' : p.featured ? 'منتجات مميزة' : 'كل المنتجات';
  const pages = [];
  for (let i = 1; i <= d.pages; i++) if (i === 1 || i === d.pages || Math.abs(i - d.page) <= 2) pages.push(i); else if (pages[pages.length - 1] !== '…') pages.push('…');
  setMain(`<div class="wrap"><div class="crumbs"><a href="#/">الرئيسية</a> / ${esc(title)}</div><h1 class="page-title">${esc(title)}</h1>
    <div class="chips"><a class="chip ${!p.category ? 'on' : ''}" href="${link({ category: '', page: '1' })}">الكل</a>${CATS.map((c) => `<a class="chip ${String(c.id) === p.category ? 'on' : ''}" href="${link({ category: c.id, page: '1' })}">${esc(c.name_ar)}</a>`).join('')}</div>
    <div class="toolbar"><label class="sr" for="sort">ترتيب</label><select id="sort">${sortOpts.map(([v, l]) => `<option value="${v}" ${v === p.sort ? 'selected' : ''}>${l}</option>`).join('')}</select><span style="color:var(--muted)">${nf.format(d.total)} منتج</span></div>
    ${d.items.length ? `<div class="grid">${d.items.map(card).join('')}</div>` : `<div class="empty"><h3>لا توجد منتجات مطابقة</h3><p>جرّب كلمة أخرى أو اختر قسماً مختلفاً.</p><a class="btn" href="#/shop">عرض كل المنتجات</a></div>`}
    ${d.pages > 1 ? `<nav class="pager" aria-label="الصفحات"><button ${d.page <= 1 ? 'disabled' : ''} data-p="${d.page - 1}">السابق</button>${pages.map((n) => n === '…' ? '<span>…</span>' : `<button class="${n === d.page ? 'on' : ''}" data-p="${n}">${nf.format(n)}</button>`).join('')}<button ${d.page >= d.pages ? 'disabled' : ''} data-p="${d.page + 1}">التالي</button></nav>` : ''}</div>`);
  $('#sort').onchange = (e) => { location.hash = link({ sort: e.target.value, page: '1' }); };
  $('.pager')?.addEventListener('click', (e) => { const b = e.target.closest('button[data-p]'); if (b && !b.disabled) { location.hash = link({ page: b.dataset.p }); window.scrollTo({ top: 0 }); } });
  const nav = p.category || (p.on_sale ? 'sale' : 'all'); $(`.cats-nav [data-nav="${nav}"]`)?.classList.add('on');
  bindCards($('#main'), d.items);
};

views.product = async (id) => {
  const d = await api('/api/public/products/' + id);
  const p = d.product; document.title = `${p.name_ar} | ${S.store_name}`;
  const gallery = [p.image_url, ...p.images].filter(Boolean);
  const units = [{ unit: p.unit, label: p.unit_label, price: p.eff_price, old: p.on_sale ? p.price : null }, ...p.alt_units.map((a) => ({ unit: a.unit, label: a.label, price: a.sale_price != null && a.sale_price < a.price ? a.sale_price : a.price, old: a.sale_price != null && a.sale_price < a.price ? a.price : null }))];
  setMain(`<div class="wrap"><div class="crumbs"><a href="#/">الرئيسية</a> / <a href="#/shop?category=${p.category_id}">${esc(p.category_name || '')}</a> / ${esc(p.name_ar)}</div>
    <div class="pd"><div class="gal"><div class="main">${img(gallery[0], p.name_ar)}</div>${gallery.length > 1 ? `<div class="thumbs">${gallery.map((u, i) => `<img src="${esc(u)}" alt="" class="${i ? '' : 'on'}" data-g="${esc(u)}">`).join('')}</div>` : ''}</div>
    <div><h1>${esc(p.name_ar)}</h1>${p.name_en ? `<div style="color:var(--muted);direction:ltr;text-align:right">${esc(p.name_en)}</div>` : ''}
      <div class="price" style="margin:14px 0"><span class="big" id="pprice">${money(units[0].price)}</span><s id="pold">${units[0].old ? money(units[0].old) : ''}</s><small id="punit">/ ${esc(units[0].label)}</small></div>
      ${units.length > 1 ? `<div><b>وحدة البيع</b><div class="units">${units.map((u, i) => `<button type="button" class="chip ${i ? '' : 'on'}" data-u="${u.unit}">${esc(u.label)}</button>`).join('')}</div></div>` : ''}
      ${p.available ? `<div class="buy" style="margin:16px 0"><div class="stepper" id="pstep"><button type="button" data-d="-1">−</button><span id="pqty">${qtyFmt(p.min_qty)}</span><button type="button" data-d="1">+</button></div><button class="btn" id="padd">أضف للسلة</button></div><div id="ptotal" style="color:var(--muted)"></div>` : '<p class="alert">هذا المنتج غير متوفر حالياً.</p>'}
      <p class="desc">${esc(p.description || '')}</p></div></div>
    ${d.related.length ? `<section class="section"><div class="sec-head"><h2>منتجات مشابهة</h2></div><div class="grid">${d.related.map(card).join('')}</div></section>` : ''}</div>`);
  $('.thumbs')?.addEventListener('click', (e) => { const t = e.target.closest('[data-g]'); if (!t) return; $('.main img').src = t.dataset.g; $$('.thumbs img').forEach((i) => i.classList.toggle('on', i === t)); });
  if (p.available) {
    let unit = p.unit, qty = p.min_qty;
    const refresh = () => { const u = units.find((x) => x.unit === unit), inf = unitInfo(p, unit);
      $('#pprice').textContent = money(u.price); $('#pold').textContent = u.old ? money(u.old) : ''; $('#punit').textContent = '/ ' + u.label;
      $('#pqty').textContent = qtyFmt(qty) + ' ' + inf.label; $('#ptotal').textContent = 'الإجمالي: ' + money(u.price * qty); };
    $('#pstep').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const inf = unitInfo(p, unit); qty = Math.max(inf.min, Math.round((qty + (+b.dataset.d) * inf.step) * 1000) / 1000); refresh(); };
    $('.units')?.addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (!b) return; unit = b.dataset.u; qty = unitInfo(p, unit).min; $$('.units .chip').forEach((c) => c.classList.toggle('on', c === b)); refresh(); });
    $('#padd').onclick = () => addToCart(p, unit, qty);
    refresh();
  }
  bindCards($('.section') || document.createElement('div'), d.related);
};
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

async function quote(area) { return api('/api/public/quote', { method: 'POST', body: { items: cart.map((c) => ({ product_id: c.id, unit: c.unit, qty: c.qty })), area: area || '' } }); }

views.cart = async () => {
  if (!cart.length) { setMain(`<div class="wrap"><div class="empty"><h1 class="page-title">سلتك فارغة</h1><p>ابدأ بإضافة منتجات طازجة.</p><a class="btn" href="#/shop">تسوّق الآن</a></div></div>`); return; }
  const q = await quote('');
  // drop lines the server says no longer exist
  const gone = q.lines.filter((l) => l.error === 'المنتج غير متاح');
  if (gone.length) { cart = cart.filter((c) => !gone.some((g) => g.product_id === c.id)); saveCart(); if (!cart.length) return views.cart(); }
  const areas = JSON.parse(S.delivery_areas || '[]');
  const fp = new Map();
  setMain(`<div class="wrap"><h1 class="page-title">سلة التسوق</h1><div class="cols">
    <div class="box">${q.lines.filter((l) => l.error !== 'المنتج غير متاح').map((l, i) => `<div class="line"><img src="${esc(l.image_url || PLACEHOLDER)}" alt="" data-fb>
      <div><b>${esc(l.name)}</b><div style="color:var(--muted)">${money(l.unit_price)} / ${esc(l.unit_label)}</div>${l.error ? `<div class="err">${esc(l.error)}</div>` : ''}<button class="rm" data-rm="${l.product_id}|${l.unit}">حذف</button></div>
      <div style="text-align:end"><div class="stepper" data-k="${l.product_id}|${l.unit}"><button data-d="-1" aria-label="تقليل">−</button><span>${qtyFmt(l.qty)}</span><button data-d="1" aria-label="زيادة">+</button></div><div style="font-weight:700;margin-top:6px">${money(l.line_total)}</div></div></div>`).join('')}</div>
    <aside class="box sum"><h3>ملخص الطلب</h3><div><span>المجموع</span><b>${money(q.subtotal)}</b></div>
      <div><span>التوصيل</span><b>${areas.length ? 'حسب المنطقة' : q.delivery_fee ? money(q.delivery_fee) : 'مجاني'}</b></div>
      ${q.free_delivery_over ? `<small style="color:var(--muted)">توصيل مجاني للطلبات فوق ${money(q.free_delivery_over)}</small>` : ''}
      <div class="tot"><span>الإجمالي</span><span>${money(areas.length ? q.subtotal : q.total)}</span></div>
      ${q.errors.length ? `<div class="alert">${q.errors.map(esc).join('<br>')}</div>` : ''}
      <a class="btn block" style="margin-top:12px" ${q.ok ? 'href="#/checkout"' : 'aria-disabled="true" disabled'}>إتمام الطلب</a><a class="btn ghost block" style="margin-top:8px" href="#/shop">متابعة التسوق</a></aside></div></div>`);
  const prodCache = new Map();
  $('#main').addEventListener('click', async (e) => {
    const rm = e.target.closest('[data-rm]'); const st = e.target.closest('.stepper button');
    if (rm) { const [id, unit] = rm.dataset.rm.split('|'); cart = cart.filter((c) => !(c.id === +id && c.unit === unit)); saveCart(); route(); }
    if (st) {
      const [id, unit] = st.parentElement.dataset.k.split('|'); const item = cart.find((c) => c.id === +id && c.unit === unit); if (!item) return;
      if (!prodCache.has(id)) prodCache.set(id, (await api('/api/public/products/' + id)).product);
      const inf = unitInfo(prodCache.get(id), unit);
      item.qty = Math.round((item.qty + (+st.dataset.d) * inf.step) * 1000) / 1000;
      if (item.qty < inf.min - 1e-9) cart = cart.filter((c) => c !== item);
      saveCart(); route();
    }
  });
};

views.checkout = async () => {
  if (!cart.length) { location.hash = '#/cart'; return; }
  const areas = JSON.parse(S.delivery_areas || '[]');
  const methods = JSON.parse(S.payment_methods || '[]').filter((m) => m.enabled);
  let q = await quote(areas[0]?.name || '');
  if (!q.ok && q.errors.length && q.lines.some((l) => l.error)) { toast(q.errors[0]); location.hash = '#/cart'; return; }
  const saved = (() => { try { return JSON.parse(localStorage.getItem('sea_customer') || '{}'); } catch { return {}; } })();
  const v = (k) => esc(saved[k] || '');
  setMain(`<div class="wrap"><h1 class="page-title">إتمام الطلب</h1><div class="cols">
    <form class="box form" id="co" novalidate>
      <label>الاسم<input name="customer_name" required maxlength="100" autocomplete="name" value="${v('customer_name')}"></label>
      <div class="two"><label>رقم الهاتف<input name="phone" required inputmode="tel" dir="ltr" autocomplete="tel" placeholder="01XXXXXXXXX" value="${v('phone')}"></label>
      <label>رقم هاتف إضافي (اختياري)<input name="phone2" inputmode="tel" dir="ltr" value="${v('phone2')}"></label></div>
      <label>المنطقة${areas.length ? `<select name="area" required>${areas.map((a) => `<option value="${esc(a.name)}" ${saved.area === a.name ? 'selected' : ''}>${esc(a.name)} — ${a.fee ? money(a.fee) : 'مجاني'}</option>`).join('')}</select>` : `<input name="area" maxlength="100" value="${v('area')}">`}</label>
      <label>عنوان التوصيل<textarea name="address" rows="3" required maxlength="400">${v('address')}</textarea></label>
      <label>ملاحظات إضافية (اختياري)<textarea name="notes" rows="2" maxlength="500"></textarea></label>
      <fieldset style="border:0;padding:0;margin:0;display:grid;gap:8px"><legend style="font-weight:600;margin-bottom:6px">طريقة الدفع</legend>${methods.map((m, i) => `<label class="radio"><input type="radio" name="payment_method" value="${esc(m.code)}" ${i ? '' : 'checked'} style="width:auto;min-height:0"> ${esc(m.label)}</label>`).join('')}</fieldset>
      <div class="alert" id="co-err" hidden></div>
      <button class="btn block" id="co-go">تأكيد الطلب</button></form>
    <aside class="box sum" id="co-sum"></aside></div></div>`);
  const renderSum = () => { $('#co-sum').innerHTML = `<h3>ملخص الطلب</h3>${q.lines.map((l) => `<div><span>${esc(l.name)} × ${qtyFmt(l.qty)} ${esc(l.unit_label)}</span><b>${money(l.line_total)}</b></div>`).join('')}<div style="border-top:1px solid var(--line)"><span>المجموع</span><b>${money(q.subtotal)}</b></div><div><span>التوصيل</span><b>${q.delivery_fee ? money(q.delivery_fee) : 'مجاني'}</b></div><div class="tot"><span>الإجمالي</span><span>${money(q.total)}</span></div>${q.errors.length ? `<div class="alert">${q.errors.map(esc).join('<br>')}</div>` : ''}`; };
  renderSum();
  const form = $('#co');
  form.area?.addEventListener('change', async () => { q = await quote(form.area.value); renderSum(); });
  form.onsubmit = async (e) => {
    e.preventDefault(); const err = $('#co-err'); err.hidden = true;
    const f = Object.fromEntries(new FormData(form));
    if (!f.customer_name.trim() || !f.phone.trim() || !f.address.trim()) { err.textContent = 'يرجى ملء الاسم ورقم الهاتف والعنوان'; err.hidden = false; return; }
    $('#co-go').disabled = true;
    try {
      const r = await api('/api/public/orders', { method: 'POST', body: { ...f, items: cart.map((c) => ({ product_id: c.id, unit: c.unit, qty: c.qty })) } });
      try { localStorage.setItem('sea_customer', JSON.stringify({ customer_name: f.customer_name, phone: f.phone, phone2: f.phone2, area: f.area, address: f.address })); } catch {}
      try { sessionStorage.setItem('sea_last', JSON.stringify({ no: r.order_number, total: r.total, lines: q.lines.map((l) => `${l.name} × ${qtyFmt(l.qty)} ${l.unit_label}`), name: f.customer_name, phone: f.phone })); } catch {}
      cart = []; saveCart(); location.hash = '#/done/' + r.order_number;
    } catch (ex) { err.textContent = ex.message + (ex.data?.details?.errors ? ' — ' + ex.data.details.errors.join('، ') : ''); err.hidden = false; $('#co-go').disabled = false; err.scrollIntoView({ block: 'center' }); }
  };
};

views.done = async (no) => {
  let last = null; try { last = JSON.parse(sessionStorage.getItem('sea_last') || 'null'); } catch {}
  if (last?.no !== no) last = null;
  const wa = waNum(S.whatsapp);
  const msg = last ? `مرحباً، تم تسجيل طلبي رقم ${last.no}\nالاسم: ${last.name}\n${last.lines.join('\n')}\nالإجمالي: ${last.total} ج.م` : `مرحباً، أريد الاستفسار عن طلبي رقم ${no}`;
  setMain(`<div class="wrap"><div class="box ok-box"><h1 class="page-title" style="margin-top:0">تم استلام طلبك ✓</h1><p>شكراً لثقتك في ${esc(S.store_name)}. سنتواصل معك قريباً لتأكيد الطلب.</p>
    <div class="no">${esc(no)}</div>${last ? `<p>الإجمالي: <b>${money(last.total)}</b></p>` : ''}<p style="color:var(--muted)">احتفظ برقم الطلب لتتبعه.</p>
    <div class="hero-actions" style="justify-content:center">${wa ? `<a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent(msg)}">أرسل تفاصيل الطلب عبر واتساب</a>` : ''}<a class="btn ghost" href="#/track">تتبع الطلب</a><a class="btn" href="#/">العودة للرئيسية</a></div></div></div>`);
};

views.track = async () => {
  setMain(`<div class="wrap" style="max-width:560px"><h1 class="page-title">تتبع طلبك</h1><form class="box form" id="tr"><label>رقم الطلب<input name="no" required dir="ltr" placeholder="SA-250101-ABCDE"></label><label>رقم الهاتف<input name="phone" required inputmode="tel" dir="ltr"></label><div class="alert" id="tr-err" hidden></div><button class="btn">بحث</button></form><div id="tr-res"></div></div>`);
  $('#tr').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); $('#tr-err').hidden = true; $('#tr-res').innerHTML = '';
    try {
      const d = await api(`/api/public/orders/${encodeURIComponent(f.no.trim())}?phone=${encodeURIComponent(f.phone.trim())}`);
      $('#tr-res').innerHTML = `<div class="box sum" style="margin-top:16px"><h3>الحالة: ${esc(d.order.status_label)}</h3>${d.items.map((i) => `<div><span>${esc(i.name_ar)} × ${qtyFmt(i.quantity)} ${esc(i.unit_label)}</span><b>${money(i.line_total)}</b></div>`).join('')}<div class="tot"><span>الإجمالي</span><span>${money(d.order.total)}</span></div><hr><small>${d.history.map((h) => `${esc(h.label)} — ${new Date(h.created_at).toLocaleString('ar-EG')}`).join('<br>')}</small></div>`;
    } catch (ex) { $('#tr-err').textContent = ex.message; $('#tr-err').hidden = false; }
  };
};

/* ---------- router ---------- */
async function route() {
  const hash = location.hash.replace(/^#/, '') || '/';
  const [pathPart, query = ''] = hash.split('?');
  const seg = pathPart.split('/').filter(Boolean);
  try {
    if (!S) { const d = await api('/api/public/home'); S = d.settings; UNITS = d.units; CATS = d.categories; }
    if (!seg.length) await views.home();
    else if (seg[0] === 'shop') await views.shop(new URLSearchParams(query));
    else if (seg[0] === 'product') await views.product(seg[1]);
    else if (seg[0] === 'cart') await views.cart();
    else if (seg[0] === 'checkout') await views.checkout();
    else if (seg[0] === 'done') await views.done(seg[1]);
    else if (seg[0] === 'track') await views.track();
    else { setMain('<div class="wrap empty"><h1 class="page-title">الصفحة غير موجودة</h1><a class="btn" href="#/">الرئيسية</a></div>'); }
    if (seg[0] !== 'shop' && seg.length) window.scrollTo({ top: 0 });
    const hs = $('#hsearch'); if (hs) hs.onsubmit = (e) => { e.preventDefault(); const t = $('#hq').value.trim(); if (t) location.hash = '#/shop?q=' + encodeURIComponent(t); };
    if (seg[0] === 'shop') { const q = new URLSearchParams(query).get('q'); if (q) $('#hq').value = q; }
  } catch (e) {
    $('#app').innerHTML = `<div class="wrap empty" style="padding:80px 0"><h1 class="page-title">تعذر تحميل الصفحة</h1><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">إعادة المحاولة</button></div>`;
  }
}
window.addEventListener('hashchange', route);
route();
})();
