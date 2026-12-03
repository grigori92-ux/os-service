/**
 * ОСЬ — автосервис. API на Cloudflare Workers + D1 (SQLite).
 * Статику отдаёт привязка ASSETS, сюда приходят только /api/* и /health.
 */

const SERVICES = [
  /* @services:begin (генерируется rebrand.mjs из client.json) */
  { id: 'to', name: 'ТО по регламенту', price: 'от 4 900 ₽', dur: '1–2 часа' },
  { id: 'diag', name: 'Компьютерная диагностика', price: '1 500 ₽', dur: '40 минут' },
  { id: 'brakes', name: 'Тормозная система', price: 'от 3 800 ₽', dur: '2 часа' },
  { id: 'tires', name: 'Шиномонтаж и балансировка', price: '2 400 ₽', dur: '45 минут' },
  { id: 'electric', name: 'Электрика и датчики', price: 'от 2 200 ₽', dur: 'от 1 часа' },
  { id: 'ac', name: 'Кондиционер', price: '3 100 ₽', dur: '1 час' }
  /* @services:end */
];
const HOURS = ['09:00', '10:30', '12:00', '13:30', '15:00', '16:30', '18:00'];
const STATUSES = ['Принят', 'Диагностика', 'В работе', 'Готово'];

/* ── утилиты ─────────────────────────────────────────────── */
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, authorization',
  'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'access-control-max-age': '86400'
};

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS, ...headers }
  });

const setCookie = (name, value, maxAge = 31536000) =>
  `${name}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax; HttpOnly; Secure`;

