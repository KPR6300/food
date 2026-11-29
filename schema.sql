CREATE DATABASE IF NOT EXISTS bhargavi_cloud
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE bhargavi_cloud;

CREATE TABLE IF NOT EXISTS app_metadata (
  meta_key VARCHAR(100) NOT NULL PRIMARY KEY,
  meta_value VARCHAR(255) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orders (
  code CHAR(10) NOT NULL PRIMARY KEY,
  created_at VARCHAR(40) NOT NULL,
  order_data JSON NOT NULL,
  INDEX orders_created_at_idx (created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS menu_availability (
  item_id VARCHAR(80) NOT NULL PRIMARY KEY,
  available BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS discounts (
  discount_id VARCHAR(80) NOT NULL PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  subscription_data JSON NOT NULL
) ENGINE=InnoDB;
