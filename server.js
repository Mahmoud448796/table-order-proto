const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const MENU = require('./menu.js');

const PORT = process.env.PORT || 4173;
const DATA = path.join(__dirname, 'data.json');
const PUB = __dirname;
const PIN = process.env.CASHIER_PIN || '1234';

// ---------- session secret (persists on the instance disk) ----------
const SECRET = (() => {
  const f = path.join(__dirname, '.secret');
  try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) {
    const s = crypto.randomBytes(24).toString('hex');
    try { fs.writeFileSync(f, s); } catch (e2) {}
    return s;
  }
})();
const sign = v => v + '.' + crypto.createHmac('sha256', SECRET).update(v).digest('hex').slice(0, 24);
const verifyToken = t => {
  if (!t || typeof t !== 'string') return false;
  const i = t.lastIndexOf('.');
  if (i < 0) return false;
  const v = t.slice(0, i);
  const want = sign(v);
  if (want.length !== t.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(t))) return false;
  const exp = Number(v.split(':')[1]);
  return Number.isFinite(exp) && exp > Date.now();
};

// ---------- state ----------
let state = { soldOut: {}, orders: [], seq: 100 };
try { if (fs.existsSync(DATA)) state = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch (e) { console.error('data load failed', e.message); }
if (!state.menu) state.menu = JSON.parse(JSON.stringify(MENU)); // first run seeds from menu.js
if (!state.menuVersion) state.menuVersion = 1;
function save() { fs.writeFile(DATA, JSON.stringify(state, null, 1), () => {}); }

let ALL = new Map();
function indexMenu() {
  ALL = new Map();
  for (const s of state.menu.sections) for (const it of s.items) ALL.set(it.id, { ...it, section: s.name });
}
indexMenu();
const newId = () => crypto.randomBytes(4).toString('hex');

// ---------- sse ----------
const clients = new Set(); // {res, staff}
function broadcast(event, data, staffOnly) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) {
    if (staffOnly && !c.staff) continue;
    try { c.res.write(frame); } catch (e) { clients.delete(c); }
  }
}
setInterval(() => {
  for (const c of clients) { try { c.res.write(': ping\n\n'); } catch (e) { clients.delete(c); } }
}, 20000).unref();

// ---------- views ----------
function customerMenu() {
  return {
    venue: state.menu.venue,
    version: state.menuVersion,
    sections: state.menu.sections.map(s => ({
      id: s.id, name: s.name,
      items: s.items.filter(it => !state.soldOut[it.id])
        .map(it => ({ id: it.id, name: it.name, desc: it.desc, price: it.price }))
    })).filter(s => s.items.length)
  };
}
function adminMenu() {
  return {
    venue: state.menu.venue,
    version: state.menuVersion,
    sections: state.menu.sections.map(s => ({
      id: s.id, name: s.name,
      items: s.items.map(it => ({ id: it.id, name: it.name, price: it.price, soldOut: !!state.soldOut[it.id] }))
    }))
  };
}
function ordersOut() {
  return state.orders.slice(-60).map(o => ({
    id: o.id, num: o.num, table: o.table, items: o.items, total: o.total,
    status: o.status, createdAt: o.createdAt,
    approvedAt: o.approvedAt || null, readyAt: o.readyAt || null, paidAt: o.paidAt || null
  }));
}

