-- Read-only post-migration verification. Expect one Arc Mainnet registry row.
SELECT chain_id, chain_slug, name, native_token_id, wrapped_token_address, explorer_url
FROM public.chain_registry WHERE chain_id = 5042;

-- Expect all eight seeded addresses with the verified on-chain decimals, active, and with a logo.
WITH expected(address, symbol, decimals) AS (VALUES
  ('0x3600000000000000000000000000000000000000', 'USDC', 6),
  ('0x128cc466b61f542da60c70e3aa11c10e19b84edb', 'WETH', 18),
  ('0xbef5f6d51cb62b58e6a8f77868681825c6fe21c1', 'EURC', 6),
  ('0x171a4217b86a807a64eb94757db6849fb4bdbaa0', 'cirBTC', 8),
  ('0x8c4252c87081c88c6ad57d6dd97e1cafebf842b7', 'VIRTUAL', 18),
  ('0xece5ca8bf9220718e5727754026757512212cb3c', 'ARGUS', 18),
  ('0xbc43ce8dec648ea298c4275559b81d6261c90b67', 'TOLLY', 18),
  ('0xeb64987643db71c76b2a2be7e723decc995e5b37', 'COOL', 18)
)
SELECT e.address, t.symbol, t.decimals, t.is_active, t.logo_uri IS NOT NULL AS has_logo,
       (t.symbol = e.symbol AND t.decimals = e.decimals AND t.is_active AND t.logo_uri IS NOT NULL) AS passed
FROM expected e LEFT JOIN public.tokens t ON t.chain_id = 5042 AND lower(t.address) = e.address
ORDER BY e.address;

SELECT indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'tokens'
  AND indexname = 'idx_tokens_chain_address_unique';

-- Existing chain rows remain untouched.
SELECT chain_id, count(*)::int AS token_count FROM public.tokens
WHERE chain_id IN (8453, 1, 56, 4663, 42161, 10, 5042)
GROUP BY chain_id
ORDER BY chain_id;
