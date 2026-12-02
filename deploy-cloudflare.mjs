/**
 * Деплой на Cloudflare: создаёт D1, применяет схему, публикует воркер.
 * Запуск: node deploy-cloudflare.mjs
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const run = (cmd, opts = {}) => {
  console.log('→ ' + cmd);
  return execSync(cmd, { encoding: 'utf8', stdio: opts.quiet ? 'pipe' : 'inherit', ...opts });
};

const capture = (cmd) => execSync(cmd, { encoding: 'utf8' });

// 1. проверка входа
try {
  const who = capture('npx wrangler whoami');
  const m = who.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+/);
  console.log('вход выполнен:', m ? m[0] : 'да');
} catch {
  console.error('Нет входа в Cloudflare. Сначала: npx wrangler login');
  process.exit(1);
}

// 2. база D1
const DB_NAME = 'os-service-db';
let dbId = '';

try {
  const list = JSON.parse(capture(`npx wrangler d1 list --json`));
  const found = Array.isArray(list) ? list.find((d) => d.name === DB_NAME) : null;
  if (found) { dbId = found.uuid || found.id; console.log('база уже есть:', dbId); }
} catch { /* список может не парситься — создадим вслепую */ }

if (!dbId) {
  const out = capture(`npx wrangler d1 create ${DB_NAME}`);
  const m = out.match(/database_id\s*=\s*"([^"]+)"/) || out.match(/"uuid":\s*"([^"]+)"/);
  if (!m) { console.error('не удалось получить database_id:\n' + out); process.exit(1); }
  dbId = m[1];
  console.log('база создана:', dbId);
}

// 3. подставляем id в wrangler.toml
let toml = fs.readFileSync('wrangler.toml', 'utf8');
toml = toml.replace(/database_id\s*=\s*"[^"]*"/, `database_id = "${dbId}"`);
fs.writeFileSync('wrangler.toml', toml, 'utf8');
console.log('wrangler.toml обновлён');

// 4. схема
run(`npx wrangler d1 execute ${DB_NAME} --remote --file=./schema.sql -y`);

// 5. публикация
run('npx wrangler deploy');

console.log('\nГотово. Адрес смотри в выводе выше (строка с *.workers.dev)');
