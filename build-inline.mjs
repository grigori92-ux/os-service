/**
 * Готовит публичную версию без бинарных запросов:
 * шрифты вшиваются в styles.css, фотографии — в index.html.
 * Повторный запуск безопасен: уже вшитые данные не переобрабатываются.
 */
import fs from 'node:fs';
import path from 'node:path';

const PUB = path.join(process.cwd(), 'docs');
const SRC = path.join(PUB, '_src');
fs.mkdirSync(SRC, { recursive: true });

const read = (p) => fs.readFileSync(p, 'utf8');
const exists = (p) => fs.existsSync(p);

/* ── 1. шрифты → base64 внутрь styles.css ─────────────────── */
const stylesPath = path.join(PUB, 'styles.css');
let styles = read(stylesPath);

if (!styles.includes('data:font/woff2')) {
  // сохраняем исходник
  if (!exists(path.join(SRC, 'styles.css'))) fs.writeFileSync(path.join(SRC, 'styles.css'), styles, 'utf8');

  const fontsCss = read(path.join(PUB, 'fonts', 'fonts.css'));
  const inlined = fontsCss.replace(/url\((?!data:)([^)]+\.woff2)\)/g, (_, file) => {
    const name = file.replace(/^fonts\//, '');
    const bin = fs.readFileSync(path.join(PUB, 'fonts', name));
    return `url(data:font/woff2;base64,${bin.toString('base64')})`;
  });
  styles = inlined + '\n' + styles;
  fs.writeFileSync(stylesPath, styles, 'utf8');
  console.log('шрифты вшиты в styles.css, размер:', Math.round(styles.length / 1024), 'КБ');
} else {
  console.log('шрифты уже вшиты');
}

/* ── 2. фото → base64 внутрь index.html ───────────────────── */
const indexPath = path.join(PUB, 'index.html');
let html = read(indexPath);

if (!html.includes('data:image/jpeg;base64')) {
  if (!exists(path.join(SRC, 'index.html'))) fs.writeFileSync(path.join(SRC, 'index.html'), html, 'utf8');

  for (const file of ['hero.jpg', 'process.jpg', 'instrument.jpg']) {
    const p = path.join(PUB, 'img', file);
    if (!exists(p)) continue;
    const b64 = fs.readFileSync(p).toString('base64');
    html = html.split(`"img/${file}"`).join(`"data:image/jpeg;base64,${b64}"`);
  }
  fs.writeFileSync(indexPath, html, 'utf8');
  console.log('фото вшиты в index.html, размер:', Math.round(html.length / 1024), 'КБ');
} else {
  console.log('фото уже вшиты');
}

/* ── 3. убираем ссылки на fonts.css во всех html ──────────── */
for (const f of ['index.html', 'admin.html', 'privacy.html']) {
  const p = path.join(PUB, f);
  if (!exists(p)) continue;
  let h = read(p);
  const before = h;
  h = h.replace(/<link rel="stylesheet" href="fonts\/fonts\.css"[^>]*>\s*/gi, '');
  if (h !== before) { fs.writeFileSync(p, h, 'utf8'); console.log('убрана ссылка на fonts.css в', f); }
}

console.log('готово');
