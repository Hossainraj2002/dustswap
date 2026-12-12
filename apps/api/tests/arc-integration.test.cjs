// Offline integration coverage for Arc Mainnet (5042): real chain registries, HTTP discovery/quote/build
// handlers, deterministic RPC & aggregator replies, and independently decoded on-chain calldata.
// Run: node --test tests/arc-integration.test.cjs
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const Module = require("node:module");

require("ts-node").register({
  project: path.join(__dirname, "../tsconfig.json"),
  transpileOnly: true,
  compilerOptions: { module: "CommonJS", moduleResolution: "Node" },
});
const {
  encodeAbiParameters,
  encodeFunctionResult,
  decodeAbiParameters,
  decodeFunctionData,
  parseAbi,
} = require("viem");

const USER = "0x1111111111111111111111111111111111111111";
const ROUTER = "0x2222222222222222222222222222222222222222";
const USDC = "0x3600000000000000000000000000000000000000";
const WETH = "0x128cC466B61f542da60c70e3aA11c10e19B84EDB";
const EURC = "0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1";
const CIRBTC = "0x171A4217b86A807A64eB94757Db6849fb4bDbAA0";
const VIRTUAL = "0x8C4252c87081c88c6Ad57d6dD97E1cAFebF842B7";
const UNPRICED = "0xeCe5cA8bf9220718E5727754026757512212cb3c";
const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";

// Official Arc deployments (verified on-chain against chain 5042)
const ARC_UNI_V3 = "0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77";
const ARC_V3_QUOTER = "0x7DfD4F31be6814D2906BDE155c3e1B146EAc1468";
const ARC_UNI_V4_UR = "0x8702463e73f74d0b6765aBceb314Ef07aCb92650";
const ARC_V4_QUOTER = "0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94";
const ARC_UNI_V2 = "0x1f7d7550B1b028f7571E69A784071F0205FD2EfA";
const ARC_KYBER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";
const ARC_LIFI = "0xA4072583658Fae592A3506A42431cb6316a8d40b";
const ARC_OPENOCEAN = "0x6352a56caadC4F1E25CD6c75970Fa768A3304e64";
const ARC_ZEROX = "0x0000000000001fF3684f28c67538d4D072C22734";

// Foreign / decoy addresses that MUST NEVER be used on Arc
const BASE_UNI_V3 = "0x2626664c2603336E57B271c5C0b26F421741e481";
const CANONICAL_DECOY_UNI_V3 = "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45";
const CANONICAL_DECOY_LIFI = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";

const AMOUNT_VIRTUAL = "10000000000000000000"; // 10 VIRTUAL (18 dec)
const AMOUNT_CIRBTC = "100000"; // 0.001 cirBTC (8 dec)
const AMOUNT_WETH = "10000000000000000"; // 0.01 WETH (18 dec)
const MIN_OUT_USDC = "25000000"; // 25 USDC (6 dec)

const rpcCalls = [];
const fetchCalls = [];
let onchainAllowed = true;
let defaultBalance = 10n ** 21n;
const balanceByToken = new Map();
const recordedPoints = [];
let campaignIntakes = 0;
let nativeQuoteOverride = null;
let fetchQuoteOverride = null;
let discoveryBalances = [];
let discoveryAlchemyCalls = 0;
const routeabilityRows = [];
let whitelistRows = [];
const tokenDecimals = new Map([
  [USDC.toLowerCase(), 6],
  [EURC.toLowerCase(), 6],
  [CIRBTC.toLowerCase(), 8],
  [WETH.toLowerCase(), 18],
  [VIRTUAL.toLowerCase(), 18],
  [UNPRICED.toLowerCase(), 18],
]);
const tokenSymbols = new Map([
  [USDC.toLowerCase(), "USDC"],
  [EURC.toLowerCase(), "EURC"],
  [CIRBTC.toLowerCase(), "cirBTC"],
  [WETH.toLowerCase(), "WETH"],
  [VIRTUAL.toLowerCase(), "VIRTUAL"],
  [UNPRICED.toLowerCase(), "ARGUS"],
]);

// Isolate from real local .env files and production services.
for (const key of Object.keys(process.env)) {
  if (/^(DUST_SWEEP_|NEXT_PUBLIC_DUST_SWEEP_|ALCHEMY_|BLOCKSCOUT_)/.test(key)) delete process.env[key];
}
process.env.DUST_SWEEP_ROUTER_V3_ADDRESS_5042 = ROUTER;
process.env.NEXT_PUBLIC_DUST_SWEEP_ROUTER_V3_ADDRESS_5042 = ROUTER;
process.env.DUST_SWEEP_FEE_BPS_5042 = "200";
process.env.DUST_SWEEP_MULTICALL_BATCHING = "false";
process.env.DUST_SWEEP_PREFLIGHT_TRANSFER_PROBE = "false";
process.env.DUST_SWEEP_ENABLE_KYBER_5042 = "true";
process.env.DUST_SWEEP_ENABLE_LIFI_5042 = "true";
process.env.DUST_SWEEP_ENABLE_OPENOCEAN_5042 = "true";
process.env.DUST_SWEEP_NATIVE_QUOTE_BUDGET_MS_5042 = "500";
process.env.DUST_SWEEP_AGG_MIN_INTERVAL_MS_KYBER = "0";
process.env.DUST_SWEEP_AGG_MIN_INTERVAL_MS_LIFI = "0";
process.env.DUST_SWEEP_AGG_MIN_INTERVAL_MS_OPENOCEAN = "0";
process.env.DUST_SWEEP_BLOCKSCOUT_BALANCE_MAX_RETRIES = "0";
process.env.DUST_SWEEP_BLOCKSCOUT_BALANCE_MAX_PAGES = "1";
process.env.DUST_SWEEP_BLOCKSCOUT_BALANCE_TIMEOUT_MS = "2000";

