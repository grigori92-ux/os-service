/* ═══════════════════════════════════════════════════════════
   ОСЬ — автосервис. Логика: данные, роутинг, запись, кабинет, ассистент.
   Без зависимостей. Состояние — localStorage.
   ═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // класс .js ставим здесь: если скрипт не загрузился, текст остаётся видимым
  document.documentElement.classList.remove('no-js');
  document.documentElement.classList.add('js');

  /* ── Данные ─────────────────────────────────────────────── */
  const SERVICES = [
    /* @services:begin (генерируется rebrand.mjs из client.json) */
    { id: 'to', name: 'ТО по регламенту', price: 'от 4 900 ₽', dur: '1–2 часа',
      desc: 'Масло, фильтры и чек-лист из 32 пунктов. Отмечаем, что в норме, а что пора менять, без «настоятельно рекомендуем всё».',
      kw: /(^|\s)(то|техобслуж|техническ|масло|фильтр)/i },
    { id: 'diag', name: 'Компьютерная диагностика', price: '1 500 ₽', dur: '40 минут',
      desc: 'Считываем ошибки и проверяем датчики. Объясняем причину, а не только код ошибки.',
      kw: /диагност|ошибк|чек|скан/i },
    { id: 'brakes', name: 'Тормозная система', price: 'от 3 800 ₽', dur: '2 часа',
      desc: 'Колодки, диски, суппорты. После работ проверка на тормозном стенде и распечатка.',
      kw: /тормоз|колодк|диск|суппорт/i },
    { id: 'tires', name: 'Шиномонтаж и балансировка', price: '2 400 ₽', dur: '45 минут',
      desc: 'Комплект 16–18". Балансировка на стенде, правка дисков, проверка давления.',
      kw: /шин|колес|резин|балансир|монтаж/i },
    { id: 'electric', name: 'Электрика и датчики', price: 'от 2 200 ₽', dur: 'от 1 часа',
      desc: 'Проводка, генератор, стартер. Ищем плавающие неисправности, которые «не воспроизводятся».',
      kw: /электрик|датчик|генератор|стартер|провод|аккумулятор|акум/i },
    { id: 'ac', name: 'Кондиционер', price: '3 100 ₽', dur: '1 час',
      desc: 'Заправка, поиск утечки, замена салонного фильтра. Проверяем температуру на выходе.',
      kw: /кондиционер|климат|фреон|холод/i }
    /* @services:end */
  ];

  const STATUSES = ['Принят', 'Диагностика', 'В работе', 'Готово'];
  const HOURS = ['09:00', '10:30', '12:00', '13:30', '15:00', '16:30', '18:00'];
  const DOW = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const MON3 = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const MASTER = 'Дмитрий Соколов';
  const KEY = 'os-demo-v2';

  /* ── Слой данных: настоящий API, если он есть ───────────── */
  // file:// или статичный хостинг → работаем локально в localStorage
  let API = null;

  // адрес бэкенда: берём из <meta name="api-origin">, иначе на GitHub Pages он живёт отдельно
  const API_ORIGIN = (() => {
    const meta = document.querySelector('meta[name="api-origin"]');
    if (meta && meta.content.trim()) return meta.content.trim().replace(/\/+$/, '');
    return location.hostname.endsWith('github.io') ? 'https://os-service.grigori92.workers.dev' : '';
  })();

  const TOKEN_KEY = 'os_token';
  // одна маска на весь сайт: в шапке и в кабинете номер выглядит одинаково
  const maskPhone = (phone) => {
    const d = String(phone || '').replace(/\D/g, '');
    return d.length >= 11 ? `+${d[0]} ${d.slice(1, 4)} ***-**-${d.slice(-2)}` : String(phone || '');
  };
  const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
  const setToken = (t) => {
    try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch {}
  };

  // определяем режим на старте: есть бэкенд — работаем с ним, нет — локально
  async function detectApi() {
    if (location.protocol === 'file:') return null;
    const ping = async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      try {
        const r = await fetch(API_ORIGIN + '/api/health', { cache: 'no-store', signal: ctrl.signal });
        if (!r.ok) return null;
        const d = await r.json();
        return d && d.ok ? API_ORIGIN + '/api' : null;
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      return await ping();
    } catch {
      // одна повторная попытка: сеть до Cloudflare иногда рвётся на первом запросе
      await new Promise((r) => setTimeout(r, 600));
      try { return await ping(); } catch { return null; }
    }
  }

  function authHeaders(extra = {}) {
    const t = getToken();
    return { accept: 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}), ...extra };
  }

  // без сервера наружу не ходим: иначе запрос уйдёт относительным адресом
  // и статичный хостинг ответит 405 — такое сообщение пользователю ничего не говорит
  function noApi() {
    const e = new Error('Сервер недоступен, работаем в демо-режиме');
    e.code = 0;
    return e;
  }

  async function apiGet(path) {
    if (!API) throw noApi();
    const r = await fetch(API + path, { headers: authHeaders() });
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.code = r.status; throw e; }
    return r.json();
  }
  async function apiPost(path, body) {
    if (!API) throw noApi();
    const r = await fetch(API + path, {
      method: 'POST',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify(body)
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || 'HTTP ' + r.status); e.code = r.status; e.data = data; throw e; }
    return data;
  }
  async function apiDelete(path) {
    if (!API) throw noApi();
    const r = await fetch(API + path, { method: 'DELETE', headers: authHeaders() });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  // приводим ответ сервера к форме, с которой уже работает интерфейс
  function fromServer(b) {
    return {
      id: String(b.id), service: b.service, car: b.car, plate: b.plate || '',
      date: b.date, slot: b.slot, note: b.note || '', status: b.status, master: b.master
    };
  }

  async function loadRemote() {
    if (!API) return false;
    try {
      const data = await apiGet('/bookings');
      state.bookings = data.bookings.map(fromServer);
      state.history = data.history.map((h) => ({
        id: String(h.id), service: h.service, car: h.car, date: h.date, sum: h.sum
      }));
      return true;
    } catch (e) {
      if (e.code === 401) { AUTH.client = null; state.bookings = []; state.history = []; }
      return false;
    }
  }

  async function remoteSlots(date) {
    if (!API) return null;
    try {
      const data = await apiGet('/slots?date=' + encodeURIComponent(date));
      return data.slots;
    } catch { return null; }
  }

  /* ── Сессия клиента ─────────────────────────────────────── */
  const AUTH = { client: null };

  // демо-режим живёт без сервера: код выдаём и проверяем сами, в памяти вкладки
  const DEMO_CODE = { value: '', until: 0 };
  const DEMO_CLIENT_KEY = 'os_client';

  function getDemoClient() {
    try {
      const d = JSON.parse(localStorage.getItem(DEMO_CLIENT_KEY) || 'null');
      return d && d.phone ? d : null;
    } catch { return null; }
  }

  function setDemoClient(c) {
    try { c ? localStorage.setItem(DEMO_CLIENT_KEY, JSON.stringify(c)) : localStorage.removeItem(DEMO_CLIENT_KEY); } catch {}
  }

  async function whoAmI() {
    if (!API) { AUTH.client = getDemoClient(); return; }
    try { const d = await apiGet('/me'); AUTH.client = d.client || null; }
    catch { AUTH.client = null; }
  }

  async function requestCode(phone) {
    if (!API) {
      DEMO_CODE.value = String(Math.floor(100000 + Math.random() * 900000));
      DEMO_CODE.until = Date.now() + 5 * 60 * 1000;
      return { ok: true, demoCode: DEMO_CODE.value };
    }
    return apiPost('/auth/request-code', { phone });
  }

  async function verifyCode(phone, code) {
    if (!API) {
      if (!DEMO_CODE.value || Date.now() > DEMO_CODE.until) throw new Error('Код истёк, запросите новый');
      if (String(code).replace(/\D/g, '') !== DEMO_CODE.value) throw new Error('Код не подошёл');
      DEMO_CODE.value = ''; DEMO_CODE.until = 0;
      AUTH.client = { phone: phone.replace(/\D/g, '') };
      setDemoClient(AUTH.client);
      return { ok: true, client: AUTH.client };
    }
    const d = await apiPost('/auth/verify', { phone, code });
    if (d.token) setToken(d.token);
    AUTH.client = d.client;
    return d;
  }

  /* вход вынесен в шапку: видно, кто вошёл */
  let apiKnown = false;

  function renderAuth() {
    const el = $('#authBtn');
    const bar = $('#modebar');
    // пока сервер не проверен, кнопку не прячем: интерфейс не должен ждать сеть
    const demoMode = apiKnown && !API;
    if (bar) bar.hidden = !demoMode;
    document.body.classList.toggle('has-modebar', demoMode);
    if (!el) return;
    // в демо-режиме вход тоже работает (код выдаётся локально) — кнопку не прячем
    el.hidden = false;
    if (AUTH.client) {
      el.textContent = maskPhone(AUTH.client.phone);
      el.classList.add('is-in');
      el.title = 'Вы вошли. Открыть кабинет';
    } else {
      el.textContent = 'Войти';
      el.classList.remove('is-in');
      el.title = 'Вход по телефону и коду';
    }
    el.setAttribute('href', '#cabinet');
  }

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const fmtDate = (s, short) => {
    const d = fromIso(s);
    return short ? `${d.getDate()} ${MON3[d.getMonth()]}` : `${d.getDate()} ${MON[d.getMonth()]}, ${DOW[d.getDay()]}`;
  };

  function seed() {
    const y1 = new Date(today); y1.setDate(y1.getDate() - 47);
    const y2 = new Date(today); y2.setDate(y2.getDate() - 110);
    return {
      bookings: [{ id: '1042', service: 'to', car: 'Kia Rio, 2019', plate: 'А123ВС 77',
        date: iso(today), slot: '12:00', note: 'ТО перед поездкой', status: 2, master: MASTER }],
      history: [
        { id: '0987', service: 'brakes', car: 'Kia Rio, 2019', date: iso(y1), sum: 7400 },
        { id: '0951', service: 'tires', car: 'Kia Rio, 2019', date: iso(y2), sum: 2400 }
      ]
    };
  }

  let state;
  try { state = JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { state = seed(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };
  const svcById = (id) => SERVICES.find((s) => s.id === id);
  const slotBusy = (dayIdx, slotIdx) => (dayIdx * 5 + slotIdx * 3 + 2) % 7 === 0;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let toastT;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => { el.hidden = true; }, 3200);
  }

  /* ── Шапка и появление блоков ───────────────────────────── */
  const hdr = $('#hdr');
  const onScroll = () => hdr.classList.toggle('is-solid', window.scrollY > 24);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
    }, { threshold: .12, rootMargin: '0px 0px -40px' })
    : null;

  const observe = () => {
    if (!io) { $$('[data-reveal]').forEach((el) => el.classList.add('is-in')); return; }
    $$('[data-reveal]:not(.is-in)').forEach((el) => io.observe(el));
  };

  // страховка: то, что уже в экране, показываем даже если наблюдатель промолчал
  const revealVisible = () => {
    $$('[data-reveal]:not(.is-in)').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight + 120 && r.bottom > -120) el.classList.add('is-in');
    });
  };
  setTimeout(revealVisible, 600);
  window.addEventListener('load', revealVisible);
  window.addEventListener('orientationchange', revealVisible);

  /* ── Роутинг ────────────────────────────────────────────── */
  const views = { home: $('#home'), booking: $('#booking'), cabinet: $('#cabinet') };

  function route() {
    const h = location.hash.replace(/^#\/?/, '').replace(/^view-/, '').split('?')[0] || 'home';
    const name = views[h] ? h : 'home';
    document.body.dataset.view = name;
    Object.entries(views).forEach(([k, el]) => { el.hidden = k !== name; });
    $$('.nav a').forEach((a) => {
      if (a.dataset.nav === name) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (name === 'cabinet') renderCabinet();
    if (name === 'booking') renderBooking();
    window.scrollTo({ top: 0, behavior: 'auto' });
    requestAnimationFrame(observe);
  }
  window.addEventListener('hashchange', route);

  /* ── Главная ────────────────────────────────────────────── */
  // Список услуг и слоты лежат в HTML статикой: страница читаема и без JS.
  // Скрипт только оживляет их.
  function wireHeroSlots() {
    $$('#heroSlots button:not([disabled])').forEach((b) => {
      b.addEventListener('click', () => {
        STAGE.slot = b.dataset.slot;
        STAGE.date = iso(today);
        location.hash = '#booking';
      });
    });
  }

  /* ── Запись ─────────────────────────────────────────────── */
  const STAGE = { service: null, date: null, slot: null };
  let built = false;

  function renderBooking() {
    if (!built) { buildServices(); buildDays(); built = true; }
    if (!STAGE.date) STAGE.date = iso(today);
    $$('#dayChips .day').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.date === STAGE.date)));
    buildSlots();
    if (STAGE.slot) selectSlot(STAGE.slot);
  }

  function buildServices() {
    const box = $('#serviceChips');
    // статичная разметка уже в HTML — перерисовываем только если её нет
    if (!box.children.length) {
      box.innerHTML = SERVICES.map((s) => `
        <button type="button" class="scard" role="radio" aria-checked="false" data-service="${s.id}">
          <span class="scard__t">${esc(s.name)}</span>
          <span class="scard__p">${esc(s.price)}</span>
        </button>`).join('');
    }
    $$('.scard', box).forEach((c) => {
      c.addEventListener('click', () => {
        STAGE.service = c.dataset.service;
        $$('.scard', box).forEach((x) => x.setAttribute('aria-checked', String(x === c)));
        $('#err-service').hidden = true;
      });
    });
    if (STAGE.service) {
      const cur = box.querySelector(`[data-service="${STAGE.service}"]`);
      if (cur) cur.setAttribute('aria-checked', 'true');
    }
  }

  function buildDays() {
    const box = $('#dayChips');
    box.innerHTML = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today); d.setDate(d.getDate() + i);
      const lab = i === 0 ? 'сегодня' : i === 1 ? 'завтра' : DOW[d.getDay()];
      return `<button type="button" class="day" role="radio" aria-checked="false" data-date="${iso(d)}">
        <span class="day__dw">${lab}</span>
        <span class="day__n">${d.getDate()} ${MON3[d.getMonth()]}</span>
      </button>`;
    }).join('');
    $$('.day', box).forEach((b) => {
      b.addEventListener('click', () => {
        STAGE.date = b.dataset.date;
        $$('.day', box).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        $('#err-day').hidden = true;
        buildSlots();
      });
    });
  }

  async function buildSlots() {
    const box = $('#slotChips');
    const idx = STAGE.date ? Math.round((fromIso(STAGE.date) - today) / 864e5) : 0;

    // 1. сразу рисуем по локальному расписанию — интерфейс не ждёт сеть
    const paint = (freeMap) => {
      box.innerHTML = HOURS.map((h, i) => {
        const busy = freeMap ? !freeMap[h] : slotBusy(idx, i);
        return `<button type="button" class="slot" role="radio" aria-checked="false" data-slot="${h}" ${busy ? 'disabled' : ''}>${h}</button>`;
      }).join('');
      $$('.slot', box).forEach((b) => {
        b.addEventListener('click', () => {
          if (b.disabled) return;
          selectSlot(b.dataset.slot);
          $('#err-slot').hidden = true;
        });
      });
      if (STAGE.slot) selectSlot(STAGE.slot);
    };

    paint(null);

    // 2. если есть сервер — заменяем на реальную занятость из базы
    if (API && STAGE.date) {
      const slots = await remoteSlots(STAGE.date);
      if (slots) {
        const map = {};
        slots.forEach((s) => { map[s.time] = s.free; });
        paint(map);
      }
    }
  }

  function selectSlot(slot) {
    STAGE.slot = slot;
    $$('#slotChips .slot').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.slot === slot)));
  }

  $('#bookingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const car = $('#carModel').value.trim();
    let bad = null;
    if (!STAGE.service) { $('#err-service').hidden = false; bad = bad || $('#serviceChips'); }
    if (!car) {
      $('#err-car').hidden = false;
      $('#carModel').setAttribute('aria-invalid', 'true');
      bad = bad || $('#carModel');
    } else {
      $('#err-car').hidden = true;
      $('#carModel').setAttribute('aria-invalid', 'false');
    }
    if (!STAGE.date) { $('#err-day').hidden = false; bad = bad || $('#dayChips'); }
    if (!STAGE.slot) { $('#err-slot').hidden = false; bad = bad || $('#slotChips'); }

    // телефон обязателен только в серверном режиме
    const phone = $('#phone') ? $('#phone').value.trim() : '';
    if (API && phone.replace(/\D/g, '').length < 11) {
      $('#err-phone').hidden = false;
      bad = bad || $('#phone');
    } else if ($('#err-phone')) {
      $('#err-phone').hidden = true;
    }

    // согласие обязательно: без него не отправляем
    const consentEl = $('#consent');
    if (consentEl && !consentEl.checked) {
      $('#err-consent').hidden = false;
      bad = bad || consentEl;
    } else if ($('#err-consent')) {
      $('#err-consent').hidden = true;
    }

    if (bad) { bad.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }

    const btn = $('#submitBtn');
    btn.disabled = true;

    let id = String(1000 + Math.floor(Math.random() * 900));

    if (API) {
      try {
        const res = await apiPost('/bookings', {
          serviceId: STAGE.service, car, plate: $('#carPlate').value.trim(),
          phone, consent: true,
          date: STAGE.date, slot: STAGE.slot, note: $('#note').value.trim()
        });
        id = String(res.booking.id);
      } catch (err) {
        btn.disabled = false;
        if (err.code === 409) {
          toast('Это время только что заняли. Выберите другое.');
          await buildSlots();
          $('#err-slot').hidden = false;
          $('#slotChips').scrollIntoView({ block: 'center', behavior: 'smooth' });
        } else if (err.code === 401) {
          toast('Сессия истекла — войдите заново.');
          renderCabinet();
        } else {
          toast('Сервер не принял заявку. Попробуйте ещё раз.');
        }
        return;
      }
    } else {
      state.bookings.unshift({
        id, service: STAGE.service, car, plate: $('#carPlate').value.trim(),
        date: STAGE.date, slot: STAGE.slot, note: $('#note').value.trim(), status: 0, master: MASTER
      });
      save();
    }

    btn.disabled = false;
    updateBadge();

    $('#bookingSuccess').hidden = false;
    $('#bookingForm').hidden = true;
    $('#successNum').textContent = id;
    $('#successText').textContent = API
      ? `${svcById(STAGE.service).name}, ${fmtDate(STAGE.date)} в ${STAGE.slot}. Мастер ${MASTER} подтвердит время в чате. Статус ремонта — в кабинете.`
      : `${svcById(STAGE.service).name}, ${fmtDate(STAGE.date)} в ${STAGE.slot}. ` +
        'Заявка сохранена только в этом браузере: сервер не запущен, владелец её не увидит. ' +
        'Полная версия со статусами и админкой — node server.mjs 4321.';
    $('#bookingSuccess').scrollIntoView({ block: 'center', behavior: 'smooth' });
    resetForm();
  });

  function resetForm() {
    STAGE.service = null; STAGE.date = null; STAGE.slot = null;
    $('#bookingForm').reset();
    $$('#serviceChips .scard').forEach((x) => x.setAttribute('aria-checked', 'false'));
    $$('#dayChips .day').forEach((x) => x.setAttribute('aria-checked', 'false'));
    buildSlots();
  }

  $('#againBtn').addEventListener('click', () => {
    $('#bookingSuccess').hidden = true;
    $('#bookingForm').hidden = false;
    renderBooking();
    $('#bookingForm').scrollIntoView({ block: 'start', behavior: 'smooth' });
  });

  /* ── Кабинет ────────────────────────────────────────────── */
  function updateBadge() {
    const n = state.bookings.filter((b) => b.status < 3).length;
    $('#navBadge').hidden = n === 0;
  }

  function renderCabinet() {
    const body = $('#cabinetBody');
    // один снимок сессии на весь рендер: пока рисуем, ответ сервера может её сбросить
    const me = AUTH.client;

    // кабинет личный: без входа показываем форму с кодом (и когда сервер молчит)
    if (!me) {
      body.innerHTML = `
        <div class="done" style="max-width:520px">
          <h2 class="done__t">Вход в кабинет</h2>
          <p class="done__d">Введите телефон, на который записывали машину. Придёт код — по нему откроются только ваши записи.</p>

          <div class="fld" style="margin-top:24px">
            <label class="fld__l" for="loginPhone">Телефон</label>
            <input class="inp inp--mono" id="loginPhone" placeholder="+7 900 000-00-00" autocomplete="tel" />
          </div>

          <div class="fld" id="codeWrap" hidden style="margin-top:16px">
            <label class="fld__l" for="loginCode">Код из сообщения</label>
            <input class="inp inp--mono" id="loginCode" placeholder="000000" inputmode="numeric" maxlength="6" />
            <p class="hint" id="demoCodeHint" hidden></p>
          </div>

          <p class="err" id="loginErr" hidden></p>

          <div class="done__a">
            <button class="btn btn--accent" type="button" id="loginBtn">Получить код</button>
            <a class="btn btn--ghost" href="#booking">Записаться</a>
          </div>
          <p class="hint" style="margin-top:16px">Демо: код печатается в консоли сервера и показывается здесь. В продакшене уходит по SMS.</p>
        </div>`;

      let stage = 'phone';
      const err = $('#loginErr');
      const showErr = (m) => { err.textContent = m; err.hidden = false; };

      const go = async () => {
        err.hidden = true;
        const btn = $('#loginBtn');
        const phone = $('#loginPhone').value.trim();
        if (phone.replace(/\D/g, '').length < 11) return showErr('Введите телефон полностью');

        btn.disabled = true;
        try {
          if (stage === 'phone') {
            btn.textContent = 'Отправляю…';
            const res = await requestCode(phone);
            stage = 'code';
            $('#codeWrap').hidden = false;
            btn.textContent = 'Войти';
            $('#loginCode').focus();
            if (res.demoCode) {
              const hint = $('#demoCodeHint');
              hint.textContent = 'Демо-код: ' + res.demoCode;
              hint.hidden = false;
            }
          } else {
            const code = $('#loginCode').value.trim();
            if (code.replace(/\D/g, '').length !== 6) return showErr('Код из шести цифр');
            await verifyCode(phone, code);
            btn.textContent = 'Проверяю…';
            await loadRemote();
            renderAuth();
            updateBadge();
            renderCabinet();
            toast('Вы вошли. Показаны только ваши записи.');
          }
        } catch (e) {
          showErr(e.message || 'Не получилось');
        } finally {
          btn.disabled = false;
          btn.textContent = stage === 'code' ? 'Войти' : 'Получить код';
        }
      };

      $('#loginBtn').addEventListener('click', go);
      $('#loginPhone').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      $('#loginCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      return;
    }

    const active = state.bookings.filter((b) => b.status < 3);
    const done = state.bookings.filter((b) => b.status >= 3);

    if (!active.length && !done.length && !(state.history || []).length) {
      body.innerHTML = `<div class="empty">
        <div class="empty__m" aria-hidden="true">＋</div>
        <h2>Записей пока нет</h2>
        <p>Выберите услугу и время — заявка появится здесь вместе со статусом ремонта.</p>
        <a class="btn btn--accent" href="#/booking">Записаться</a>
      </div>`;
      return;
    }

    const tickets = active.map((b) => {
      const s = svcById(b.service) || { name: 'Услуга', price: '—' };
      const track = STATUSES.map((st, i) => {
        const cls = i < b.status ? 'is-done' : i === b.status ? 'is-now' : '';
        return `<span class="track__s ${cls}">${st}</span>`;
      }).join('');
      return `<article class="ticket">
        <div class="ticket__top">
          <div>
            <p class="ticket__id">Заявка №${b.id}</p>
            <h2 class="ticket__t">${esc(s.name)}</h2>
            <p class="ticket__car">${esc(b.car)}${b.plate ? ' · ' + esc(b.plate) : ''}</p>
          </div>
          <span class="badge">${STATUSES[b.status]}</span>
        </div>
        <div class="track">${track}</div>
        <div class="ticket__meta">
          <div><span>Когда</span><b>${fmtDate(b.date, true)}, ${b.slot}</b></div>
          <div><span>Мастер</span><b>${esc(b.master)}</b></div>
          <div><span>Смета</span><b>${esc(s.price)}</b></div>
        </div>
        <div class="ticket__a">
          <button class="btn btn--ghost btn--sm" type="button" data-ask="${b.id}">Спросить про ремонт</button>
          <button class="btn btn--ghost btn--sm" type="button" data-cancel="${b.id}">Отменить</button>
        </div>
      </article>`;
    }).join('');

    const rows = [...done, ...(state.history || [])]
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .map((b) => {
        const s = svcById(b.service) || { name: 'Услуга' };
        return `<div class="hrow">
          <span class="hrow__d">${fmtDate(b.date, true)}</span>
          <span>${esc(s.name)} · ${esc(b.car)}</span>
          <span class="hrow__s">${b.sum ? b.sum.toLocaleString('ru-RU') + ' ₽' : '—'}</span>
        </div>`;
      }).join('');

    const masked = maskPhone(me && me.phone);

    body.innerHTML = `
      <div class="cabauth">
        <span>Вы вошли как <b>${masked}</b></span>
        <button class="btn btn--ghost btn--sm" type="button" id="exitBtn">Выйти</button>
      </div>
      <div class="cab">${tickets}</div>
      ${rows ? `<section class="hist"><h2>История</h2>${rows}</section>` : ''}
      ${API && me ? `<div class="cabfoot"><button class="btn btn--ghost btn--sm" id="deleteMe" type="button">Удалить мои данные</button>
        <p class="hint">Удалятся заявки, история и сам аккаунт. Восстановить нельзя.</p></div>` : ''}`;

    const exit = $('#exitBtn');
    if (exit) {
      exit.addEventListener('click', () => {
        setToken('');
        setDemoClient(null);
        AUTH.client = null;
        state.bookings = []; state.history = [];
        renderAuth(); updateBadge(); renderCabinet();
      });
    }

    const del = $('#deleteMe');
    if (del) {
      del.addEventListener('click', async () => {
        del.disabled = true;
        try {
          await apiDelete('/me');
          setToken('');
          AUTH.client = null;
          state.bookings = []; state.history = [];
          renderAuth();
          updateBadge(); renderCabinet();
          toast('Данные удалены.');
        } catch {
          del.disabled = false;
          toast('Не получилось удалить — сервер недоступен.');
        }
      });
    }

    $$('[data-cancel]', body).forEach((btn) => btn.addEventListener('click', async () => {
      if (API) {
        try { await apiDelete('/bookings/' + btn.dataset.cancel); await loadRemote(); }
        catch { toast('Не получилось отменить — сервер недоступен.'); return; }
      } else {
        state.bookings = state.bookings.filter((b) => b.id !== btn.dataset.cancel);
        save();
      }
      updateBadge(); renderCabinet();
      toast('Заявка отменена. Слот освободили.');
    }));
    $$('[data-ask]', body).forEach((btn) => btn.addEventListener('click', () => {
      openChat(); sendBot(statusReply(), true);
    }));
  }

  function statusReply() {
    const b = state.bookings.find((x) => x.status < 3);
    if (!b) return 'Активной записи нет. Могу записать — скажите, что нужно сделать.';
    const s = svcById(b.service) || { name: 'ремонт' };
    const now = ['ждём вас на приёмке', 'идёт диагностика', 'машина в работе у мастера'][b.status] || 'готово';
    return `<b>Заявка №${b.id}</b> — ${esc(s.name)}<br>Статус: <b>${STATUSES[b.status]}</b>, ${now}.<br>` +
      `Мастер ${esc(b.master)}, запись на ${fmtDate(b.date, true)} в ${b.slot}.` +
      (b.status === 3 ? '<br>Можно забирать — работаем до 20:00.' : '');
  }

  /* ── Ассистент ──────────────────────────────────────────── */
  const panel = $('#chatPanel'), log = $('#chatLog'), chips = $('#chatChips');
  let open = false, greeted = false;
  const flow = { step: null, draft: {} };

  function openChat() {
    open = true; panel.hidden = false;
    $('#chatFab').setAttribute('aria-expanded', 'true');
    if (!greeted) {
      greeted = true;
      sendBot('Здравствуйте! Я ассистент ОСЬ. Подскажу цены, запишу на ремонт и покажу статус вашей машины.', ['Сколько стоит ТО', 'Записаться', 'Что с моей машиной', 'Адрес']);
    }
    setTimeout(() => $('#chatInput').focus(), 140);
  }
  function closeChat() {
    open = false; panel.hidden = true;
    $('#chatFab').setAttribute('aria-expanded', 'false');
  }

  function bubble(html, mine) {
    const el = document.createElement('div');
    el.className = 'msg ' + (mine ? 'msg--m' : 'msg--b');
    el.innerHTML = html;
    log.append(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }
  function typing() { const el = bubble('<span class="typing"><i></i><i></i><i></i></span>', false); return () => el.remove(); }

  function setChips(list) {
    chips.innerHTML = '';
    (list || []).forEach((label) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.addEventListener('click', () => userSays(label));
      chips.append(b);
    });
    log.scrollTop = log.scrollHeight;
  }

  function sendBot(html, list) {
    const stop = typing();
    setTimeout(() => {
      stop(); bubble(html, false);
      if (list) setChips(list); else log.scrollTop = log.scrollHeight;
    }, 400 + Math.random() * 300);
  }

  function userSays(text) {
    bubble(esc(text), true); setChips([]);
    const stop = typing();
    setTimeout(() => {
      stop();
      const r = respond(text);
      bubble(r.text, false);
      setChips(r.chips);
    }, 360 + Math.random() * 400);
  }

  const findSvc = (t) => SERVICES.find((s) => s.kw.test(t)) || null;

  function respond(raw) {
    const t = raw.toLowerCase().trim();

    if (flow.step === 'service') {
      const s = findSvc(t);
      if (s) return startBooking(s);
      return { text: 'Выберите услугу — дальше спрошу про машину и время.', chips: SERVICES.slice(0, 4).map((x) => x.name) };
    }
    if (flow.step === 'car') {
      flow.draft.car = raw.trim(); flow.step = 'day';
      return { text: 'Записал. На какой день удобно?', chips: dayLabels() };
    }
    if (flow.step === 'day') {
      const i = ['сегодня', 'завтра', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].findIndex((k) => t.includes(k));
      const d = new Date(today);
      d.setDate(d.getDate() + (i <= 1 ? Math.max(i, 0) : 2));
      flow.draft.date = iso(d); flow.step = 'slot';
      return { text: `Свободное время на ${fmtDate(flow.draft.date)}:`, chips: freeSlots().slice(0, 6) };
    }
    if (flow.step === 'slot') {
      const m = t.match(/\d{1,2}[:.]\d{2}/);
      const slot = m ? m[0].replace('.', ':').padStart(5, '0') : freeSlots()[0];
      const draft = { ...flow.draft };
      const s = svcById(draft.service);
      const id = String(1000 + Math.floor(Math.random() * 900));
      state.bookings.unshift({ id, service: draft.service, car: draft.car, plate: '',
        date: draft.date, slot, note: 'Запись через чат', status: 0, master: MASTER });
      save(); updateBadge();
      if (API) {
        apiPost('/bookings', {
          serviceId: draft.service, car: draft.car, date: draft.date, slot, note: 'Запись через чат'
        }).then(() => loadRemote()).then(() => updateBadge()).catch(() => {});
      }
      flow.step = null; flow.draft = {};
      return { text: `Готово. Заявка <b>№${id}</b>: ${esc(s.name)}, ${fmtDate(draft.date)} в ${slot}.<br>` +
        'Мастер подтвердит время. Статус виден в <a href="#/cabinet">кабинете</a>.',
        chips: ['Что с моей машиной', 'Сколько стоит ТО'] };
    }

    if (/^(привет|здравств|добрый|хай|доброе)/.test(t)) {
      const b = state.bookings.find((x) => x.status < 3);
      return { text: 'Здравствуйте! ' + (b ? `Вижу запись на ${fmtDate(b.date, true)} — ${svcById(b.service).name}. ` : '') +
        'Подскажу цены, запишу или покажу статус.', chips: ['Сколько стоит ТО', 'Записаться', 'Адрес'] };
    }
    if (/запиш|записат|хочу на|можно на|бронь|забронир|свободн|окошк/.test(t)) {
      const s = findSvc(t);
      if (s) return startBooking(s);
      flow.step = 'service';
      return { text: 'Запишу. Что нужно сделать?', chips: SERVICES.slice(0, 4).map((x) => x.name) };
    }
    if (/статус|готов|что с моей|как там|когда будет|успева/.test(t) && !/сколько|цен|стоит/.test(t)) {
      return { text: statusReply(), chips: ['Записаться', 'Сколько стоит ТО'] };
    }
    if (/сколько|цен[аы]|стоит|стоимость|почём|почем|прайс|во сколько/.test(t)) {
      const s = findSvc(t);
      if (s) return { text: `<b>${esc(s.name)}</b> — ${s.price}, ${s.dur}.<br>${esc(s.desc)}<br>Итог фиксируем после диагностики.`, chips: ['Записаться', 'А есть дешевле?'] };
      const list = SERVICES.slice(0, 4).map((x) => `<li>${esc(x.name)} — <b>${x.price}</b></li>`).join('');
      return { text: `Популярное:<ul>${list}</ul>Что интересует?`, chips: ['Диагностика', 'ТО', 'Тормоза'] };
    }
    if (/где вы|адрес|как добрат|как доехать|находит|район/.test(t)) {
      return { text: 'Москва, ул. Рябиновая, 26, стр. 3. Въезд с торца, парковка перед боксами.<br>Пн–Сб 09:00–20:00, Вс — по записи.', chips: ['Записаться', 'Сколько стоит диагностика'] };
    }
    if (/работаете|часы|график|открыт|закрыт|выходн/.test(t)) {
      return { text: 'Пн–Сб с 09:00 до 20:00. В воскресенье по записи. Машину можно оставить с утра.', chips: ['Записаться', 'Адрес'] };
    }
    if (/гарант/.test(t)) {
      return { text: 'Гарантия 2 года на работы и 1 год на запчасти, которые ставим мы. Если застучало снова — приезжаете без очереди.', chips: ['Записаться', 'Сколько стоит ТО'] };
    }
    if (/дорого|дешевл|скидк|бюджет|эконом/.test(t)) {
      return { text: 'Можно начать с диагностики за 1 500 ₽ и по итогу решить, что делать сейчас, а что подождёт.<br>Ещё вариант: приезжаете со своими запчастями, берём только за работу.', chips: ['Записать на диагностику', 'Сколько стоит ТО'] };
    }
    if (/отмен|перенес/.test(t)) {
      const b = state.bookings.find((x) => x.status < 3);
      return { text: b ? `Заявка №${b.id}. Отменить или перенести — в кабинете, одна кнопка, без звонков.` : 'Активной записи нет.', chips: ['Открыть кабинет', 'Записаться'] };
    }
    if (/человек|менеджер|позвон|оператор|живой/.test(t)) {
      return { text: `Конечно: +7 495 120-14-70, ежедневно до 20:00. Или оставьте заявку — мастер ${MASTER} перезвонит.`, chips: ['Записаться'] };
    }
    if (/спасибо|благодар|окей|понял|ясно/.test(t)) {
      return { text: 'Обращайтесь. Если что — я здесь.', chips: ['Записаться', 'Адрес'] };
    }

    const s = findSvc(t);
    if (s) return startBooking(s);

    return { text: 'Не уверен, что понял. Могу: назвать цены, записать на ремонт, показать статус машины или подсказать адрес.',
      chips: ['Сколько стоит ТО', 'Записаться', 'Что с моей машиной', 'Адрес'] };
  }

  function startBooking(s) {
    flow.step = 'car'; flow.draft = { service: s.id };
    return { text: `<b>${esc(s.name)}</b> — ${s.price}, ${s.dur}.<br>Какая у вас машина? Марка, модель и год.`,
      chips: ['Kia Rio, 2019', 'Toyota Camry, 2021'] };
  }
  const dayLabels = () => ['сегодня', 'завтра', DOW[(today.getDay() + 2) % 7], DOW[(today.getDay() + 3) % 7]];
  const freeSlots = () => HOURS.filter((_, i) => !slotBusy(0, i));

  $('#chatFab').addEventListener('click', () => (open ? closeChat() : openChat()));
  $('#chatClose').addEventListener('click', closeChat);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) closeChat(); });
  $('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = $('#chatInput');
    const v = inp.value.trim();
    if (!v) return;
    inp.value = '';
    userSays(v);
  });
  chips.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && b.textContent === 'Открыть кабинет') { closeChat(); location.hash = '#cabinet'; }
  });

  /* ── Старт ──────────────────────────────────────────────── */
  // 1. Интерфейс поднимается сразу, без ожидания сети: разметка, роутинг,
  //    появление блоков, кнопки. Иначе на медленной сети экран остаётся пустым.
  route();
  wireHeroSlots();
  renderAuth();
  updateBadge();

  // если человек уже начал вводить — не перерисовываем форму у него под руками
  function formTouched() {
    return ['loginPhone', 'loginCode', 'carModel', 'phone', 'note'].some((id) => {
      const el = document.getElementById(id);
      return el && String(el.value || '').trim();
    });
  }

  // 2. Сервер подключается вторым шагом и только дополняет то, что уже видно.
  (async () => {
    API = await detectApi();
    apiKnown = true;
    await whoAmI();
    if (API && AUTH.client) await loadRemote();
    renderAuth();
    updateBadge();
    if (!formTouched()) {
      if (document.body.dataset.view === 'cabinet') renderCabinet();
      if (document.body.dataset.view === 'booking') buildSlots();
    }
  })();
})();
