-- DustSweep Arc Mainnet (chainId 5042). Additive, transactional and idempotent.
-- Prerequisites: dustsweep_schema.sql and multichain_ethereum.sql (chain/address uniqueness).
-- Apply before adding 5042 to DUST_SWEEP_ENABLED_CHAIN_IDS, then run multichain_arc_verify.sql.
-- These rows are metadata hints, not a discovery visibility gate. No existing chain's rows are modified.
-- Note: 0x3600000000000000000000000000000000000000 is Arc's native gas USDC ERC-20 interface (6 dec).
-- Symbols, names, and decimals were checked live on-chain via rpc.mainnet.arc.io.

BEGIN;

-- Fail with a useful message rather than removing another chain's uniqueness constraint.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = c.conkey[1]
    WHERE n.nspname = 'public' AND t.relname = 'tokens'
      AND c.contype = 'u' AND array_length(c.conkey, 1) = 1 AND a.attname = 'address'
  ) OR EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = i.indkey[0]
    WHERE n.nspname = 'public' AND t.relname = 'tokens'
      AND i.indisunique AND i.indnkeyatts = 1 AND a.attname = 'address'
  ) THEN
    RAISE EXCEPTION 'Apply multichain_ethereum.sql before Arc: tokens(address) must be unique per chain, not globally';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tokens_chain_address_unique ON public.tokens(chain_id, address);

INSERT INTO public.chain_registry
  (chain_id, chain_slug, name, native_token_id, wrapped_token_address, explorer_url)
VALUES
  (5042, 'arc', 'Arc', '0x3600000000000000000000000000000000000000',
   '0x128cC466B61f542da60c70e3aA11c10e19B84EDB', 'https://explorer.arc.io')
ON CONFLICT (chain_id) DO UPDATE SET
  chain_slug = EXCLUDED.chain_slug,
  name = EXCLUDED.name,
  native_token_id = EXCLUDED.native_token_id,
  wrapped_token_address = EXCLUDED.wrapped_token_address,
  explorer_url = EXCLUDED.explorer_url,
  updated_at = now();

INSERT INTO public.tokens
  (address, symbol, name, decimals, logo_uri, chain_id, is_active, source, liquidity_usd)
VALUES
  ('0x3600000000000000000000000000000000000000', 'USDC', 'USDC', 6, 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48/logo.png', 5042, true, 'seed', 50000000),
  ('0x128cC466B61f542da60c70e3aA11c10e19B84EDB', 'WETH', 'Wrapped Ether', 18, 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png', 5042, true, 'seed', 1000000),
  ('0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1', 'EURC', 'EURC', 6, 'https://static.debank.com/image/eth_token/logo_url/0x1abaea1f7c830bd89acc67ec4af516284b1bc33c/790d0c3a6da87111b66255c0d57108fa.png', 5042, true, 'seed', 1000000),
  ('0x171A4217b86A807A64eB94757Db6849fb4bDbAA0', 'cirBTC', 'Circle Wrapped Bitcoin', 8, 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/bitcoin/info/logo.png', 5042, true, 'seed', 10000000),
  ('0x8C4252c87081c88c6Ad57d6dD97E1cAFebF842B7', 'VIRTUAL', 'Virtuals Protocol', 18, 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0x44ff8620b8cA30902395A7bD3F2407e1A091BF73/logo.png', 5042, true, 'seed', 25000),
  ('0xeCe5cA8bf9220718E5727754026757512212cb3c', 'ARGUS', 'Argus', 18, 'https://coin-images.coingecko.com/coins/images/102178392/large/argus-token.png?1789463380', 5042, true, 'seed', 250000),
  ('0xBc43CE8DEc648EA298C4275559b81D6261c90b67', 'TOLLY', 'Tolly', 18, 'https://coin-images.coingecko.com/coins/images/102178398/large/tolly.webp?1789479311', 5042, true, 'seed', 125000),
  ('0xEb64987643db71c76b2a2BE7E723DECC995E5b37', 'COOL', 'usdc is cool', 18, 'https://coin-images.coingecko.com/coins/images/102178397/large/cool.webp?1789479035', 5042, true, 'seed', 60000)
ON CONFLICT (chain_id, address) DO UPDATE SET
  symbol = EXCLUDED.symbol,
  name = EXCLUDED.name,
  decimals = EXCLUDED.decimals,
  logo_uri = EXCLUDED.logo_uri,
  is_active = EXCLUDED.is_active,
  liquidity_usd = EXCLUDED.liquidity_usd,
  last_checked = now();

COMMIT;
