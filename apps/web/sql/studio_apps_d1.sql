-- DustSwap Onchain Studio — Cloudflare D1 (SQLite) schema for user-hosted Base Mini Apps.
-- Zero Railway Postgres load. Apply manually with:
--   wrangler d1 execute dustswap-studio-apps --remote --file=./sql/studio_apps_d1.sql
-- Note: miniAppStore.ts also idempotently bootstraps & migrates this table on first edge request.

CREATE TABLE IF NOT EXISTS studio_apps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  slug_lower TEXT NOT NULL UNIQUE,
  owner_address TEXT NOT NULL,
  app_mode TEXT NOT NULL DEFAULT 'contract' CHECK (app_mode IN ('contract', 'hub', 'links')),
  chain_id INTEGER NOT NULL DEFAULT 8453,
  contract_address TEXT,
  module_type TEXT,
  app_name TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  primary_category TEXT NOT NULL DEFAULT 'social',
  tags_json TEXT NOT NULL DEFAULT '[]',
  button_title TEXT NOT NULL DEFAULT 'Open App',
  theme TEXT NOT NULL DEFAULT 'cobalt',
  accent_color TEXT NOT NULL DEFAULT '#1B4BFF',
  splash_bg_color TEXT NOT NULL DEFAULT '#F4EFE6',
  icon_url TEXT NOT NULL DEFAULT '',
  splash_image_url TEXT NOT NULL DEFAULT '',
  hero_image_url TEXT NOT NULL DEFAULT '',
  screenshot_urls_json TEXT NOT NULL DEFAULT '[]',
  links_json TEXT NOT NULL DEFAULT '[]',
  extra_contracts_json TEXT NOT NULL DEFAULT '[]',
  quick_tip_enabled INTEGER NOT NULL DEFAULT 1,
  quick_tip_recipient TEXT,
  base_app_id TEXT,
  builder_code TEXT,
  builder_code_mode TEXT NOT NULL DEFAULT 'platform' CHECK (builder_code_mode IN ('platform', 'shared', 'exclusive')),
  exclusive_builder_unlocked INTEGER NOT NULL DEFAULT 0,
  builder_unlock_tx_hash TEXT UNIQUE,
  builder_unlocked_at TEXT,
  webhook_url TEXT,
  fc_account_association_json TEXT,
  noindex INTEGER NOT NULL DEFAULT 0,
  custom_domain TEXT,
  custom_domain_lower TEXT UNIQUE,
  cf_hostname_id TEXT,
  custom_domain_status TEXT NOT NULL DEFAULT 'none' CHECK (custom_domain_status IN ('none', 'pending_dns', 'pending_ssl', 'active', 'failed')),
  custom_domain_verification_json TEXT NOT NULL DEFAULT '{}',
  interaction_count INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_studio_apps_owner
  ON studio_apps (owner_address, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_studio_apps_contract
  ON studio_apps (chain_id, contract_address);

CREATE INDEX IF NOT EXISTS idx_studio_apps_cf_hostname
  ON studio_apps (cf_hostname_id);

CREATE INDEX IF NOT EXISTS idx_studio_apps_directory
  ON studio_apps (published, noindex, primary_category, updated_at DESC);