const parseCookies = (req) => {
  const out = {};
  (req.headers.get('cookie') || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  return out;
};

const normalizePhone = (v) => String(v || '').replace(/[^\d+]/g, '').replace(/^8/, '+7').replace(/^7/, '+7');

const maskPhone = (p) => {
  const d = String(p).replace(/\D/g, '');
  return d.length >= 11 ? `+${d[0]} ${d.slice(1, 4)} ***-**-${d.slice(-2)}` : '***';
};

const sha256 = async (text) => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

const uuid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();
const todayIso = () => new Date().toISOString().slice(0, 10);

const busyBySchedule = (date, slot) => {
  const di = Math.round((new Date(date) - new Date(todayIso())) / 864e5);
  const si = HOURS.indexOf(slot);
  return ((di * 5 + si * 3 + 2) % 7) === 0;
};

async function audit(env, action, phone, ip) {
  try {
    await env.DB.prepare('INSERT INTO audit (action, phone_mask, ip, at) VALUES (?, ?, ?, ?)')
      .bind(action, phone ? maskPhone(phone) : '', ip, nowIso()).run();
  } catch {}
}

// не больше 8 попыток входа за 10 минут с одного адреса
async function limited(env, ip) {
  const since = new Date(Date.now() - 600e3).toISOString();
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM audit WHERE ip = ? AND at > ? AND action IN ('code_requested','code_failed','login_ok')`
  ).bind(ip, since).first();
  return (row?.c || 0) >= 8;
}

/* ── уведомление владельцу ───────────────────────────────── */
async function notifyOwner(env, booking, client) {
  const svc = SERVICES.find((s) => s.id === booking.service);
  const text =
    `🚗 Новая запись\n${svc ? svc.name : booking.service}\n` +
    `${booking.car}${booking.plate ? ', ' + booking.plate : ''}\n` +
    `${booking.date} в ${booking.slot}\nКлиент: ${client.phone}` +
    (booking.note ? `\nКомментарий: ${booking.note}` : '');

  const token = env.TELEGRAM_BOT_TOKEN;
  const chat = env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return { sent: false, reason: 'telegram не настроен' };

  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true })
    });
    return { sent: r.ok };
  } catch (e) {
    return { sent: false, reason: String(e.message).slice(0, 60) };
  }
}

/* ── сессии ──────────────────────────────────────────────── */
const bearer = (req) => {
  const h = req.headers.get('authorization') || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
};

async function currentClient(env, req) {
  const token = bearer(req) || parseCookies(req).os_session;
  if (!token) return null;
  const row = await env.DB.prepare(
    'SELECT c.* FROM sessions s JOIN clients c ON c.id = s.client_id WHERE s.token = ?'
  ).bind(token).first();
  return row || null;
}

async function isAdmin(req, env) {
  if (parseCookies(req).os_admin === 'yes') return true;
  const t = bearer(req);
  if (!t || !t.startsWith('adm_')) return false;
  const row = await env.DB.prepare('SELECT token FROM sessions WHERE token = ? AND client_id = ?').bind(t, 'admin').first();
  return Boolean(row);
}

/* ── API ─────────────────────────────────────────────────── */
async function api(req, env, url) {
  const seg = url.pathname.replace(/^\/api\/?/, '');
  const method = req.method;
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const showDemoCode = env.SHOW_DEMO_CODE === '1';

  if (method === 'GET' && seg === 'services') return json({ services: SERVICES });

  if (method === 'GET' && seg === 'slots') {
    const date = url.searchParams.get('date') || todayIso();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: 'bad date' }, 400);
    const taken = new Set(
      (await env.DB.prepare('SELECT slot FROM bookings WHERE date = ?').bind(date).all()).results.map((r) => r.slot)
    );
    return json({ date, slots: HOURS.map((time) => ({ time, free: !taken.has(time) && !busyBySchedule(date, time) })) });
  }

  /* вход по коду */
  if (method === 'POST' && seg === 'auth/request-code') {
    if (await limited(env, ip)) return json({ error: 'too many', message: 'Слишком много попыток. Подождите 10 минут.' }, 429);

    const body = await req.json().catch(() => ({}));
    const phone = normalizePhone(body.phone);
    if (phone.replace(/\D/g, '').length < 11) return json({ error: 'bad phone', message: 'Введите телефон полностью' }, 400);

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const hash = await sha256(code + phone);
    const now = Date.now();

    await env.DB.prepare(
      `INSERT INTO auth_codes (phone, hash, expires, attempts, sent_at) VALUES (?, ?, ?, 0, ?)
       ON CONFLICT(phone) DO UPDATE SET hash = excluded.hash, expires = excluded.expires, attempts = 0, sent_at = excluded.sent_at`
    ).bind(phone, hash, now + 5 * 60e3, now).run();

    await audit(env, 'code_requested', phone, ip);
    return json({ ok: true, ...(showDemoCode ? { demoCode: code } : {}), message: 'Код отправлен' });
  }

  if (method === 'POST' && seg === 'auth/verify') {
    if (await limited(env, ip)) return json({ error: 'too many', message: 'Слишком много попыток. Подождите 10 минут.' }, 429);

    const body = await req.json().catch(() => ({}));
    const phone = normalizePhone(body.phone);
    const code = String(body.code || '').replace(/\D/g, '');
    const row = await env.DB.prepare('SELECT * FROM auth_codes WHERE phone = ?').bind(phone).first();

    if (!row) return json({ error: 'no_code', message: 'Сначала запросите код' }, 400);
    if (Date.now() > row.expires) return json({ error: 'expired', message: 'Код истёк, запросите новый' }, 400);
    if (row.attempts >= 5) return json({ error: 'too many', message: 'Слишком много попыток по этому коду' }, 429);

    if (await sha256(code + phone) !== row.hash) {
      await env.DB.prepare('UPDATE auth_codes SET attempts = attempts + 1 WHERE phone = ?').bind(phone).run();
      await audit(env, 'code_failed', phone, ip);
      return json({ error: 'bad_code', message: 'Неверный код' }, 401);
    }

    await env.DB.prepare('DELETE FROM auth_codes WHERE phone = ?').bind(phone).run();

    let client = await env.DB.prepare('SELECT * FROM clients WHERE phone = ?').bind(phone).first();
    if (!client) {
      const id = uuid();
      await env.DB.prepare('INSERT INTO clients (id, phone, name, created_at) VALUES (?, ?, ?, ?)')
        .bind(id, phone, '', nowIso()).run();
      client = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
    }

    await env.DB.prepare('DELETE FROM sessions WHERE client_id = ?').bind(client.id).run();
    const token = uuid().replace(/-/g, '') + uuid().replace(/-/g, '');
    await env.DB.prepare('INSERT INTO sessions (token, client_id, created_at) VALUES (?, ?, ?)')
      .bind(token, client.id, nowIso()).run();

    await audit(env, 'login_ok', phone, ip);
    return json({ client: { phone: client.phone, name: client.name }, token }, 200, { 'set-cookie': setCookie('os_session', token) });
  }

  if (method === 'POST' && seg === 'auth/logout') {
    const token = parseCookies(req).os_session;
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
    return json({ ok: true }, 200, { 'set-cookie': setCookie('os_session', '', 0) });
  }

  if (method === 'GET' && seg === 'me') {
    const c = await currentClient(env, req);
    return json({ client: c ? { phone: c.phone, name: c.name } : null });
  }

  if (method === 'DELETE' && seg === 'me') {
    const c = await currentClient(env, req);
    if (!c) return json({ error: 'unauthorized' }, 401);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM bookings WHERE client_id = ?').bind(c.id),
      env.DB.prepare('DELETE FROM history WHERE client_id = ?').bind(c.id),
      env.DB.prepare('DELETE FROM sessions WHERE client_id = ?').bind(c.id),
      env.DB.prepare('DELETE FROM clients WHERE id = ?').bind(c.id)
    ]);
    await audit(env, 'data_deleted', c.phone, ip);
    return json({ ok: true }, 200, { 'set-cookie': setCookie('os_session', '', 0) });
  }

  /* заявки клиента */
  if (method === 'GET' && seg === 'bookings') {
    const c = await currentClient(env, req);
    if (!c) return json({ error: 'unauthorized' }, 401);
    const bookings = (await env.DB.prepare('SELECT * FROM bookings WHERE client_id = ? ORDER BY date, slot').bind(c.id).all()).results;
    const history = (await env.DB.prepare('SELECT * FROM history WHERE client_id = ? ORDER BY date DESC').bind(c.id).all()).results
      .map((h) => ({ ...h, date: h.date.slice(0, 10) }));
    return json({
      bookings: bookings.map((b) => ({ ...b, statusName: STATUSES[b.status] })),
      history
    });
  }

  if (method === 'POST' && seg === 'bookings') {
    const body = await req.json().catch(() => null);
    if (!body) return json({ error: 'bad body' }, 400);
    if (body.consent !== true) return json({ error: 'consent_required', message: 'Нужно согласие на обработку данных' }, 400);

    const phone = normalizePhone(body.phone);
    if (phone.replace(/\D/g, '').length < 11) return json({ error: 'bad phone', message: 'Укажите телефон' }, 400);

    const service = SERVICES.find((s) => s.id === body.serviceId);
    if (!service) return json({ error: 'unknown service' }, 400);
    if (!body.car || String(body.car).trim().length < 2) return json({ error: 'car required' }, 400);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || '')) return json({ error: 'date required' }, 400);
    if (!HOURS.includes(body.slot)) return json({ error: 'slot required' }, 400);

    let client = await env.DB.prepare('SELECT * FROM clients WHERE phone = ?').bind(phone).first();
    if (!client) {
      const id = uuid();
      await env.DB.prepare('INSERT INTO clients (id, phone, name, created_at) VALUES (?, ?, ?, ?)')
        .bind(id, phone, '', nowIso()).run();
      client = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
    }

    try {
      const res = await env.DB.prepare(
        `INSERT INTO bookings (client_id, service, car, plate, date, slot, note, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
      ).bind(client.id, service.id, String(body.car).trim().slice(0, 80),
        String(body.plate || '').trim().slice(0, 16), body.date, body.slot,
        String(body.note || '').trim().slice(0, 400), nowIso()).run();

      const booking = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(res.meta.last_row_id).first();
      await audit(env, 'booking_created', phone, ip);
      const notified = await notifyOwner(env, booking, client);
      return json({ booking: { ...booking, statusName: STATUSES[booking.status] }, notified }, 201);
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) return json({ error: 'slot_taken', message: 'Это время уже занято' }, 409);
      return json({ error: 'db error', message: String(e.message).slice(0, 80) }, 500);
    }
  }

  const cancel = seg.match(/^bookings\/(\d+)$/);
  if (method === 'DELETE' && cancel) {
    const c = await currentClient(env, req);
    if (!c) return json({ error: 'unauthorized' }, 401);
    const row = await env.DB.prepare('SELECT * FROM bookings WHERE id = ? AND client_id = ?').bind(Number(cancel[1]), c.id).first();
    if (!row) return json({ error: 'not found' }, 404);
    await env.DB.prepare('DELETE FROM bookings WHERE id = ?').bind(row.id).run();
    return json({ ok: true });
  }

  /* админка */
  if (method === 'POST' && seg === 'admin/login') {
    const body = await req.json().catch(() => ({}));
    if (String(body.password || '') !== (env.ADMIN_PASSWORD || 'os-admin')) {
      return json({ error: 'bad password', message: 'Неверный пароль' }, 401);
    }
    const t = 'adm_' + uuid().replace(/-/g, '');
    await env.DB.prepare('INSERT INTO sessions (token, client_id, created_at) VALUES (?, ?, ?)')
      .bind(t, 'admin', nowIso()).run();
    return json({ ok: true, token: t }, 200, { 'set-cookie': setCookie('os_admin', 'yes', 86400) });
  }

  if (method === 'POST' && seg === 'admin/logout') {
    return json({ ok: true }, 200, { 'set-cookie': setCookie('os_admin', '', 0) });
  }

  if (method === 'GET' && seg === 'admin/me') return json({ admin: await isAdmin(req, env) });

  if (method === 'GET' && seg === 'admin/bookings') {
    if (!(await isAdmin(req, env))) return json({ error: 'unauthorized' }, 401);
    const date = url.searchParams.get('date');
    const rows = date
      ? (await env.DB.prepare(
          `SELECT b.*, c.phone, c.name AS client_name FROM bookings b
           JOIN clients c ON c.id = b.client_id WHERE b.date = ? ORDER BY b.slot`
        ).bind(date).all()).results
      : (await env.DB.prepare(
          `SELECT b.*, c.phone, c.name AS client_name FROM bookings b
           JOIN clients c ON c.id = b.client_id ORDER BY b.date DESC, b.slot LIMIT 100`
        ).all()).results;

    const today = await env.DB.prepare('SELECT COUNT(*) AS c FROM bookings WHERE date = ?').bind(todayIso()).first();
    const total = await env.DB.prepare('SELECT COUNT(*) AS c FROM bookings').first();
    return json({
      bookings: rows.map((b) => ({ ...b, statusName: STATUSES[b.status] })),
      stats: { today: today?.c || 0, total: total?.c || 0 }
    });
  }

  const patch = seg.match(/^admin\/bookings\/(\d+)$/);
  if (method === 'PATCH' && patch) {
    if (!(await isAdmin(req, env))) return json({ error: 'unauthorized' }, 401);
    const body = await req.json().catch(() => ({}));
    const status = Number(body.status);
    if (!Number.isInteger(status) || status < 0 || status > 3) return json({ error: 'bad status' }, 400);
    await env.DB.prepare('UPDATE bookings SET status = ? WHERE id = ?').bind(status, Number(patch[1])).run();
    return json({ ok: true, status, statusName: STATUSES[status] });
  }

  return json({ error: 'unknown endpoint' }, 404);
}

/* ── точка входа ─────────────────────────────────────────── */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/health' || url.pathname === '/api/health') {
      try {
        const b = await env.DB.prepare('SELECT COUNT(*) AS c FROM bookings').first();
        const c = await env.DB.prepare('SELECT COUNT(*) AS c FROM clients').first();
        return json({ ok: true, bookings: b?.c || 0, clients: c?.c || 0, runtime: 'workers', telegram: Boolean(env.TELEGRAM_BOT_TOKEN) });
      } catch (e) {
        return json({ ok: false, error: String(e.message).slice(0, 120) }, 500);
      }
    }

    if (url.pathname.startsWith('/api/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS });
      }
      try { return await api(request, env, url); }
      catch (e) { return json({ error: 'server error', message: String(e.message).slice(0, 120) }, 500); }
    }

    // всё остальное — статика
    return env.ASSETS.fetch(request);
  }
};
