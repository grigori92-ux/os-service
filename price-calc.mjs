/**
 * Калькулятор правок по Тильде: текст задач → вилка стоимости.
 * Запуск: node price-calc.mjs "текст задач"
 * Или:    node price-calc.mjs < файл.txt
 */
import fs from 'node:fs';

const RULES = [
  { keys: /лендинг с нуля|новый сайт|разработ\w* сайт|сделать сайт|сайт под ключ/i,
    name: 'Лендинг с нуля', min: 15000, max: 35000, note: '3–5 дней' },
  { keys: /многостранич|5 страниц|шести страниц|структур\w* сайта|несколько страниц/i,
    name: 'Многостраничный сайт', min: 30000, max: 70000, note: '1–2 недели' },
  { keys: /магазин|корзин|оплат\w*|доставк\w*|товар\w*/i,
    name: 'Магазин / оплата', min: 30000, max: 60000, note: '1–2 недели' },
  { keys: /перенос|перевести|аккаунт подрядчик|чужой аккаунт|сменить аккаунт/i,
    name: 'Перенос аккаунта Тильды', min: 1500, max: 2500, note: '30 мин, нужны обе почты' },
  { keys: /защит\w* от бот|бот\w*|спам|капч|captcha|много заявок мусор/i,
    name: 'Защита от ботов', min: 8000, max: 15000, note: '2–3 дня: капча, honeypot, фильтр заявок' },
  { keys: /зеро|zero[- ]?block|зеро[- ]?блок/i,
    name: 'Правка в Zero Block', min: 3000, max: 6000, note: '2–3 часа' },
  { keys: /мобильн|адаптив|телефон\w* верси|криво на телефоне/i,
    name: 'Мобильная версия', min: 4000, max: 8000, note: '4–8 часов' },
  { keys: /форм\w*|заявк\w* не|не приход\w* заявк|отправк\w* форм|обратн\w* связ/i,
    name: 'Форма и приём заявок', min: 2000, max: 4000, note: '1–2 часа' },
  { keys: /crm|битрикс|amocrm|амо ?crm|amo/i,
    name: 'Подключение CRM', min: 3000, max: 6000, note: '2–3 часа' },
  { keys: /телеграм|telegram|бот[а-я]* в тг|уведомлени/i,
    name: 'Telegram-уведомления', min: 2000, max: 4000, note: '1–2 часа' },
  { keys: /домен|dns|ssl|сертификат|https/i,
    name: 'Домен и SSL', min: 1500, max: 2500, note: '30 мин' },
  { keys: /скорост|груз\w*|оптимизац|вес страниц|долго груз/i,
    name: 'Ускорение сайта', min: 3000, max: 6000, note: '2–4 часа' },
  { keys: /seo|титл|title|мета|description|индексац|выдач/i,
    name: 'SEO-настройки', min: 2500, max: 5000, note: '2 часа' },
  { keys: /квиз|попап|всплывающ|окно подписк/i,
    name: 'Квиз или попап', min: 2000, max: 4000, note: '1–2 часа' },
  { keys: /анимац|эффект\w*|появлени/i,
    name: 'Анимация', min: 1500, max: 3000, note: '1–2 часа' },
  { keys: /блок\w*|секци\w*|добавить раздел|перестроить/i,
    name: 'Блоков: 1–3', min: 1500, max: 3000, note: 'по 30–60 мин за блок' },
  { keys: /фото|картинк|галере|изображени/i,
    name: 'Замена фото / галереи', min: 1500, max: 2500, note: '1–2 часа' },
  { keys: /текст|заголовк|описани|контент|переписа/i,
    name: 'Правка текстов', min: 1500, max: 3000, note: '1–2 часа' },
];

const raw = process.argv.slice(2).join(' ').trim() || fs.readFileSync(0, 'utf8');
const text = raw.toLowerCase();

let found = RULES.filter((r) => r.keys.test(text));
if (!found.length) {
  found = [{ name: 'Мелкие правки (оценка по описанию)', min: 1500, max: 3000, note: 'уточнить объём' }];
}

const sumMin = found.reduce((a, r) => a + r.min, 0);
const sumMax = found.reduce((a, r) => a + r.max, 0);

console.log('Задачи:');
for (const r of found) {
  console.log(`  • ${r.name} — ${r.min.toLocaleString('ru-RU')}–${r.max.toLocaleString('ru-RU')} ₽  (${r.note})`);
}
console.log(`\nИтого по вилке: ${sumMin.toLocaleString('ru-RU')}–${sumMax.toLocaleString('ru-RU')} ₽`);

// одна цифра для звонка: ниже средней вилки не опускаемся
const quote = Math.round(((sumMin + sumMax) / 2) / 500) * 500;
console.log(`Называть на звонке: от ${quote.toLocaleString('ru-RU')} ₽`);
const floor = Math.round((sumMin * 0.9) / 500) * 500;
console.log(`Если давят по цене: ${floor.toLocaleString('ru-RU')} ₽ — нижняя граница, ниже не идти.`);
