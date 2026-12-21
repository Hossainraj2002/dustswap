-- DustSwap Wallet Shield (/revoke) & Onchain Studio (/studio) persistence tables.
-- Follows Postgres best practices: timestamptz, explicit lowercase address normalization,
-- composite indexes matching live query access patterns, and idempotent DDL.

BEGIN;

CREATE TABLE IF NOT EXISTS public.studio_deployments (
  id BIGSERIAL PRIMARY KEY,
  chain_id INTEGER NOT NULL,
  contract_address TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  creator_address TEXT NOT NULL,
  module_type TEXT NOT NULL CHECK (module_type IN ('guestbook', 'tipjar', 'token', 'edition', 'poll')),
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL DEFAULT 'cobalt',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  interaction_count INTEGER NOT NULL DEFAULT 0,
  verified_onchain BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS studio_deployments_chain_contract_uidx
  ON public.studio_deployments (chain_id, LOWER(contract_address));

CREATE INDEX IF NOT EXISTS studio_deployments_creator_created_idx
  ON public.studio_deployments (LOWER(creator_address), created_at DESC);

CREATE INDEX IF NOT EXISTS studio_deployments_module_created_idx
  ON public.studio_deployments (module_type, created_at DESC);

CREATE INDEX IF NOT EXISTS studio_deployments_created_idx
  ON public.studio_deployments (created_at DESC);

CREATE TABLE IF NOT EXISTS public.revoke_events (
  id BIGSERIAL PRIMARY KEY,
  chain_id INTEGER NOT NULL,
  user_address TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  revoked_count INTEGER NOT NULL DEFAULT 1,
  protected_usd NUMERIC(18, 2) NOT NULL DEFAULT 0,
  grade_before TEXT NOT NULL DEFAULT 'C',
  grade_after TEXT NOT NULL DEFAULT 'A+',
  score_after INTEGER NOT NULL DEFAULT 100,
  revoked_spenders JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS revoke_events_chain_tx_uidx
  ON public.revoke_events (chain_id, LOWER(tx_hash));

CREATE INDEX IF NOT EXISTS revoke_events_user_created_idx
  ON public.revoke_events (LOWER(user_address), created_at DESC);

COMMIT;
