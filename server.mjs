/**
 * ОСЬ — автосервис. Бэкенд: HTTP + SQLite, без внешних зависимостей.
 * Клиенты входят по телефону, владелец — в админку по паролю.
 * Запуск: node server.mjs [порт]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const PORT = Number(process.argv[2] || process.env.PORT || 4321);
const ROOT = process.cwd();
const DB_FILE = path.join(ROOT, 'data', 'os.db');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'os-admin';
const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TG_CHAT = process.env.TELEGRAM_CHAT_ID || '';

// Показывать код входа в ответе API можно только осознанно: без SMS-провайдера
// иначе демо не проверить. В продакшене SHOW_DEMO_CODE=0.
const SHOW_DEMO_CODE = process.env.SHOW_DEMO_CODE
  ? process.env.SHOW_DEMO_CODE === '1'
  : process.env.NODE_ENV !== 'production';

fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });

/* ── База ─────────────────────────────────────────────────── */
const db = new DatabaseSync(DB_FILE);

// если база осталась от старой схемы — пересоздаём (демо-данные одноразовые)
{
  const cols = db.prepare('PRAGMA table_info(bookings)').all().map((c) => c.name);
  if (cols.length && !cols.includes('client_id')) {
    db.exec('DROP TABLE IF EXISTS bookings; DROP TABLE IF EXISTS history; DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS clients;');
    console.log('схема устарела — таблицы пересозданы');
  }
}

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS clients (
    id         TEXT PRIMARY KEY,
    phone      TEXT UNIQUE NOT NULL,
    name       TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    client_id  TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id  TEXT NOT NULL,
    service    TEXT NOT NULL,
    car        TEXT NOT NULL,
    plate      TEXT DEFAULT '',
    date       TEXT NOT NULL,
    slot       TEXT NOT NULL,
    note       TEXT DEFAULT '',
    status     INTEGER NOT NULL DEFAULT 0,
    master     TEXT NOT NULL DEFAULT 'Дмитрий Соколов',
    created_at TEXT NOT NULL,
    UNIQUE (date, slot)
  );
  CREATE TABLE IF NOT EXISTS history (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT NOT NULL,
    service   TEXT NOT NULL,
    car       TEXT NOT NULL,
    date      TEXT NOT NULL,
    sum       INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS auth_codes (
    phone    TEXT PRIMARY KEY,
    hash     TEXT NOT NULL,
    expires  INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    sent_at  INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    action     TEXT NOT NULL,
    phone_mask TEXT DEFAULT '',
    ip         TEXT DEFAULT '',
    at         TEXT NOT NULL
  );
`);

const SERVICES = [
  { id: 'to', name: 'ТО по регламенту', price: 'от 4 900 ₽', dur: '1–2 часа' },
  { id: 'diag', name: 'Компьютерная диагностика', price: '1 500 ₽', dur: '40 минут' },
  { id: 'brakes', name: 'Тормозная система', price: 'от 3 800 ₽', dur: '2 часа' },
  { id: 'tires', name: 'Шиномонтаж и балансировка', price: '2 400 ₽', dur: '45 минут' },
  { id: 'electric', name: 'Электрика и датчики', price: 'от 2 200 ₽', dur: 'от 1 часа' },
  { id: 'ac', name: 'Кондиционер', price: '3 100 ₽', dur: '1 час' }
];
const HOURS = ['09:00', '10:30', '12:00', '13:30', '15:00', '16:30', '18:00'];
const STATUSES = ['Принят', 'Диагностика', 'В работе', 'Готово'];
const MASTER = 'Дмитрий Соколов';

const busyBySchedule = (date, slot) => {
  const di = Math.round((new Date(date) - new Date()) / 864e5);
  const si = HOURS.indexOf(slot);
  return ((di * 5 + si * 3 + 2) % 7) === 0;
};

/* ── Утилиты ──────────────────────────────────────────────── */
const json = (res, code, data, extra) => {
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store', ...(extra || {})
  });
  res.end(JSON.stringify(data));
};

const cookie = (name, value, maxAge = 31536000) =>
  `${name}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax; HttpOnly`;

function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  return out;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 32_768) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}

const normalizePhone = (v) => String(v || '').replace(/[^\d+]/g, '').replace(/^8/, '+7').replace(/^7/, '+7');

const maskPhone = (p) => {
  const d = String(p).replace(/\D/g, '');
  return d.length >= 11 ? `+${d[0]} ${d.slice(1, 4)} ***-**-${d.slice(-2)}` : '***';
};

const auditLog = (action, phone = '', ip = '') => {
  try {
    db.prepare('INSERT INTO audit (action, phone_mask, ip, at) VALUES (?, ?, ?, ?)')
      .run(action, phone ? maskPhone(phone) : '', ip, new Date().toISOString());
  } catch {}
};

// простой лимит: не больше 8 попыток входа за 10 минут с одного IP
const rl = new Map();
function limited(ip) {
  const now = Date.now();
  const rec = rl.get(ip) || { n: 0, until: now + 600e3 };
  if (now > rec.until) { rec.n = 0; rec.until = now + 600e3; }
  rec.n += 1;
  rl.set(ip, rec);
  return rec.n > 8;
}
const clientIp = (req) => (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
  || req.socket.remoteAddress || 'local';

function currentClient(req) {
  const token = cookies(req).os_session;
  if (!token) return null;
  const s = db.prepare('SELECT client_id FROM sessions WHERE token = ?').get(token);
  if (!s) return null;
  return db.prepare('SELECT * FROM clients WHERE id = ?').get(s.client_id) || null;
}

const isAdmin = (req) => cookies(req).os_admin === 'yes';

/* ── Уведомление владельцу ────────────────────────────────── */
async function notifyOwner(booking, client) {
  const svc = SERVICES.find((s) => s.id === booking.service);
  const text =
    `🚗 Новая запись\n` +
    `${svc ? svc.name : booking.service}\n` +
    `${booking.car}${booking.plate ? ', ' + booking.plate : ''}\n` +
    `${booking.date} в ${booking.slot}\n` +
    `Клиент: ${client.phone}${client.name ? ' (' + client.name + ')' : ''}` +
    (booking.note ? `\nКомментарий: ${booking.note}` : '');

  // в консоль — только маскированный номер, полный уходит владельцу в Telegram
  console.log(`[новая запись] №${booking.id}, ${booking.date} ${booking.slot}, клиент ${maskPhone(client.phone)}`);

  if (!TG_TOKEN || !TG_CHAT) return { sent: false, reason: 'telegram не настроен' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT, text, disable_web_page_preview: true })
    });
    return { sent: r.ok };
  } catch (e) {
    return { sent: false, reason: String(e.message).slice(0, 60) };
  }
}

/* ── API ──────────────────────────────────────────────────── */
async function api(req, res, url) {
  const seg = url.pathname.replace(/^\/api\/?/, '');
  const method = req.method;

  /* услуги и слоты — публичные */
  if (method === 'GET' && seg === 'services') return json(res, 200, { services: SERVICES });

  if (method === 'GET' && seg === 'slots') {
    const date = url.searchParams.get('date') || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(res, 400, { error: 'bad date' });
    const taken = new Set(db.prepare('SELECT slot FROM bookings WHERE date = ?').all(date).map((r) => r.slot));
    return json(res, 200, {
      date,
      slots: HOURS.map((time) => ({ time, free: !taken.has(time) && !busyBySchedule(date, time) }))
    });
  }

  /* ── вход клиента: телефон + код ── */
  if (method === 'POST' && seg === 'auth/request-code') {
    const ip = clientIp(req);
    if (limited(ip)) return json(res, 429, { error: 'too many', message: 'Слишком много попыток. Подождите 10 минут.' });

    const body = await readBody(req).catch(() => ({}));
    const phone = normalizePhone(body.phone);
    if (phone.replace(/\D/g, '').length < 11) {
      return json(res, 400, { error: 'bad phone', message: 'Введите телефон полностью' });
    }

    const code = String(crypto.randomInt(100000, 999999));
    const hash = crypto.createHash('sha256').update(code + phone).digest('hex');
    const now = Date.now();
    db.prepare(`
      INSERT INTO auth_codes (phone, hash, expires, attempts, sent_at) VALUES (?, ?, ?, 0, ?)
      ON CONFLICT(phone) DO UPDATE SET hash = excluded.hash, expires = excluded.expires, attempts = 0, sent_at = excluded.sent_at
    `).run(phone, hash, now + 5 * 60e3, now);

    auditLog('code_requested', phone, ip);
    console.log(`[код входа] ${maskPhone(phone)} → ${code} (действует 5 минут)`);

    // В демо код возвращается в ответе, потому что SMS-провайдера нет.
    // В продакшене эту строку убирают и подключают отправку по SMS.
    const demo = SHOW_DEMO_CODE ? { demoCode: code } : {};
    return json(res, 200, { ok: true, ...demo, message: 'Код отправлен' });
  }

  if (method === 'POST' && seg === 'auth/verify') {
    const ip = clientIp(req);
    if (limited(ip)) return json(res, 429, { error: 'too many', message: 'Слишком много попыток. Подождите 10 минут.' });

    const body = await readBody(req).catch(() => ({}));
    const phone = normalizePhone(body.phone);
    const code = String(body.code || '').replace(/\D/g, '');
    const row = db.prepare('SELECT * FROM auth_codes WHERE phone = ?').get(phone);

    if (!row) return json(res, 400, { error: 'no_code', message: 'Сначала запросите код' });
    if (Date.now() > row.expires) return json(res, 400, { error: 'expired', message: 'Код истёк, запросите новый' });
    if (row.attempts >= 5) return json(res, 429, { error: 'too many', message: 'Слишком много попыток по этому коду' });

    const hash = crypto.createHash('sha256').update(code + phone).digest('hex');
    if (hash !== row.hash) {
      db.prepare('UPDATE auth_codes SET attempts = attempts + 1 WHERE phone = ?').run(phone);
      auditLog('code_failed', phone, ip);
      return json(res, 401, { error: 'bad_code', message: 'Неверный код' });
    }

    db.prepare('DELETE FROM auth_codes WHERE phone = ?').run(phone);

    let client = db.prepare('SELECT * FROM clients WHERE phone = ?').get(phone);
    if (!client) {
      const id = crypto.randomUUID();
      db.prepare('INSERT INTO clients (id, phone, name, created_at) VALUES (?, ?, ?, ?)')
        .run(id, phone, String(body.name || '').slice(0, 60), new Date().toISOString());
      client = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
    }

    db.prepare('DELETE FROM sessions WHERE client_id = ?').run(client.id);
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions (token, client_id, created_at) VALUES (?, ?, ?)')
      .run(token, client.id, new Date().toISOString());

    auditLog('login_ok', phone, ip);
    return json(res, 200, { client: { phone: client.phone, name: client.name } },
      { 'set-cookie': cookie('os_session', token) });
  }

  if (method === 'POST' && seg === 'auth/logout') {
    const token = cookies(req).os_session;
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return json(res, 200, { ok: true }, { 'set-cookie': cookie('os_session', '', 0) });
  }

  if (method === 'GET' && seg === 'me') {
    const c = currentClient(req);
    return json(res, 200, { client: c ? { phone: c.phone, name: c.name } : null });
  }

  /* ── заявки клиента ── */
  if (method === 'GET' && seg === 'bookings') {
    const c = currentClient(req);
    if (!c) return json(res, 401, { error: 'unauthorized' });
    const bookings = db.prepare('SELECT * FROM bookings WHERE client_id = ? ORDER BY date, slot').all(c.id);
    const history = db.prepare('SELECT * FROM history WHERE client_id = ? ORDER BY date DESC').all(c.id)
      .map((h) => ({ ...h, date: h.date.slice(0, 10) }));
    return json(res, 200, {
      bookings: bookings.map((b) => ({ ...b, statusName: STATUSES[b.status] })),
      history
    });
  }

  if (method === 'POST' && seg === 'bookings') {
    const body = await readBody(req).catch(() => null);
    if (!body) return json(res, 400, { error: 'bad body' });

    // согласие на обработку персональных данных — обязательно
    if (body.consent !== true) {
      return json(res, 400, { error: 'consent_required', message: 'Нужно согласие на обработку данных' });
    }

    const phone = normalizePhone(body.phone);
    if (phone.replace(/\D/g, '').length < 11) {
      return json(res, 400, { error: 'bad phone', message: 'Укажите телефон' });
    }

    const service = SERVICES.find((s) => s.id === body.serviceId);
    if (!service) return json(res, 400, { error: 'unknown service' });
    if (!body.car || String(body.car).trim().length < 2) return json(res, 400, { error: 'car required' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || '')) return json(res, 400, { error: 'date required' });
    if (!HOURS.includes(body.slot)) return json(res, 400, { error: 'slot required' });

    let client = db.prepare('SELECT * FROM clients WHERE phone = ?').get(phone);
    if (!client) {
      const id = crypto.randomUUID();
      db.prepare('INSERT INTO clients (id, phone, name, created_at) VALUES (?, ?, ?, ?)')
        .run(id, phone, '', new Date().toISOString());
      client = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
    }

    try {
      const info = db.prepare(`
        INSERT INTO bookings (client_id, service, car, plate, date, slot, note, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
      `).run(client.id, service.id, String(body.car).trim().slice(0, 80),
        String(body.plate || '').trim().slice(0, 16), body.date, body.slot,
        String(body.note || '').trim().slice(0, 400), new Date().toISOString());

      const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid);
      auditLog('booking_created', phone, clientIp(req));
      const delivered = await notifyOwner(row, client);
      return json(res, 201, { booking: { ...row, statusName: STATUSES[row.status] }, notified: delivered });
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) return json(res, 409, { error: 'slot_taken' });
      return json(res, 500, { error: 'db error' });
    }
  }

  /* ── удаление своих данных ── */
  if (method === 'DELETE' && seg === 'me') {
    const c = currentClient(req);
    if (!c) return json(res, 401, { error: 'unauthorized' });
    db.prepare('DELETE FROM bookings WHERE client_id = ?').run(c.id);
    db.prepare('DELETE FROM history WHERE client_id = ?').run(c.id);
    db.prepare('DELETE FROM sessions WHERE client_id = ?').run(c.id);
    db.prepare('DELETE FROM clients WHERE id = ?').run(c.id);
    auditLog('data_deleted', c.phone, clientIp(req));
    return json(res, 200, { ok: true }, { 'set-cookie': cookie('os_session', '', 0) });
  }

  const cancel = seg.match(/^bookings\/(\d+)$/);
  if (method === 'DELETE' && cancel) {
    const c = currentClient(req);
    if (!c) return json(res, 401, { error: 'unauthorized' });
    const row = db.prepare('SELECT * FROM bookings WHERE id = ? AND client_id = ?').get(Number(cancel[1]), c.id);
    if (!row) return json(res, 404, { error: 'not found' });
    db.prepare('DELETE FROM bookings WHERE id = ?').run(row.id);
    return json(res, 200, { ok: true });
  }

  /* ── админка владельца ── */
  if (method === 'POST' && seg === 'admin/login') {
    const body = await readBody(req).catch(() => ({}));
    if (String(body.password || '') !== ADMIN_PASSWORD) {
      return json(res, 401, { error: 'bad password', message: 'Неверный пароль' });
    }
    return json(res, 200, { ok: true }, { 'set-cookie': cookie('os_admin', 'yes', 86400) });
  }

  if (method === 'POST' && seg === 'admin/logout') {
    return json(res, 200, { ok: true }, { 'set-cookie': cookie('os_admin', '', 0) });
  }

  if (method === 'GET' && seg === 'admin/me') return json(res, 200, { admin: isAdmin(req) });

  if (method === 'GET' && seg === 'admin/bookings') {
    if (!isAdmin(req)) return json(res, 401, { error: 'unauthorized' });
    const date = url.searchParams.get('date');
    const rows = date
      ? db.prepare(`
          SELECT b.*, c.phone, c.name AS client_name FROM bookings b
          JOIN clients c ON c.id = b.client_id WHERE b.date = ? ORDER BY b.slot
        `).all(date)
      : db.prepare(`
          SELECT b.*, c.phone, c.name AS client_name FROM bookings b
          JOIN clients c ON c.id = b.client_id ORDER BY b.date DESC, b.slot LIMIT 100
        `).all();
    const today = new Date().toISOString().slice(0, 10);
    const todayCount = db.prepare('SELECT COUNT(*) AS c FROM bookings WHERE date = ?').get(today).c;
    const total = db.prepare('SELECT COUNT(*) AS c FROM bookings').get().c;
    return json(res, 200, {
      bookings: rows.map((b) => ({ ...b, statusName: STATUSES[b.status] })),
      stats: { today: todayCount, total }
    });
  }

  const patch = seg.match(/^admin\/bookings\/(\d+)$/);
  if (method === 'PATCH' && patch) {
    if (!isAdmin(req)) return json(res, 401, { error: 'unauthorized' });
    const body = await readBody(req).catch(() => ({}));
    const status = Number(body.status);
    if (!Number.isInteger(status) || status < 0 || status > 3) return json(res, 400, { error: 'bad status' });
    const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(patch[1]));
    if (!row) return json(res, 404, { error: 'not found' });
    db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run(status, row.id);
    return json(res, 200, { ok: true, status, statusName: STATUSES[status] });
  }

  return json(res, 404, { error: 'unknown endpoint' });
}

/* ── Статика ──────────────────────────────────────────────── */
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon'
};

function staticFile(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  if (rel === '/admin') rel = '/admin.html';
  if (rel === '/privacy') rel = '/privacy.html';
  const file = path.join(ROOT, 'public', rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end('forbidden'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('404'); return; }
    const ext = path.extname(file).toLowerCase();

    // для превью в мессенджерах картинка должна быть абсолютной
    if (ext === '.html') {
      const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0];
      const host = req.headers.host || `127.0.0.1:${PORT}`;
      const base = `${proto}://${host}`;
      let html = data.toString('utf8');
      html = html.replace('content="img/hero.jpg"', `content="${base}/img/hero.jpg"`);
      html = html.replace('<meta property="og:type" content="website" />',
        `<meta property="og:type" content="website" />\n<meta property="og:url" content="${base}/" />`);
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
      res.end(html);
      return;
    }

    res.writeHead(200, {
      'content-type': TYPES[ext] || 'application/octet-stream',
      'cache-control': 'public, max-age=3600'
    });
    res.end(data);
  });
}

/* ── Сервер ───────────────────────────────────────────────── */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname.startsWith('/api/')) {
    try { await api(req, res, url); }
    catch (e) { console.error(e); json(res, 500, { error: 'server error' }); }
    return;
  }
  if (url.pathname === '/health') {
    return json(res, 200, {
      ok: true,
      bookings: db.prepare('SELECT COUNT(*) AS c FROM bookings').get().c,
      clients: db.prepare('SELECT COUNT(*) AS c FROM clients').get().c,
      telegram: Boolean(TG_TOKEN && TG_CHAT)
    });
  }
  staticFile(req, res, url);
});

// На хостинге (есть PORT) слушаем 0.0.0.0, локально — только петлю
const HOST = process.env.PORT ? '0.0.0.0' : '127.0.0.1';

server.listen(PORT, HOST, () => {
  console.log(`ОСЬ: http://${HOST}:${PORT}   админка: /admin   пароль: ${ADMIN_PASSWORD}`);
  if (!TG_TOKEN) console.log('Telegram не настроен: уведомления идут только в консоль сервера.');
  if (SHOW_DEMO_CODE) console.log('Демо-режим: код входа возвращается в ответе API и печатается в лог. Для продакшена SHOW_DEMO_CODE=0.');
});