global.fetch = async (url, options) => {
  fetchCalls.push(String(url));
  if (fetchQuoteOverride) {
    const overridden = await fetchQuoteOverride(url, options);
    if (overridden !== undefined) return overridden;
  }
  const value = String(url);
  if (value.includes("api.dexscreener.com/tokens/v1/arc/")) {
    const requested = value.split("/arc/")[1].toLowerCase();
    const pairs = [];
    if (requested.includes(WETH.toLowerCase())) {
      pairs.push({
        chainId: "arc",
        dexId: "uniswap",
        baseToken: { address: WETH, symbol: "WETH", name: "Wrapped Ether" },
        priceUsd: "3000",
        liquidity: { usd: 500000 },
      });
    }
    if (requested.includes(CIRBTC.toLowerCase())) {
      pairs.push({
        chainId: "arc",
        dexId: "uniswap",
        baseToken: { address: CIRBTC, symbol: "cirBTC", name: "Circle Wrapped Bitcoin" },
        priceUsd: "70000",
        liquidity: { usd: 400000 },
      });
    }
    if (requested.includes(VIRTUAL.toLowerCase())) {
      pairs.push({
        chainId: "arc",
        dexId: "uniswap",
        baseToken: { address: VIRTUAL, symbol: "VIRTUAL", name: "Virtual Protocol" },
        priceUsd: "1.5",
        liquidity: { usd: 250000 },
      });
    }
    return Response.json(pairs);
  }
  return new Response("{}", { status: 503 });
};

const backend = require("../src/config/sweepChains.ts");
const sources = require("../src/config/dustsweepV3Sources.ts");
const rpc = require("../src/utils/chainRpc.ts");
const frontend = require("../../web/src/config/sweepChainConfig.ts");
const { RpcDeterministicError } = require("../src/utils/baseRpc.ts");

const sweepAbi = parseAbi([
  "function sweep(uint8 mode, (address tokenIn, uint256 amountIn, address target, address spender, uint256 value, bytes data)[] routes, (address outputToken, address recipient, uint256 minAmountOut, uint256 deadline, uint16 feeBpsOverride) params, ((address token, uint256 amount)[] permitted, uint256 nonce, uint256 deadline) permit, bytes signature)",
]);
const v3Abi = parseAbi([
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) returns (uint256)",
  "function exactInput((bytes path,address recipient,uint256 amountIn,uint256 amountOutMinimum) params) returns (uint256)",
]);
const v2Abi = parseAbi([
  "function swapExactTokensForTokens(uint256 amountIn,uint256 amountOutMin,address[] path,address to,uint256 deadline) returns (uint256[])",
]);
const quoterV3Abi = parseAbi([
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256,uint160,uint32,uint256)",
  "function quoteExactInput(bytes path,uint256 amountIn) returns (uint256,uint160[],uint32[],uint256)",
]);
const quoterV4Abi = parseAbi([
  "function quoteExactInputSingle(((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData) params) returns (uint256 amountOut,uint256 gasEstimate)",
]);
const universalRouterAbi = parseAbi([
  "function execute(bytes commands,bytes[] inputs,uint256 deadline)",
]);

function encodedV3Quote(call, amountOut) {
  const { functionName } = decodeFunctionData({ abi: quoterV3Abi, data: call.data });
  return encodeFunctionResult({
    abi: quoterV3Abi,
    functionName,
    result: functionName === "quoteExactInputSingle"
      ? [amountOut, 1n, 0, 100000n]
      : [amountOut, [1n], [0], 100000n],
  });
}

function encodedV4Quote(amountOut) {
  return encodeFunctionResult({
    abi: quoterV4Abi,
    functionName: "quoteExactInputSingle",
    result: [amountOut, 120000n],
  });
}

