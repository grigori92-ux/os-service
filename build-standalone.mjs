/**
 * Собирает демо в один самодостаточный HTML: стили, скрипт, шрифты и фото внутри.
 * Результат открывается двойным кликом, без сервера и без внешних путей.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, 'public', p), 'utf8');
const readBin = (p) => fs.readFileSync(path.join(root, 'public', p));
const b64 = (p, mime) => `data:${mime};base64,${readBin(p).toString('base64')}`;

// 1. шрифты: fonts.css + сами woff2 в base64
let fontsCss = read('fonts/fonts.css');
fontsCss = fontsCss.replace(/url\((?!data:)([^)]+\.woff2)\)/g, (_, file) => {
  const p = path.posix.join('fonts', file.replace(/^fonts\//, ''));
  return `url(${b64(p, 'font/woff2')})`;
});

// 2. стили
const styles = read('styles.css');

// 3. скрипт
const js = read('app.js');

// 4. html + картинки внутри
let html = read('index.html');

// убираем внешние подключения
// ВАЖНО: заменяем через функцию, иначе replace() съест `$$` в коде (`$$` = литерал `$`)
html = html.replace(/<link rel="stylesheet" href="fonts\/fonts\.css"[^>]*>\s*/i, '');
html = html.replace(/<link rel="stylesheet" href="styles\.css[^"]*"[^>]*>/i,
  () => `<style>\n${fontsCss}\n${styles}\n</style>`);
html = html.replace(/<script src="app\.js[^"]*"><\/script>/i, () => `<script>\n${js}\n</script>`);

const images = {
  'img/hero.jpg': 'image/jpeg',
  'img/process.jpg': 'image/jpeg',
  'img/instrument.jpg': 'image/jpeg'
};
for (const [file, mime] of Object.entries(images)) {
  if (!fs.existsSync(path.join(root, 'public', file))) { console.warn('нет файла', file); continue; }
  html = html.split(`"${file}"`).join(`"${b64(file, mime)}"`);
}

// в автономном файле абсолютный /privacy не работает — ведём на соседний файл
html = html.split('href="/privacy"').join('href="privacy.html"');

// проверка: не осталось ли внешних ссылок
const leftovers = [...html.matchAll(/(?:src|href)="((?!data:|#|tel:|mailto:)[^"]+)"/g)]
  .map((m) => m[1])
  .filter((u) => !/^https?:\/\//.test(u));

const out = path.join(root, 'os-demo.html');
fs.writeFileSync(path.join(root, out), html, 'utf8');
const size = fs.statSync(path.join(root, out)).size;

console.log('готово:', out);
console.log('вес:', Math.round(size / 1024), 'КБ');
console.log('внешних файловых ссылок осталось:', leftovers.length, leftovers.slice(0, 5));
