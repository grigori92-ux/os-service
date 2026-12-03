#!/usr/bin/env node
/**
 * Подставить данные клиента в демо автосервиса.
 *
 *   node rebrand.mjs client.json              показать, что изменится (ничего не пишет)
 *   node rebrand.mjs client.json --write      записать изменения
 *   node rebrand.mjs client.json --out ../new место: копия проекта с новыми данными
 *
 * Меняет: название, слоган, телефон, почту, адрес, часы, мастера, город-улицу,
 * акцентный цвет, SEO-поля, адреса сайта и API, список услуг с ценами.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

/* значения, которые сейчас лежат в шаблоне — по ним ищем, что менять */
const BASE = {
  brand: 'ОСЬ',
  tagline: 'автосервис · Москва',
  phoneText: '+7 495 120-14-70',
  phoneHref: '+74951201470',
  email: 'service@os-service.ru',
  address: 'Москва, ул. Рябиновая, 26, стр. 3',
  hours: 'Пн–Сб 09:00–20:00, вс по записи',
  street: 'Рябиновой',
  years: '12',
  master: 'Дмитрий Соколов',
  accent: '#d9542b',
  accentHi: '#f0683a',
  accentSoft: 'rgba(217, 84, 43, .12)',
  siteUrl: 'https://grigori92-ux.github.io/os-service',
  apiUrl: 'https://os-service.grigori92.workers.dev',
  title: 'ОСЬ: автосервис в Москве, смета до работ и статус ремонта онлайн',
  description: 'ОСЬ: автосервис на Рябиновой. Онлайн-запись за минуту, смета до начала работ, статус ремонта в личном кабинете. Гарантия 2 года.'
};

const FILES = [
  'docs/index.html',
  'docs/app.js',
  'docs/styles.css',
  'docs/admin.html',
  'docs/privacy.html',
  'worker.js',
  'wrangler.toml'
];

/* ── разбор аргументов ─────────────────────────────────────── */
const args = process.argv.slice(2);
const jsonPath = args.find((a) => a.endsWith('.json'));
const write = args.includes('--write');
const outIdx = args.indexOf('--out');
const outDir = outIdx >= 0 ? args[outIdx + 1] : null;

if (!jsonPath) {
  console.error('Укажите файл с данными клиента: node rebrand.mjs client.json [--write] [--out dir]');
  process.exit(1);
}

const client = JSON.parse(fs.readFileSync(path.resolve(ROOT, jsonPath), 'utf8'));

/* ── проверки ──────────────────────────────────────────────── */
const required = ['brand', 'phoneText', 'phoneHref', 'email', 'address', 'master', 'services'];
const missing = required.filter((k) => !client[k]);
if (missing.length) {
  console.error('В client.json не хватает полей: ' + missing.join(', '));
  process.exit(1);
}
if (!Array.isArray(client.services) || !client.services.length) {
  console.error('services должен быть непустым массивом');
  process.exit(1);
}
client.services.forEach((s, i) => {
  ['id', 'name', 'price', 'dur', 'desc'].forEach((k) => {
    if (!s[k]) { console.error(`services[${i}]: нет поля ${k}`); process.exit(1); }
  });
});

/* ── цвет: светлый и «мягкий» из основного ─────────────────── */
const hex = String(client.accent || BASE.accent).toLowerCase();
if (!/^#[0-9a-f]{6}$/.test(hex)) {
  console.error('accent должен быть в виде #rrggbb');
  process.exit(1);
}
const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lighten = (c, k) => Math.min(255, Math.round(c + (255 - c) * k));
const accentHi = String(client.accentHi || '#' + rgb.map((c) => lighten(c, 0.22).toString(16).padStart(2, '0')).join('')).toLowerCase();
const accentSoft = `rgba(${rgb.join(', ')}, .12)`;

/* ── пары «было → стало» ───────────────────────────────────── */
const pairs = [];
const add = (from, to, note) => {
  if (!from) return;
  if (from === to) return;
  pairs.push({ from, to, note });
};

add(BASE.brand, client.brand, 'название');
add(BASE.tagline, client.tagline || BASE.tagline, 'слоган');
add(BASE.phoneText, client.phoneText, 'телефон');
add(`tel:${BASE.phoneHref}`, `tel:${client.phoneHref}`, 'телефон в ссылке');
add(BASE.email, client.email, 'почта');
add(BASE.address, client.address, 'адрес');
add(BASE.hours, client.hours || BASE.hours, 'часы работы');
add(BASE.master, client.master, 'мастер');
add(BASE.title, client.title || `${client.brand}: автосервис`, 'title');
add(BASE.description, client.description || BASE.description, 'description');
add(BASE.accent, hex, 'акцент');
add(BASE.accentHi, accentHi, 'акцент светлый');
add(BASE.accentSoft, accentSoft, 'акцент прозрачный');
if (client.siteUrl) add(BASE.siteUrl, client.siteUrl.replace(/\/+$/, ''), 'адрес сайта');
if (client.apiOrigin !== undefined && client.apiOrigin !== '') add(BASE.apiUrl, client.apiOrigin.replace(/\/+$/, ''), 'адрес API');

/* «лет на Рябиновой» — город и улица меняются вместе */
add(`<b class="stat__n">${BASE.years}</b><span>лет на ${BASE.street}</span>`,
  `<b class="stat__n">${client.years || BASE.years}</b><span>лет на ${client.street || BASE.street}</span>`,
  'статистика: стаж и улица');

/* длинные строки меняем первыми, иначе «ОСЬ» съест кусок заголовка */
pairs.sort((a, b) => b.from.length - a.from.length);