async function fixtureRpc(chainId, method, params) {
  rpcCalls.push({ chainId, method, params });
  assert.equal(chainId, 5042, "an Arc request must never read a different chain");
  // ~25 gwei (25_000_000_000 wei = 0x5d21dba00) -> 200k gas * 25 gwei = 0.005 USDC ($0.005)
  if (method === "eth_gasPrice") return "0x5d21dba00";
  assert.equal(method, "eth_call");
  const call = params[0];
  const selector = call.data.slice(0, 10);
  const toLower = call.to.toLowerCase();
  if (selector === "0x70a08231") {
    const bal = balanceByToken.has(toLower) ? balanceByToken.get(toLower) : defaultBalance;
    return encodeAbiParameters([{ type: "uint256" }], [bal]);
  }
  if (selector === "0xdd62ed3e") return encodeAbiParameters([{ type: "uint256" }], [0n]);
  if (selector === "0x313ce567") return encodeAbiParameters([{ type: "uint8" }], [tokenDecimals.get(toLower) ?? 18]);
  if (selector === "0x95d89b41") return encodeAbiParameters([{ type: "string" }], [tokenSymbols.get(toLower) ?? "TOK"]);
  if (selector === "0x06fdde03") return encodeAbiParameters([{ type: "string" }], [tokenSymbols.get(toLower) ?? "Token"]);
  if (toLower === ROUTER.toLowerCase()) {
    return encodeAbiParameters([{ type: "bool" }], [onchainAllowed]);
  }
  if (nativeQuoteOverride) {
    const overridden = await nativeQuoteOverride(call);
    if (overridden !== undefined) return overridden;
  }
  if (toLower === ARC_V3_QUOTER.toLowerCase()) {
    return encodedV3Quote(call, 30_000_000n); // 30 USDC
  }
  if (toLower === ARC_V4_QUOTER.toLowerCase()) {
    throw new RpcDeterministicError("execution reverted: missing v4 pool");
  }
  if (toLower === ARC_UNI_V2.toLowerCase()) {
    return encodeAbiParameters([{ type: "uint256[]" }], [[10n ** 18n, 29_000_000n]]);
  }
  throw new Error(`Unexpected offline Arc RPC fixture: ${call.to} ${selector}`);
}

const originalLoad = Module._load;
function emptyDbQuery(table, filters = {}) {
  return new Proxy({}, {
    get(_target, property) {
      if (property === "then") {
        return (resolve) => resolve({
          data: table === "dustsweep_routeability_cache"
            ? routeabilityRows.find(
                (row) => Object.entries(filters).every(([key, value]) => row[key] === value) && Date.parse(row.expires_at) > Date.now(),
              ) ?? null
            : table === "tokens"
              ? whitelistRows
              : null,
          error: null,
        });
      }
      if (property === "eq") return (key, value) => emptyDbQuery(table, { ...filters, [key]: value });
      if (property === "upsert") {
        return (row) => {
          if (table === "dustsweep_routeability_cache") {
            const prior = routeabilityRows.findIndex((candidate) =>
              ["chain_id", "token_in", "token_out", "amount_bucket"].every((key) => candidate[key] === row[key]),
            );
            if (prior >= 0) routeabilityRows[prior] = row;
            else routeabilityRows.push(row);
          }
          return emptyDbQuery(table, filters);
        };
      }
      return () => emptyDbQuery(table, filters);
    },
  });
}

Module._load = function (request, parent, ...rest) {
  if (parent?.filename.endsWith(`${path.sep}routes${path.sep}dustsweep.ts`)) {
    if (request === "../utils/chainRpc") {
      return {
        ...rpc,
        chainRpcRequest: fixtureRpc,
        chainAlchemyRpcRequest: async (chainId, method, params) => {
          assert.equal(chainId, 5042);
          assert.equal(method, "alchemy_getTokenBalances");
          discoveryAlchemyCalls += 1;
          const options = params[2];
          const start = Number(options.pageKey ?? 0);
          const end = start + options.maxCount;
          return {
            tokenBalances: discoveryBalances.slice(start, end),
            ...(end < discoveryBalances.length ? { pageKey: String(end) } : {}),
          };
        },
      };
    }
    if (request === "../utils/maintenance") return { isMaintenanceBlocking: async () => false };
    if (request === "../services/postgres") return { postgresDb: { from: emptyDbQuery } };
    if (request === "../services/pointsEngine") {
      return { pointsEngine: { recordSweep: async (...args) => { recordedPoints.push(args); return 25; } } };
    }
    if (request === "../services/questEngine") {
      return { questEngine: { syncRecordedSweepProgress: async () => ({ completedQuests: [] }) } };
    }
    if (request === "../services/sweepCampaign") {
      return { sweepCampaignService: { enqueueCandidate: async () => { campaignIntakes += 1; } } };
    }
  }
  return originalLoad.call(this, request, parent, ...rest);
};
const { dustsweepRoutes } = require("../src/routes/dustsweep.ts");
Module._load = originalLoad;

function v3Route(tokenIn = WETH, amountIn = AMOUNT_WETH) {
  return {
    tokenIn,
    amountIn,
    amountOutMin: MIN_OUT_USDC,
    estimatedOut: "30000000",
    dex: 0,
    dexName: "Uniswap V3",
    priceImpactBps: 0,
    dexData: encodeAbiParameters(
      [{ type: "tuple", components: [{ name: "fee", type: "uint24" }, { name: "isMultiHop", type: "bool" }, { name: "path", type: "bytes" }] }],
      [{ fee: 500, isMultiHop: false, path: "0x" }],
    ),
  };
}

async function quote(overrides = {}) {
  const response = await dustsweepRoutes.request("/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chainId: 5042,
      tokenIns: [WETH],
      amounts: [AMOUNT_WETH],
      tokenOut: USDC,
      userAddress: USER,
      slippageBps: 50,
      ...overrides,
    }),
  });
  return { status: response.status, body: await response.json() };
}

async function build(routes = [v3Route()], overrides = {}) {
  const response = await dustsweepRoutes.request("/build-tx", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chainId: 5042,
      routes: Array.isArray(routes) ? routes : [routes],
      tokenOut: USDC,
      receiver: USER,
      deadline: Math.floor(Date.now() / 1000) + 1800,
      userAddress: USER,
      ...overrides,
    }),
  });
  return { status: response.status, body: await response.json() };
}

