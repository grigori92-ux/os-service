# Что осталось под клиента

Демо доведено до состояния «работает и выглядит как продукт». Ниже ровно то, что
меняется под конкретного клиента, и в каком порядке.

---

## 1. Данные клиента: 15 минут

Всё лежит в одном файле — `client.json`. Поменяли, применили, посмотрели:

```bash
node rebrand.mjs client.json            # примерка: показывает, что заменится
node rebrand.mjs client.json --write    # применить
```

Проверка на живом примере: `clients/example-garage12.json` собирает копию с
другим названием, городом, телефоном, зелёным акцентом и четырьмя услугами.

```bash
node rebrand.mjs clients/example-garage12.json --out ../garage12
cd ../garage12 && node server.mjs 4321
```

Что подставляется автоматически:

| Поле | Куда попадает |
| --- | --- |
| `brand`, `tagline` | логотип в шапке и подвале, `<title>`, og-теги, ассистент, админка, политика |
| `phoneText`, `phoneHref` | шапка, подвал, текст ассистента, ссылка `tel:` |
| `email` | подвал, политика обработки данных |
| `address`, `hours`, `street`, `years` | подвал, ассистент, строка «N лет на улице» |
| `master` | блок «Видно, что с машиной», ответы ассистента |
| `accent`, `accentHi` | `--accent`, `--accent-hi`, `--accent-soft` в CSS и админке |
| `title`, `description`, `siteUrl` | SEO, og:url, og:image, canonical |
| `apiOrigin` | откуда сайт берёт API (пусто = тот же домен) |
| `services[]` | список услуг на главной, в записи, в ассистенте и в воркере |

`services` — массив объектов `{ id, name, price, dur, desc, kw }`.
`id` латиницей (уходит в базу), `kw` — регулярка для ассистента, по которой он
узнаёт услугу в свободном тексте клиента.

После `--write` всегда: `git diff` → локальный прогон → деплой.

## 2. Что докручивается руками (2–3 часа)

Скрипт не трогает смысловые блоки, их надо переписать под клиента:

- **Фото** — `docs/img/hero.jpg`, `process.jpg`, `instrument.jpg`. Свои фото
  клиента конвертировать в jpg, ширину 1400–1800px, вес до 200 КБ.
- **Первый экран** — заголовок «Ремонт без второго заезда» и подзаголовок в
  `docs/index.html`, блок `.hero`.
- **Три шага** (`.process`) — как реально устроен приём машины у клиента.
- **Отзыв** (`.quote`) — настоящий отзыв с именем и машиной, а не выдуманный.
- **FAQ** (`.faq`) — вопросы, которые клиенту задают по телефону.
- **Цифры** в блоке `.stats` — 6 400 ремонтов, рейтинг 4,9: подставить реальные
  или убрать блок.
- **Политика данных** — `docs/privacy.html`, юридический текст под клиента.

## 3. Домен клиента

Домен покупает клиент на себя (200–400 ₽/год). Дальше два варианта.

### Вариант А, быстрый: домен на GitHub Pages, API отдельно

1. В репозитории сайта: Settings → Pages → Custom domain → вписать домен.
2. В DNS у регистратора:

   | Тип | Имя | Значение |
   | --- | --- | --- |
   | A | `@` | `185.199.108.153` |
   | A | `@` | `185.199.109.153` |
   | A | `@` | `185.199.110.153` |
   | A | `@` | `185.199.111.153` |
   | CNAME | `www` | `grigori92-ux.github.io` |

3. Через 15–60 минут включить **Enforce HTTPS** в Pages.
4. Обновить `client.json`: `siteUrl` = новый домен, `apiOrigin` =
   `https://os-service.<аккаунт>.workers.dev`, затем
   `node rebrand.mjs client.json --write` и коммит.
5. В воркере ничего менять не нужно: CORS открыт, токен ходит в заголовке.

### Вариант Б, всё на одном домене: сайт и API отдаёт Worker

Чище для клиента: один домен, нет кросс-доменных запросов.

1. `npx wrangler deploy` — воркер уже раздаёт `docs/` через привязку `ASSETS`.
2. Cloudflare → Workers & Pages → воркер → Settings → Domains & Routes →
   Add custom domain → `клиент.рф`.
3. DNS: `CNAME @ → os-service.<аккаунт>.workers.dev` (или A-записи, которые даст
   Cloudflare при проксировании).
4. В `client.json`: `siteUrl` = домен, `apiOrigin` = `""`, затем
   `node rebrand.mjs client.json --write` и `npx wrangler deploy`.
5. В `wrangler.toml` поменять `name` и `database_name`, базу создать заново:
   `npx wrangler d1 create <имя>-db`, `npx wrangler d1 execute <имя>-db --file schema.sql --remote`.

`www` в обоих вариантах: CNAME на основной домен либо Redirect Rule в Cloudflare.

## 4. Перед реальными клиентами

Сейчас это демо с открытыми дверями. Перед сдачей:

```bash
# 1. пароль админки (сейчас os-admin)
npx wrangler secret put ADMIN_PASSWORD
# 2. выключить показ кода входа на экране
#    wrangler.toml: SHOW_DEMO_CODE = "0"
# 3. уведомления о заявках
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
# 4. почистить тестовые заявки
node reset-db.mjs
# 5. деплой
npx wrangler deploy
```

Ещё до старта: подключить SMS-код вместо демо-кода (сейчас код показывается на
экране), проверить ссылку на политику в подвале, настроить бэкап D1
(`npx wrangler d1 export <db> --output backup.sql`).

## 5. Что стоит денег

| Статья | Цена |
| --- | --- |
| Домен | 200–400 ₽/год, платит клиент |
| Хостинг сайта и API | 0 ₽ (Cloudflare Workers free: 100 000 запросов/день) |
| База D1 | 0 ₽ до 5 ГБ (free tier) |
| Поддержка и правки | 1 500–3 000 ₽/мес, отдельным договором |

## 6. Как проверить, что всё живо

```bash
node server.mjs 4321                     # локально, данные в data/os.db
curl http://127.0.0.1:4321/api/health     # {"ok":true,...}
```

Живой стенд: сайт `https://grigori92-ux.github.io/os-service/`,
админка `/admin.html` (пароль `os-admin`), API
`https://os-service.grigori92.workers.dev/api/health`.

Сквозной тест руками: запись → заявка в админке → смена статуса → статус виден
в кабинете клиента.