/* ── блоки услуг ───────────────────────────────────────────── */
const htmlRows = client.services.map((s) => `        <article class="srow">
          <div class="srow__body">
            <h3 class="srow__t">${s.name}</h3>
            <p class="srow__d">${s.desc}</p>
          </div>
          <div class="srow__right">
            <span class="srow__price">${s.price}</span>
            <span class="srow__dur">${s.dur}</span>
          </div>
        </article>`).join('\n');

const jsRows = client.services.map((s) => {
  const kw = s.kw || s.name.toLowerCase().replace(/[^а-яёa-z0-9 ]+/gi, '').split(/\s+/).slice(0, 2).join('|');
  return `    { id: '${s.id}', name: '${s.name}', price: '${s.price}', dur: '${s.dur}',
      desc: '${s.desc.replace(/'/g, "\\'")}',
      kw: /${kw}/i }`;
}).join(',\n');

const workerRows = client.services
  .map((s) => `  { id: '${s.id}', name: '${s.name}', price: '${s.price}', dur: '${s.dur}' }`)
  .join(',\n');

const blocks = {
  'docs/index.html': { begin: '<!-- @services:begin', end: '<!-- @services:end -->', body: htmlRows },
  'docs/app.js': { begin: '/* @services:begin', end: '/* @services:end */', body: jsRows },
  'worker.js': { begin: '/* @services:begin', end: '/* @services:end */', body: workerRows }
};

/* ── куда пишем ────────────────────────────────────────────── */
const COPY = ['docs', 'worker.js', 'wrangler.toml', 'schema.sql', 'server.mjs', 'README.md', 'package.json'];
const WORK = outDir ? path.resolve(ROOT, outDir) : ROOT;

if (outDir) {
  fs.mkdirSync(WORK, { recursive: true });
  for (const item of COPY) {
    const src = path.join(ROOT, item);
    if (!fs.existsSync(src)) continue;
    fs.cpSync(src, path.join(WORK, item), { recursive: true });
  }
  fs.copyFileSync(path.join(ROOT, 'rebrand.mjs'), path.join(WORK, 'rebrand.mjs'));
  fs.copyFileSync(path.join(ROOT, jsonPath), path.join(WORK, 'client.json'));
  console.log('Скопировано в ' + WORK);
}

/* ── применение ────────────────────────────────────────────── */
const report = [];
let totalChanges = 0;

for (const rel of FILES) {
  const from = path.join(WORK, rel);
  if (!fs.existsSync(from)) { report.push(`— ${rel}: нет файла, пропуск`); continue; }

  let text = fs.readFileSync(from, 'utf8');
  const before = text;
  let count = 0;

  for (const p of pairs) {
    const parts = text.split(p.from);
    if (parts.length > 1) {
      count += parts.length - 1;
      text = parts.join(p.to);
    }
  }

  const blk = blocks[rel];
  if (blk) {
    const b = text.indexOf(blk.begin);
    const e = text.indexOf(blk.end);
    if (b < 0 || e < 0) {
      report.push(`! ${rel}: не найдены маркеры услуг`);
    } else {
      const fromEnd = b + text.slice(b).indexOf('\n') + 1;
      const lineStart = text.lastIndexOf('\n', e) + 1;
      const indent = text.slice(lineStart, e);
      text = text.slice(0, fromEnd) + blk.body + '\n' + indent + text.slice(e);
      count += 1;
    }
  }

  // абсолютные адреса в head: ставим ровно те, что заданы в client.siteUrl
  if (rel === 'docs/index.html') {
    const site = String(client.siteUrl || BASE.siteUrl).replace(/\/+$/, '');
    const setAttr = (re, value) => {
      const hit = text.match(re);
      if (!hit) { report.push(`! ${rel}: не найден тег ${re.source.slice(0, 24)}`); return; }
      if (hit[2] !== value) {
        text = text.replace(re, (m, a, b, c) => a + value + c);
        count += 1;
      }
    };
    setAttr(/(<meta property="og:image" content=")([^"]*)(" \/>)/, site + '/img/og.jpg');
    setAttr(/(<meta property="og:url" content=")([^"]*)(" \/>)/, site + '/');
    setAttr(/(<meta name="twitter:image" content=")([^"]*)(" \/>)/, site + '/img/og.jpg');
    setAttr(/(<link rel="canonical" href=")([^"]*)(" \/>)/, site + '/');
    // пустой адрес API на своём домене: оставляем мета-тег пустым
    if (client.apiOrigin === '') {
      text = text.replace(/<meta name="api-origin" content="[^"]*" \/>/, '<meta name="api-origin" content="" />');
    }
  }

  if (text !== before) {
    totalChanges += count;
    report.push(`✓ ${rel}: ${count} замен`);
    if (write || outDir) fs.writeFileSync(from, text, 'utf8');
  } else {
    report.push(`· ${rel}: без изменений`);
  }
}

/* ── вывод ─────────────────────────────────────────────────── */
console.log(`\nКлиент: ${client.brand}  ·  ${client.phoneText}  ·  ${client.address}`);
console.log(`Акцент: ${hex} → светлый ${accentHi}, мягкий ${accentSoft}`);
console.log(`Услуг: ${client.services.length}\n`);
report.forEach((r) => console.log('  ' + r));
console.log('');

if (outDir) {
  console.log(`Готово: ${WORK}\nВсего изменений: ${totalChanges}. Запустите там: node server.mjs 4321`);
} else if (!write) {
  console.log('Это примерка. Ничего не записано. Добавьте --write, чтобы применить.');
} else {
  console.log(`Записано. Всего изменений: ${totalChanges}. Проверьте git diff и прогоните сайт локально.`);
}