const missAllNativePools = () => {
  throw new RpcDeterministicError("execution reverted: missing pool");
};

test.beforeEach(() => {
  rpcCalls.length = 0;
  fetchCalls.length = 0;
  onchainAllowed = true;
  defaultBalance = 10n ** 21n;
  balanceByToken.clear();
  nativeQuoteOverride = null;
  fetchQuoteOverride = null;
  discoveryBalances = [];
  discoveryAlchemyCalls = 0;
  routeabilityRows.length = 0;
  whitelistRows = [];
});

test("Arc stays disabled until both API and Web deployment flags include 5042", async () => {
  assert.deepEqual(backend.getEnabledSweepChainIds(), [8453]);
  assert.deepEqual(frontend.getEnabledSweepChainIds(), [8453]);
  const blocked = await quote();
  assert.equal(blocked.status, 400);
  process.env.DUST_SWEEP_ENABLED_CHAIN_IDS = "8453,1,56,4663,42161,10,5042";
  process.env.NEXT_PUBLIC_DUST_SWEEP_ENABLED_CHAINS = "8453,1,56,4663,42161,10,5042";
  assert.equal(backend.isSweepChainEnabled(5042), true);
  assert.equal(frontend.getEnabledSweepChains().some((chain) => chain.id === 5042), true);
});

test("API, Web, RPC and V3 allowlist agree on Arc assets, capabilities and verified contracts", () => {
  const api = backend.getSweepChainConfig(5042);
  const ui = frontend.getSweepChain(5042);
  assert.equal(api.slug, "arc");
  assert.equal(ui.chain.id, 5042);
  assert.equal(ui.chain.nativeCurrency.symbol, "USDC");
  assert.equal(ui.chain.nativeCurrency.decimals, 18);
  assert.equal(api.usdc.toLowerCase(), USDC.toLowerCase());
  assert.equal(ui.usdc.toLowerCase(), USDC.toLowerCase());
  assert.equal(api.weth.toLowerCase(), WETH.toLowerCase());
  assert.equal(ui.weth.toLowerCase(), WETH.toLowerCase());
  assert.equal(api.usdcDecimals, 6);
  assert.equal(api.hasWrappedNative, false);
  assert.equal(api.supportsWethPassthrough, false);
  assert.equal(api.supportsLegacyLanes, false);
  assert.equal(api.nativeGasAssetAddress.toLowerCase(), USDC.toLowerCase());
  assert.equal(api.nativeGasPriceUsd, 1);
  assert.equal(api.onchainProbeQuoteAsset, "usdc");
  assert.equal(api.blockscoutRequiresKey, true);
  assert.equal(api.routeMaxCap, frontend.getSweepSelectLimit(5042));
  assert.equal(api.routeMaxCap, 10);
  assert.equal(ui.explorerUrl, "https://explorer.arc.io");
  assert.equal(ui.paymasterEligible, false);
  assert.equal(backend.getChainRouterV3Address(api), frontend.getSweepRouterV3(5042));

  // Output list: USDC (default, 6 dec), WETH (18 dec), EURC (6 dec), cirBTC (8 dec) — NO 0xEeee... sentinel
  assert.deepEqual(
    ui.outputTokens.map((t) => [t.symbol, t.address.toLowerCase(), t.decimals]),
    [
      ["USDC", USDC.toLowerCase(), 6],
      ["WETH", WETH.toLowerCase(), 18],
      ["EURC", EURC.toLowerCase(), 6],
      ["cirBTC", CIRBTC.toLowerCase(), 8],
    ],
  );
  assert.equal(ui.outputTokens.some((t) => t.address.toLowerCase() === NATIVE.toLowerCase()), false);

  // RPC + allowlist sanity (no foreign/decoy contracts)
  assert.equal(rpc.getChainRpcSettings(5042).chain.id, 5042);
  assert.equal(rpc.getChainRpcSettings(5042).alchemyHost, "arc-mainnet.g.alchemy.com");
  const allowlist = sources.getDustSweepV3AllowlistForChain(5042);
  const targetsLower = allowlist.targets.map((a) => a.toLowerCase());
  const spendersLower = allowlist.spenders.map((a) => a.toLowerCase());
  assert.ok(targetsLower.includes(ARC_UNI_V3.toLowerCase()));
  assert.ok(targetsLower.includes(ARC_UNI_V4_UR.toLowerCase()));
  assert.ok(spendersLower.includes(PERMIT2.toLowerCase()));
  assert.ok(targetsLower.includes(ARC_UNI_V2.toLowerCase()));
  assert.ok(targetsLower.includes(ARC_KYBER.toLowerCase()));
  assert.ok(targetsLower.includes(ARC_LIFI.toLowerCase()));
  assert.ok(targetsLower.includes(ARC_OPENOCEAN.toLowerCase()));
  assert.ok(targetsLower.includes(ARC_ZEROX.toLowerCase()));
  assert.equal(targetsLower.includes(BASE_UNI_V3.toLowerCase()), false);
  assert.equal(targetsLower.includes(CANONICAL_DECOY_UNI_V3.toLowerCase()), false);
  assert.equal(targetsLower.includes(CANONICAL_DECOY_LIFI.toLowerCase()), false);
});

