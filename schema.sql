-- ОСЬ — схема базы для Cloudflare D1 (SQLite)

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

CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings (date);
CREATE INDEX IF NOT EXISTS idx_audit_ip ON audit (ip, at);
