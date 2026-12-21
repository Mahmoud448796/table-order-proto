const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const MENU = require('./menu.js');

const PORT = process.env.PORT || 4173;
const DATA = path.join(__dirname, 'data.json');
const PUB = __dirname;

// ---------- state ----------
let state = { soldOut: {}, orders: [], seq: 100 };
try { if (fs.existsSync(DATA)) state = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch (e) { console.error('data load failed', e.message); }
function save() { fs.writeFile(DATA, JSON.stringify(state, null, 1), () => {}); }

const ALL = new Map();
for (const s of MENU.sections) for (const it of s.items) ALL.set(it.id, { ...it, section: s.name });

// ---------- sse ----------
const clients = new Set();
function broadcast(event, data) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) { try { res.write(frame); } catch (e) { clients.delete(res); } }
}
setInterval(() => { for (const res of clients) { try { res.write(': ping\n\n'); } catch (e) { clients.delete(res); } } }, 20000).unref();

// ---------- views ----------
function customerMenu() {
  return {
    venue: MENU.venue,
    sections: MENU.sections.map(s => ({
      id: s.id, name: s.name,
      items: s.items.filter(it => !state.soldOut[it.id])
        .map(it => ({ id: it.id, name: it.name, desc: it.desc, price: it.price }))
    })).filter(s => s.items.length)
  };
}
function adminMenu() {
  return {
    venue: MENU.venue,
    sections: MENU.sections.map(s => ({
      id: s.id, name: s.name,
      items: s.items.map(it => ({ id: it.id, name: it.name, price: it.price, soldOut: !!state.soldOut[it.id] }))
    }))
  };
}
function ordersOut() {
  return state.orders.slice(-40).map(o => ({
    id: o.id, num: o.num, table: o.table, items: o.items, total: o.total,
    status: o.status, createdAt: o.createdAt, approvedAt: o.approvedAt || null
  }));
}

// ---------- helpers ----------
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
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

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  try {
    if (p === '/t/' || p.startsWith('/t/')) {
      return serveFile(res, path.join(PUB, 'customer.html'), 'text/html; charset=utf-8');
    }
    if (p === '/cashier') return serveFile(res, path.join(PUB, 'cashier.html'), 'text/html; charset=utf-8');
    if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }

    if (p === '/api/menu') {
      const table = url.searchParams.get('table') || '';
      return json(res, 200, { ...customerMenu(), table });
    }
    if (p === '/api/admin/menu') return json(res, 200, adminMenu());
    if (p === '/api/orders') return json(res, 200, { orders: ordersOut() });

    if (p === '/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no'
      });
      res.write('retry: 2000\n\n');
      clients.add(res);
      res.write(`event: hello\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      req.on('close', () => clients.delete(res));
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
        status: 'pending', createdAt: new Date().toISOString(), approvedAt: null
      };
      state.orders.push(order); save();
      broadcast('orders', { orders: ordersOut(), fresh: order.id });
      return json(res, 201, { order: ordersOut().find(o => o.id === order.id) });
    }

    const approve = p.match(/^\/api\/orders\/([^/]+)\/approve$/);
    if (approve && req.method === 'POST') {
      const o = state.orders.find(x => x.id === approve[1]);
      if (!o) return json(res, 404, { error: 'not_found' });
      if (o.status !== 'approved') { o.status = 'approved'; o.approvedAt = new Date().toISOString(); save(); }
      broadcast('orders', { orders: ordersOut(), fresh: null });
      return json(res, 200, { order: ordersOut().find(x => x.id === o.id) });
    }

    if (p === '/api/items/soldout' && req.method === 'POST') {
      const body = await readBody(req);
      const id = String(body.id || '');
      if (!ALL.has(id)) return json(res, 404, { error: 'unknown_item' });
      if (body.soldOut) state.soldOut[id] = true; else delete state.soldOut[id];
      save();
      broadcast('menu', { soldOut: Object.keys(state.soldOut) });
      return json(res, 200, { id, soldOut: !!state.soldOut[id], soldOutList: Object.keys(state.soldOut) });
    }

    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
  } catch (e) {
    console.error('ERR', e);
    json(res, 500, { error: 'server_error', message: e.message });
  }
});

server.listen(PORT, () => console.log('fanous on http://127.0.0.1:' + PORT));