test("discovery skips keyless Blockscout, excludes native gas USDC, prices bridged WETH at ETH, and probes unpriced tokens against 6-dec USDC", async () => {
  discoveryBalances = [
    { contractAddress: USDC, tokenBalance: "50000000" }, // 50 USDC (native gas predeploy -> excluded)
    { contractAddress: WETH, tokenBalance: "10000000000000000" }, // 0.01 WETH -> $30 via DexScreener (NOT $0.01!)
    { contractAddress: UNPRICED, tokenBalance: "10000000000000000000" }, // 10 ARGUS -> unpriced off-chain -> on-chain V3 probe returns 30_000_000 (30 USDC = $30 -> $3/token)
  ];
  const response = await dustsweepRoutes.request(`/tokens?address=${USER}&chainId=5042&refresh=true`);
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.chainId, 5042);
  assert.equal(discoveryAlchemyCalls, 1);
  assert.equal(fetchCalls.some((url) => url.includes("blockscout")), false, "keyless Arc discovery must skip Blockscout");

  // Native gas USDC must be parked in excludedOutputAssets with NATIVE_GAS_INPUT_UNSUPPORTED, never swappable
  const excludedUsdc = body.excludedOutputAssets.find((t) => t.address.toLowerCase() === USDC.toLowerCase());
  assert.ok(excludedUsdc, "native gas USDC must appear in excludedOutputAssets");
  assert.equal(excludedUsdc.reason, "NATIVE_GAS_INPUT_UNSUPPORTED");
  assert.equal(body.swappable.some((t) => t.address.toLowerCase() === USDC.toLowerCase()), false);

  // Bridged WETH must be swappable and valued at real ETH price ($30 for 0.01 WETH), NOT native gas $1
  const wethToken = body.swappable.find((t) => t.address.toLowerCase() === WETH.toLowerCase());
  assert.ok(wethToken, "bridged WETH on Arc must remain swappable");
  assert.equal(wethToken.priceUSD, 3000);
  assert.equal(wethToken.valueUSD, 30);

  // Unpriced ARGUS must be rescued by on-chain 6-decimal USDC probe ($30 total => $3/token)
  const probedToken = body.swappable.find((t) => t.address.toLowerCase() === UNPRICED.toLowerCase());
  assert.ok(probedToken, "unpriced Arc token with V3 USDC pool must be priced via 6-dec USDC probe");
  assert.equal(probedToken.priceSource, "onchain");
  assert.equal(probedToken.valueUSD, 30);
  assert.equal(probedToken.priceUSD, 3);
});

test("Blockscout Arc discovery rotates past 401 unauthorized keys to the next healthy key in BLOCKSCOUT_API_KEYS", async () => {
  const prevKeys = process.env.BLOCKSCOUT_API_KEYS;
  process.env.BLOCKSCOUT_API_KEYS = "expired-key-1,working-key-2";
  const seenKeys = [];
  fetchQuoteOverride = async (url) => {
    const s = String(url);
    if (!s.includes("api.blockscout.com/5042/api/v2")) return undefined;
    const key = new URL(s).searchParams.get("apikey");
    seenKeys.push(key);
    if (key === "expired-key-1") {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    }
    return Response.json({
      items: [
        {
          token: { address_hash: WETH, symbol: "WETH", name: "Wrapped Ether", decimals: "18", type: "ERC-20" },
          value: AMOUNT_WETH,
        },
      ],
      next_page_params: null,
    });
  };
  try {
    const response = await dustsweepRoutes.request(`/tokens?address=${USER}&chainId=5042&refresh=true`);
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(body.discovery.source, "blockscout");
    assert.deepEqual(seenKeys, ["expired-key-1", "working-key-2"]);
    assert.equal(body.swappable.some((t) => t.address.toLowerCase() === WETH.toLowerCase()), true);
  } finally {
    if (prevKeys === undefined) delete process.env.BLOCKSCOUT_API_KEYS;
    else process.env.BLOCKSCOUT_API_KEYS = prevKeys;
  }
});

test("Uniswap V3 build pins Arc SwapRouter02, exact approval, and sub-cent $1 USDC gas estimate", async () => {
  process.env.DUST_SWEEP_V2_AUTH_MODE = "allowance";
  const quoted = await quote({ tokenIns: [WETH], amounts: [AMOUNT_WETH], tokenOut: USDC });
  assert.equal(quoted.status, 200, JSON.stringify(quoted.body));
  assert.equal(quoted.body.routes.length, 1);
  assert.equal(quoted.body.routes[0].dex, 0);
  // 300k gas (120k base + 180k*1) * 25 gwei = 0.0075 USDC = $0.0075 (preserved sub-cent!)
  assert.equal(quoted.body.gasEstimateUSD, 0.0075);
  assert.ok(quoted.body.gasToBasketRatio > 0 && quoted.body.gasToBasketRatio < 0.001);

  const built = await build(quoted.body.routes, { deadline: quoted.body.deadline, permit2Nonce: quoted.body.permit2Nonce });
  assert.equal(built.status, 200, JSON.stringify(built.body));
  assert.equal(built.body.callMode, "sweepV3Allowance");
  assert.equal(built.body.routes[0].target.toLowerCase(), ARC_UNI_V3.toLowerCase());
  assert.equal(built.body.routes[0].spender.toLowerCase(), ARC_UNI_V3.toLowerCase());
  assert.equal(built.body.approvalRequirements[0].required, AMOUNT_WETH);
  const decoded = decodeFunctionData({ abi: sweepAbi, data: built.body.calldata });
  assert.equal(decoded.args[2].outputToken.toLowerCase(), USDC.toLowerCase());
  assert.equal(decoded.args[2].recipient, USER);
  assert.equal(decoded.args[2].feeBpsOverride, 200);
  const swap = decodeFunctionData({ abi: v3Abi, data: built.body.routes[0].data }).args[0];
  assert.equal(swap.recipient, ROUTER);
  assert.equal(swap.tokenOut.toLowerCase(), USDC.toLowerCase());
});

