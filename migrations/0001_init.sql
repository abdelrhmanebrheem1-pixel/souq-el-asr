-- SOUQ EL ASR — initial schema (Cloudflare D1 / SQLite)
PRAGMA foreign_keys = ON;

CREATE TABLE admin_users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name  TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_login_at TEXT
);

CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_sessions_expires ON admin_sessions(expires_at);

CREATE TABLE rate_limits (
  key          TEXT PRIMARY KEY,
  count        INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

CREATE TABLE categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name_ar     TEXT NOT NULL,
  name_en     TEXT,
  slug        TEXT NOT NULL UNIQUE,
  description TEXT,
  image_url   TEXT,
  image_ref   TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_categories_order ON categories(is_active, sort_order);

CREATE TABLE products (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id  INTEGER REFERENCES categories(id) ON DELETE RESTRICT,
  name_ar      TEXT NOT NULL,
  name_en      TEXT,
  search_text  TEXT NOT NULL DEFAULT '',
  description  TEXT,
  image_url    TEXT,
  image_ref    TEXT,
  price        REAL NOT NULL CHECK (price >= 0),
  sale_price   REAL CHECK (sale_price IS NULL OR sale_price >= 0),
  unit         TEXT NOT NULL DEFAULT 'kg',
  min_qty      REAL NOT NULL DEFAULT 1 CHECK (min_qty > 0),
  qty_step     REAL NOT NULL DEFAULT 1 CHECK (qty_step > 0),
  alt_units    TEXT,                       -- JSON: [{unit,price,sale_price,factor}]
  track_stock  INTEGER NOT NULL DEFAULT 1,
  stock        REAL NOT NULL DEFAULT 0 CHECK (stock >= 0),  -- in the primary unit
  is_active    INTEGER NOT NULL DEFAULT 1,
  is_available INTEGER NOT NULL DEFAULT 1, -- manual "temporarily unavailable" switch
  is_featured  INTEGER NOT NULL DEFAULT 0,
  is_bestseller INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_products_cat      ON products(category_id, is_active);
CREATE INDEX idx_products_created  ON products(is_active, created_at DESC);
CREATE INDEX idx_products_featured ON products(is_active, is_featured);
CREATE INDEX idx_products_best     ON products(is_active, is_bestseller);
CREATE INDEX idx_products_name     ON products(name_ar);

CREATE TABLE product_images (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url        TEXT NOT NULL,
  image_ref  TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_product_images_product ON product_images(product_id, sort_order);

CREATE TABLE customers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  phone         TEXT NOT NULL UNIQUE,
  phone2        TEXT,
  address       TEXT,
  area          TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_order_at TEXT
);

CREATE TABLE orders (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number   TEXT NOT NULL UNIQUE,
  customer_id    INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name  TEXT NOT NULL,
  phone          TEXT NOT NULL,
  phone2         TEXT,
  address        TEXT NOT NULL,
  area           TEXT,
  notes          TEXT,
  payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  status         TEXT NOT NULL DEFAULT 'new'
                 CHECK (status IN ('new','confirmed','preparing','out_for_delivery','completed','cancelled')),
  subtotal       REAL NOT NULL,
  delivery_fee   REAL NOT NULL DEFAULT 0,
  total          REAL NOT NULL,
  stock_released INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_orders_status_created ON orders(status, created_at DESC);
CREATE INDEX idx_orders_created        ON orders(created_at DESC);
CREATE INDEX idx_orders_phone          ON orders(phone);
CREATE INDEX idx_orders_customer       ON orders(customer_id);

CREATE TABLE order_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id   INTEGER REFERENCES products(id) ON DELETE SET NULL,
  name_ar      TEXT NOT NULL,            -- snapshot
  unit         TEXT NOT NULL,
  unit_label   TEXT NOT NULL,
  quantity     REAL NOT NULL CHECK (quantity > 0),
  unit_price   REAL NOT NULL,
  line_total   REAL NOT NULL,
  stock_deduct REAL NOT NULL DEFAULT 0   -- amount removed from products.stock (primary unit)
);
CREATE INDEX idx_order_items_order   ON order_items(order_id);
CREATE INDEX idx_order_items_product ON order_items(product_id);

CREATE TABLE order_status_history (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status     TEXT NOT NULL,
  note       TEXT,
  changed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_status_history_order ON order_status_history(order_id, id);

CREATE TABLE offers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  description TEXT,
  image_url   TEXT,
  image_ref   TEXT,
  starts_at   TEXT,
  ends_at     TEXT,
  is_active   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_offers_active ON offers(is_active, ends_at);

CREATE TABLE offer_products (
  offer_id    INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  offer_price REAL NOT NULL CHECK (offer_price >= 0),
  PRIMARY KEY (offer_id, product_id)
);
CREATE INDEX idx_offer_products_product ON offer_products(product_id);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