// ---------- helpers ----------
function json(res, code, obj, headers) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, headers || {}));
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 200000) reject(new Error('too large')); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function serveFile(res, file, type) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(buf);
  });
}
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
const isStaff = req => verifyToken(cookies(req).sid);
const sessionCookie = req => {
  const token = sign('staff:' + (Date.now() + 12 * 3600 * 1000));
  const secure = String(req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${12 * 3600}${secure}`;
};

// simple guard against PIN guessing: 6 misses per IP per minute
const attempts = new Map();
function tooMany(ip) {
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || now - a.ts > 60000) { attempts.set(ip, { n: 0, ts: now }); return false; }
  return a.n >= 6;
}
function countMiss(ip) {
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || now - a.ts > 60000) attempts.set(ip, { n: 1, ts: now });
  else a.n++;
}

function receiptHtml(o) {
  const d = new Date(o.createdAt);
  const pad = n => String(n).padStart(2, '0');
  const t = `${pad(d.getDate())}/${pad(d.getMonth() + 1)} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const rows = o.items.map(i =>
    `<tr><td class="q">${i.qty}</td><td class="n">${i.name}</td><td class="p">${i.price * i.qty}</td></tr>`
  ).join('');
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>فاتورة ${o.num}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  :root{--ink:#1d1a16;--muted:#6f665c}
  *{box-sizing:border-box}
  body{font-family:'Cairo',system-ui,sans-serif;margin:0;background:#f2ede5;color:var(--ink)}
  .bar{max-width:340px;margin:16px auto 0;display:flex;gap:8px;align-items:center}
  .bar button{font-family:inherit;font-size:14px;font-weight:700;border:0;border-radius:10px;padding:11px 18px;background:#1e5d4f;color:#fff;cursor:pointer}
  .bar span{font-size:12px;color:var(--muted)}
  .paper{width:302px;margin:12px auto;background:#fff;padding:18px 16px 22px;box-shadow:0 6px 24px -18px #000;border-radius:6px}
  .v{text-align:center;font-weight:700;font-size:19px;margin:0}
  .s{text-align:center;font-size:11px;color:var(--muted);margin:2px 0 12px}
  .meta{display:flex;justify-content:space-between;font-size:11.5px;margin:2px 0}
  .meta b{font-weight:600}
  table{width:100%;border-collapse:collapse;margin:10px 0 6px;font-size:12px}
  th{font-size:10.5px;color:var(--muted);font-weight:600;text-align:right;border-bottom:1px dashed #d8cfc2;padding-bottom:5px}
  td{padding:5px 0;border-bottom:1px solid #f2ece3}
  td.q{width:24px;color:#8a7f73}
  td.p{width:58px;text-align:left;font-weight:600}
  .tot{display:flex;justify-content:space-between;font-size:15px;font-weight:700;margin-top:10px;padding-top:9px;border-top:1px dashed #d8cfc2}
  .pay{text-align:center;font-size:11px;color:var(--muted);margin-top:12px}
  .thx{text-align:center;font-size:11px;margin-top:6px}
  @media print{
    @page{size:80mm auto;margin:4mm}
    body{background:#fff}
    .bar{display:none}
    .paper{width:auto;margin:0;box-shadow:none;padding:0;border-radius:0}
  }
</style></head><body>
<div class="bar"><button onclick="window.print()">اطبع</button><span>أو استخدم أمر الطباعة في المتصفح (80mm)</span></div>
<div class="paper">
  <p class="v">${state.menu.venue.name}</p>
  <p class="s">${state.menu.venue.tagline}</p>
  <div class="meta"><span>ترابيزة</span><b dir="ltr">${o.table}</b></div>
  <div class="meta"><span>طلب رقم</span><b dir="ltr">${o.num}</b></div>
  <div class="meta"><span>الوقت</span><b dir="ltr">${t}</b></div>
  <table><thead><tr><th></th><th>الصنف</th><th style="text-align:left">ج.م</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <div class="tot"><span>الإجمالي</span><span>${o.total} ج.م</span></div>
  <p class="pay">الدفع كاش</p>
  <p class="thx">شكرًا — نورتنا</p>
</div></body></html>`;
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const staff = isStaff(req);

  try {
    // ---- pages ----
    if (p === '/cashier') {
      if (!staff) return serveFile(res, path.join(PUB, 'login.html'), 'text/html; charset=utf-8');
      return serveFile(res, path.join(PUB, 'cashier.html'), 'text/html; charset=utf-8');
    }
    if (p === '/kitchen') {
      if (!staff) return serveFile(res, path.join(PUB, 'login.html'), 'text/html; charset=utf-8');
      return serveFile(res, path.join(PUB, 'kitchen.html'), 'text/html; charset=utf-8');
    }
    if (p === '/menu-admin') {
      if (!staff) return serveFile(res, path.join(PUB, 'login.html'), 'text/html; charset=utf-8');
      return serveFile(res, path.join(PUB, 'menu-admin.html'), 'text/html; charset=utf-8');
    }
    if (p === '/t/' || p.startsWith('/t/')) return serveFile(res, path.join(PUB, 'customer.html'), 'text/html; charset=utf-8');
    if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }

    // ---- staff auth ----
    if (p === '/api/login' && req.method === 'POST') {
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      if (tooMany(ip)) return json(res, 429, { error: 'too_many' });
      const b = await readBody(req);
      const pin = String(b.pin || '').replace(/\s/g, '');
      if (pin !== PIN) { countMiss(ip); return json(res, 401, { error: 'bad_pin' }); }
      attempts.delete(ip);
      return json(res, 200, { ok: true }, { 'set-cookie': sessionCookie(req) });
    }
    if (p === '/api/logout' && req.method === 'POST') {
      return json(res, 200, { ok: true }, { 'set-cookie': 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
    }

    if (p === '/print/' || p.startsWith('/print/')) {
      if (!staff) { res.writeHead(302, { location: '/cashier' }); return res.end(); }
      const o = state.orders.find(x => x.id === p.split('/print/')[1]);
      if (!o) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('الفاتورة مش موجودة'); }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(receiptHtml(o));
    }

    // ---- public API ----
    if (p === '/api/menu') {
      const table = url.searchParams.get('table') || '';
      return json(res, 200, { ...customerMenu(), table });
    }

    if (p === '/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no'
      });
      res.write('retry: 2000\n\n');
      const entry = { res, staff };
      clients.add(entry);
      res.write(`event: hello\ndata: ${JSON.stringify({ ok: true, staff })}\n\n`);
      if (staff) res.write(`event: orders\ndata: ${JSON.stringify({ orders: ordersOut(), fresh: null })}\n\n`);
      req.on('close', () => clients.delete(entry));
      return;
    }

    if (p === '/api/order' && req.method === 'POST') {
      const body = await readBody(req);
      const table = String(body.table || '').slice(0, 8);
      const lines = Array.isArray(body.items) ? body.items : [];
      const out = [], gone = [], unknown = [];
      for (const l of lines) {
        const m = ALL.get(String(l.id));
        const qty = Math.max(1, Math.min(20, parseInt(l.qty, 10) || 1));
        if (!m) { unknown.push(String(l.id)); continue; }
        if (state.soldOut[m.id]) { gone.push(m.name); continue; }
        out.push({ id: m.id, name: m.name, price: m.price, qty });
      }
      if (gone.length) return json(res, 409, { error: 'sold_out', items: gone, soldOut: Object.keys(state.soldOut) });
      if (!out.length) return json(res, 400, { error: 'empty', unknown });
      const total = out.reduce((a, i) => a + i.price * i.qty, 0);
      const order = {
        id: crypto.randomUUID(), num: ++state.seq, table, items: out, total,
        status: 'pending', createdAt: new Date().toISOString(), approvedAt: null, readyAt: null, paidAt: null
      };
      state.orders.push(order); save();
      broadcast('orders', { orders: ordersOut(), fresh: order.id }, true);
      return json(res, 201, { order: ordersOut().find(o => o.id === order.id) });
    }

    // ---- staff API ----
    if (p.startsWith('/api/orders') || p.startsWith('/api/admin/') || p === '/api/items/soldout') {
      if (!staff) return json(res, 401, { error: 'login_required' });
    }

    if (p === '/api/admin/menu') return json(res, 200, adminMenu());
    if (p === '/api/orders') return json(res, 200, { orders: ordersOut() });

    const status = p.match(/^\/api\/orders\/([^/]+)\/status$/);
    if (status && req.method === 'POST') {
      const o = state.orders.find(x => x.id === status[1]);
      if (!o) return json(res, 404, { error: 'not_found' });
      const b = await readBody(req);
      const next = String(b.status || '');
      const allowed = { pending: ['approved'], approved: ['ready', 'paid'], ready: ['paid'], paid: [] };
      if (!(allowed[o.status] || []).includes(next)) return json(res, 409, { error: 'bad_transition', from: o.status, to: next });
      o.status = next;
      if (next === 'approved') o.approvedAt = new Date().toISOString();
      if (next === 'ready') o.readyAt = new Date().toISOString();
      if (next === 'paid') o.paidAt = new Date().toISOString();
      save();
      broadcast('orders', { orders: ordersOut(), fresh: null }, true);
      return json(res, 200, { order: ordersOut().find(x => x.id === o.id) });
    }

    if (p === '/api/admin/item' && req.method === 'POST') {
      const b = await readBody(req);
      const sec = state.menu.sections.find(x => x.id === String(b.sectionId || ''));
      if (!sec) return json(res, 404, { error: 'unknown_section' });
      const name = String(b.name || '').trim().slice(0, 80);
      const price = Math.max(0, Math.min(100000, parseInt(b.price, 10) || 0));
      const desc = String(b.desc || '').trim().slice(0, 120);
      if (!name) return json(res, 400, { error: 'name_required' });
      let item = b.id ? sec.items.find(i => i.id === String(b.id)) : null;
      if (b.id && !item) return json(res, 404, { error: 'unknown_item' });
      if (item) { item.name = name; item.price = price; item.desc = desc; }
      else { item = { id: 'n' + newId(), name, price, desc }; sec.items.push(item); }
      state.menuVersion++; indexMenu(); save();
      broadcast('menu', { soldOut: Object.keys(state.soldOut), version: state.menuVersion }, false);
      return json(res, 200, { item, menu: adminMenu() });
    }

    if (p === '/api/admin/item' && req.method === 'DELETE') {
      const b = await readBody(req);
      const id = String(b.id || '');
      let removed = false;
      state.menu.sections.forEach(sec => {
        const i = sec.items.findIndex(x => x.id === id);
        if (i >= 0) { sec.items.splice(i, 1); removed = true; }
      });
      if (!removed) return json(res, 404, { error: 'unknown_item' });
      delete state.soldOut[id];
      state.menuVersion++; indexMenu(); save();
      broadcast('menu', { soldOut: Object.keys(state.soldOut), version: state.menuVersion }, false);
      return json(res, 200, { removed: id });
    }

    if (p === '/api/admin/section' && req.method === 'POST') {
      const b = await readBody(req);
      const name = String(b.name || '').trim().slice(0, 40);
      if (!name) return json(res, 400, { error: 'name_required' });
      const sec = { id: 's' + newId(), name, items: [] };
      state.menu.sections.push(sec);
      state.menuVersion++; save();
      broadcast('menu', { soldOut: Object.keys(state.soldOut), version: state.menuVersion }, false);
      return json(res, 200, { section: sec });
    }

    if (p === '/api/items/soldout' && req.method === 'POST') {
      const body = await readBody(req);
      const id = String(body.id || '');
      if (!ALL.has(id)) return json(res, 404, { error: 'unknown_item' });
      if (body.soldOut) state.soldOut[id] = true; else delete state.soldOut[id];
      save();
      broadcast('menu', { soldOut: Object.keys(state.soldOut), version: state.menuVersion }, false);
      return json(res, 200, { id, soldOut: !!state.soldOut[id], soldOutList: Object.keys(state.soldOut) });
    }

    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
  } catch (e) {
    console.error('ERR', e);
    json(res, 500, { error: 'server_error', message: e.message });
  }
});

server.listen(PORT, () => console.log('table-order on http://127.0.0.1:' + PORT));