test("Uniswap V4 quotes Arc V4Quoter and builds with Arc UniversalRouter + Permit2 spender", async () => {
  nativeQuoteOverride = (call) => {
    const to = call.to.toLowerCase();
    if (to === ARC_V4_QUOTER.toLowerCase()) return encodedV4Quote(35_000_000n);
    throw new RpcDeterministicError("execution reverted: missing pool");
  };
  const quoted = await quote({ tokenIns: [CIRBTC], amounts: [AMOUNT_CIRBTC], tokenOut: USDC });
  assert.equal(quoted.status, 200, JSON.stringify(quoted.body));
  assert.equal(quoted.body.routes[0].dex, 1);
  assert.equal(quoted.body.routes[0].dexName, "Uniswap V4");
  assert.equal(quoted.body.routes[0].estimatedOut, "35000000");

  const built = await build(quoted.body.routes, { deadline: quoted.body.deadline });
  assert.equal(built.status, 200, JSON.stringify(built.body));
  assert.equal(built.body.routes[0].target.toLowerCase(), ARC_UNI_V4_UR.toLowerCase());
  assert.equal(built.body.routes[0].spender.toLowerCase(), PERMIT2.toLowerCase());
  const urCall = decodeFunctionData({ abi: universalRouterAbi, data: built.body.routes[0].data });
  assert.equal(urCall.functionName, "execute");
  assert.equal(urCall.args[0], "0x10");

  // Decode inner V4_SWAP actions & ExactInputSingleParams to pin Arc UniversalRouter v2.1.2's
  // 6-field struct (with uint256 minHopPriceX36 = 0 before hookData).
  const [actions, actionParams] = decodeAbiParameters(
    [{ type: "bytes" }, { type: "bytes[]" }],
    urCall.args[1][0],
  );
  assert.equal(actions, "0x060c0f");
  assert.equal(actionParams.length, 3);
  const [swapParams] = decodeAbiParameters(
    [
      {
        type: "tuple",
        components: [
          {
            name: "poolKey",
            type: "tuple",
            components: [
              { name: "currency0", type: "address" },
              { name: "currency1", type: "address" },
              { name: "fee", type: "uint24" },
              { name: "tickSpacing", type: "int24" },
              { name: "hooks", type: "address" },
            ],
          },
          { name: "zeroForOne", type: "bool" },
          { name: "amountIn", type: "uint128" },
          { name: "amountOutMinimum", type: "uint128" },
          { name: "minHopPriceX36", type: "uint256" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    actionParams[0],
  );
  assert.equal(swapParams.poolKey.currency0.toLowerCase(), CIRBTC.toLowerCase());
  assert.equal(swapParams.poolKey.currency1.toLowerCase(), USDC.toLowerCase());
  assert.equal(swapParams.zeroForOne, true);
  assert.equal(swapParams.amountIn, BigInt(AMOUNT_CIRBTC));
  assert.equal(swapParams.minHopPriceX36, 0n);
  assert.equal(swapParams.hookData, "0x");
  const [settleToken, settleAmt] = decodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }],
    actionParams[1],
  );
  assert.equal(settleToken.toLowerCase(), CIRBTC.toLowerCase());
  assert.equal(settleAmt, BigInt(AMOUNT_CIRBTC));
  const [takeToken] = decodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }],
    actionParams[2],
  );
  assert.equal(takeToken.toLowerCase(), USDC.toLowerCase());

  // Forged V4 fee/tickSpacing rejected on Arc
  const badV4 = {
    ...quoted.body.routes[0],
    dexData: encodeAbiParameters([{ type: "uint24" }, { type: "int24" }], [12345, 7]),
  };
  const rejected = await build([badV4]);
  assert.equal(rejected.status, 400);
  assert.match(rejected.body.error, /fee tier/i);
});

test("Uniswap V2 quotes Arc UniV2Router02 and rejects foreign/decoy V2 targets", async () => {
  nativeQuoteOverride = (call) => {
    if (call.to.toLowerCase() === ARC_UNI_V2.toLowerCase()) {
      return encodeAbiParameters([{ type: "uint256[]" }], [[BigInt(AMOUNT_VIRTUAL), 15_000_000n]]);
    }
    throw new RpcDeterministicError("execution reverted: missing pool");
  };
  const quoted = await quote({ tokenIns: [VIRTUAL], amounts: [AMOUNT_VIRTUAL], tokenOut: USDC });
  assert.equal(quoted.status, 200, JSON.stringify(quoted.body));
  assert.equal(quoted.body.routes[0].dex, 10);
  const built = await build(quoted.body.routes, { deadline: quoted.body.deadline });
  assert.equal(built.status, 200, JSON.stringify(built.body));
  assert.equal(built.body.routes[0].target.toLowerCase(), ARC_UNI_V2.toLowerCase());
  const decoded = decodeFunctionData({ abi: v2Abi, data: built.body.routes[0].data });
  assert.equal(decoded.args[3], ROUTER);

  // Foreign router rejected
  const badV2 = {
    ...quoted.body.routes[0],
    dexData: encodeAbiParameters([{ type: "address" }, { type: "address[]" }], [CANONICAL_DECOY_UNI_V3, [VIRTUAL, USDC]]),
  };
  const rejected = await build([badV2]);
  assert.equal(rejected.status, 400);
  assert.match(rejected.body.error, /allowlist/i);
});

test("KyberSwap, LI.FI (Arc Diamond) and OpenOcean rescue tokens on Arc; decoy LI.FI & parked 0x rejected", async () => {
  nativeQuoteOverride = missAllNativePools;
  fetchQuoteOverride = async (url, options) => {
    const s = String(url);
    if (s.includes("aggregator-api.kyberswap.com/arc/")) {
      if (s.endsWith("/route/build")) {
        const body = JSON.parse(options.body);
        assert.equal(body.sender, ROUTER);
        assert.equal(body.recipient, ROUTER);
        return Response.json({ code: 0, data: { routerAddress: ARC_KYBER, amountOut: "29000000", data: "0xdeadbeef", transactionValue: "0" } });
      }
      return Response.json({ code: 0, data: { routerAddress: ARC_KYBER, routeSummary: { amountOut: "29000000" } } });
    }
    if (s.includes("li.quest/v1/quote")) {
      const p = new URL(url).searchParams;
      assert.equal(p.get("fromChain"), "5042");
      assert.equal(p.get("toChain"), "5042");
      return Response.json({
        action: { fromChainId: 5042, toChainId: 5042 },
        estimate: { toAmount: "31000000", approvalAddress: ARC_LIFI },
        transactionRequest: { to: ARC_LIFI, data: "0x12345678", value: "0", chainId: 5042 },
      });
    }
    if (s.includes("open-api.openocean.finance/v4/arc/swap")) {
      return Response.json({
        code: 200,
        data: { to: ARC_OPENOCEAN, data: "0xabcdef01", value: "0", outAmount: "33000000", chainId: 5042 },
      });
    }
    return undefined;
  };

  // Best output among Kyber (29), LI.FI (31), OpenOcean (33) -> OpenOcean wins and builds
  const quoted = await quote({ tokenIns: [WETH], amounts: [AMOUNT_WETH], tokenOut: USDC });
  assert.equal(quoted.status, 200, JSON.stringify(quoted.body));
  assert.equal(quoted.body.routes[0].dexName, "OpenOcean Aggregator");
  const built = await build(quoted.body.routes, { deadline: quoted.body.deadline });
  assert.equal(built.status, 200, JSON.stringify(built.body));
  assert.equal(built.body.routes[0].target.toLowerCase(), ARC_OPENOCEAN.toLowerCase());

  // Decoy canonical LI.FI address (0x1231...) MUST fail build-tx
  const decoyGeneric = {
    ...quoted.body.routes[0],
    dexData: encodeAbiParameters(
      [{ type: "tuple", components: [{ name: "target", type: "address" }, { name: "spender", type: "address" }, { name: "data", type: "bytes" }] }],
      [{ target: CANONICAL_DECOY_LIFI, spender: CANONICAL_DECOY_LIFI, data: "0x12345678" }],
    ),
  };
  assert.equal((await build([decoyGeneric])).status, 400);

  // Parked 0x AllowanceHolder MUST fail build-tx while DUST_SWEEP_ENABLE_ZEROX_5042 is off
  const zeroxGeneric = {
    ...quoted.body.routes[0],
    dexData: encodeAbiParameters(
      [{ type: "tuple", components: [{ name: "target", type: "address" }, { name: "spender", type: "address" }, { name: "data", type: "bytes" }] }],
      [{ target: ARC_ZEROX, spender: ARC_ZEROX, data: "0x12345678" }],
    ),
  };
  const rejected0x = await build([zeroxGeneric]);
  assert.equal(rejected0x.status, 400);
  assert.match(rejected0x.body.error, /disabled or not configured/i);
});

test("Permit2 witness binds Arc chainId 5042, exact amount, recipient and fee", async () => {
  process.env.DUST_SWEEP_V2_AUTH_MODE = "permit2";
  try {
    const built = await build([v3Route()], { permit2Nonce: "99" });
    assert.equal(built.status, 200, JSON.stringify(built.body));
    assert.equal(built.body.requiresSignature, true);
    assert.equal(built.body.typedData.domain.chainId, 5042);
    assert.equal(built.body.typedData.domain.verifyingContract.toLowerCase(), PERMIT2.toLowerCase());
    assert.equal(built.body.typedData.message.spender, ROUTER);
    assert.equal(built.body.witness.recipient, USER);
    assert.equal(built.body.witness.feeBps, 200);
  } finally {
    process.env.DUST_SWEEP_V2_AUTH_MODE = "allowance";
  }
});

test("Arc fail-closed guards reject native sentinel output, gas USDC input, and WETH passthrough", async () => {
  // 1. NATIVE_TOKEN_SENTINEL output rejected on /quote and /build-tx
  const nativeQuote = await quote({ tokenOut: NATIVE });
  assert.equal(nativeQuote.status, 400);
  assert.equal(nativeQuote.body.code, "NATIVE_OUTPUT_UNSUPPORTED");

  const nativeBuild = await build([v3Route()], { tokenOut: NATIVE });
  assert.equal(nativeBuild.status, 400);
  assert.equal(nativeBuild.body.code, "NATIVE_OUTPUT_UNSUPPORTED");

  // 2. Native gas USDC (0x3600...0000) input skipped on /quote (other tokens still quote!)
  const mixedQuote = await quote({
    tokenIns: [USDC, WETH],
    amounts: ["10000000", AMOUNT_WETH],
    tokenOut: EURC,
  });
  assert.equal(mixedQuote.status, 200, JSON.stringify(mixedQuote.body));
  assert.equal(mixedQuote.body.routes.length, 1);
  assert.equal(mixedQuote.body.routes[0].tokenIn.toLowerCase(), WETH.toLowerCase());
  assert.equal(
    mixedQuote.body.skippedTokens.some(
      (s) => s.token.toLowerCase() === USDC.toLowerCase() && s.reason === "NATIVE_GAS_INPUT_UNSUPPORTED",
    ),
    true,
  );

  // 3. Direct /build-tx with gas USDC input rejected with 400 NATIVE_GAS_INPUT_UNSUPPORTED
  const gasUsdcBuild = await build([v3Route(USDC, "10000000")], { tokenOut: EURC });
  assert.equal(gasUsdcBuild.status, 400);
  assert.equal(gasUsdcBuild.body.code, "NATIVE_GAS_INPUT_UNSUPPORTED");

  // 4. DEX.PASSTHROUGH rejected on Arc (no IWETH9)
  const passthroughRoute = { ...v3Route(), dex: 11, amountOutMin: AMOUNT_WETH, estimatedOut: AMOUNT_WETH, dexData: "0x" };
  const passthroughBuild = await build([passthroughRoute], { tokenOut: WETH });
  assert.equal(passthroughBuild.status, 400);
  assert.equal(passthroughBuild.body.code, "INVALID_PASSTHROUGH");

  // 5. Missing on-chain allowlist and stale balance fail closed
  onchainAllowed = false;
  const unallowed = await build([v3Route()]);
  assert.equal(unallowed.status, 400);
  assert.match(unallowed.body.error, /not configured on-chain/i);
  onchainAllowed = true;

  balanceByToken.set(WETH.toLowerCase(), 0n);
  const stale = await build([v3Route()]);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, "STALE_TOKEN_BALANCE");
});

test("record-sweep persists Arc chainId 5042 and keeps Base-only campaign intake isolated", async () => {
  recordedPoints.length = 0;
  campaignIntakes = 0;
  const response = await dustsweepRoutes.request("/record-sweep", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chainId: 5042,
      txHash: `0x${"ab".repeat(32)}`,
      userAddress: USER,
      tokensSwapped: 3,
      valueUSD: 42.5,
    }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.chainId, 5042);
  assert.equal(body.rewardsEligible, true);
  assert.equal(recordedPoints.length, 1);
  assert.equal(recordedPoints[0][4], 5042);
  assert.equal(campaignIntakes, 0, "Base-only campaign verifier must never enqueue Arc sweeps");
});

test("multicallBatcher isolates circuit-breaker state per chain", async () => {
  const saved = process.env.DUST_SWEEP_MULTICALL_BATCHING;
  process.env.DUST_SWEEP_MULTICALL_BATCHING = "true";
  try {
    const batcherPath = require.resolve("../src/lib/multicallBatcher.ts");
    delete require.cache[batcherPath];
    const origLoad = Module._load;
    Module._load = function (request, parent, ...rest) {
      if (parent?.filename === batcherPath && request === "../utils/chainRpc") {
        return {
          ...rpc,
          chainRpcRequest: async (chainId) => {
            if (chainId === 10) throw new Error("Optimism Multicall3 transport outage");
            return "0x";
          },
        };
      }
      return origLoad.call(this, request, parent, ...rest);
    };
    const batcher = require("../src/lib/multicallBatcher.ts");
    Module._load = origLoad;

    assert.equal(batcher.isMulticallBatchingEnabled(10), true);
    assert.equal(batcher.isMulticallBatchingEnabled(5042), true);
    assert.equal(batcher.isMulticallBatchingEnabled(8453), true);

    // Trigger a 2-call Multicall3 aggregate3 batch failure on chain 10 -> opens breaker ONLY for chain 10
    const results = await Promise.allSettled([
      batcher.batchedEthCall(USDC, "0x18160ddd", 10),
      batcher.batchedEthCall(WETH, "0x18160ddd", 10),
    ]);
    assert.ok(results.every((r) => r.status === "rejected"));
    assert.equal(batcher.isMulticallBatchingEnabled(10), false);
    assert.equal(batcher.isMulticallBatchingEnabled(5042), true);
    assert.equal(batcher.isMulticallBatchingEnabled(8453), true);
  } finally {
    process.env.DUST_SWEEP_MULTICALL_BATCHING = saved;
  }
});
