import { Hono } from "hono";
import {
  encodeFunctionData,
  decodeFunctionResult,
  formatUnits,
  getAddress,
  isAddress,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import {
  BASE_CHAIN_ID,
  ARC_CHAIN_ID,
  OPTIMISM_CHAIN_ID,
  ARBITRUM_CHAIN_ID,
  BSC_CHAIN_ID,
  ETHEREUM_CHAIN_ID,
  ROBINHOOD_CHAIN_ID,
  getChainRouterV3Address,
  getSweepChainConfig,
} from "../config/sweepChains";
import { getDustSweepV3TargetsForChain, PERMIT2_ADDRESS } from "../config/dustsweepV3Sources";
import { chainRpcRequest } from "../utils/chainRpc";
import { postgresDb } from "../services/postgres";
import { runtimeCache } from "../utils/runtimeCache";

const REVOKE_SUPPORTED_CHAIN_IDS = [
  BASE_CHAIN_ID,
  ARC_CHAIN_ID,
  OPTIMISM_CHAIN_ID,
  ARBITRUM_CHAIN_ID,
  BSC_CHAIN_ID,
  ETHEREUM_CHAIN_ID,
  ROBINHOOD_CHAIN_ID,
] as const;

const revokeRoutes = new Hono();

const MULTICALL3_ADDRESS = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;
const APPROVAL_TOPIC0 =
  "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925" as Hex;
const PERMIT2_APPROVAL_TOPIC0 =
  "0xda9fa7c1b00402c17d0161b249b1ab8bbec047c5a52207b9c112deffd817036b" as Hex;
const PERMIT2_LOCKDOWN_TOPIC0 =
  "0x89b1add15eff56b3dfe299ad94e01f2b52fbcb80ae1a3baea6ae8c04cb2b98a4" as Hex;
const VALID_GRADES = new Set(["A+", "A", "B", "C", "D", "F"]);
const UNLIMITED_THRESHOLD = 2n ** 255n;
const MAX_UINT160_UNLIMITED = 2n ** 159n;

const ERC20_ABI = parseAbi([
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function decimals() view returns (uint8)",
]);

const PERMIT2_ABI = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
]);

const MULTICALL3_ABI = parseAbi([
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])",
]);

type SpenderInfo = {
  address: Address;
  label: string;
  protocol: string;
  trusted: boolean;
  category: "dex" | "aggregator" | "permit2" | "dustswap" | "bridge" | "unknown";
};

// Curated per-chain high-traffic routers & spenders so active approvals are ALWAYS detected
// even when public RPCs cap historical eth_getLogs windows.
const COMMON_GLOBAL_SPENDERS: Array<{ address: Address; label: string; protocol: string; category: SpenderInfo["category"] }> = [
  { address: PERMIT2_ADDRESS, label: "Uniswap Permit2", protocol: "Permit2", category: "permit2" },
  { address: "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5", label: "KyberSwap Router V2", protocol: "KyberSwap", category: "aggregator" },
  { address: "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", label: "LI.FI Diamond", protocol: "LI.FI", category: "bridge" },
  { address: "0x6352a56caadC4F1E25CD6c75970Fa768A3304e64", label: "OpenOcean Exchange", protocol: "OpenOcean", category: "aggregator" },
  { address: "0x0000000000001fF3684f28c67538d4D072C22734", label: "0x AllowanceHolder", protocol: "0x Protocol", category: "aggregator" },
  { address: "0x111111125421cA6dc452d289314280a0f8842A65", label: "1inch Aggregation Router v6", protocol: "1inch", category: "aggregator" },
  { address: "0x1111111254EEB25477B68fb85Ed929f73A960582", label: "1inch Aggregation Router v5", protocol: "1inch", category: "aggregator" },
  { address: "0xDef1C0ded9bec7F1a1670819833240f027b25EfF", label: "0x Exchange Proxy", protocol: "0x Protocol", category: "aggregator" },
  { address: "0xDEF171Fe48CF0115B1d80b88dc8eAB59176FEe57", label: "ParaSwap Augustus v5", protocol: "ParaSwap", category: "aggregator" },
];

const EXTRA_SPENDERS_BY_CHAIN: Record<number, Array<{ address: Address; label: string; protocol: string; category: SpenderInfo["category"] }>> = {
  8453: [
    { address: "0x06e6BAa61A5Da1E4469FCa5dEa3EB68324255E20", label: "DustSwap SweepRouter V3", protocol: "DustSwap", category: "dustswap" },
    { address: "0x6d3C31E4a2b8e1Fe9De0d260D142183E82cbE1E3", label: "DustSwap SweepRouter V2", protocol: "DustSwap", category: "dustswap" },
    { address: "0x359e05633a5aF619919f81E280135bD39011fBec", label: "DustSwap Swap Router", protocol: "DustSwap", category: "dustswap" },
    { address: "0x6fF5693b99212Da76ad316178A184AB56D299b43", label: "Uniswap Universal Router (V4)", protocol: "Uniswap", category: "dex" },
    { address: "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD", label: "Uniswap Universal Router", protocol: "Uniswap", category: "dex" },
    { address: "0x2626664c2603336E57B271c5C0b26F421741e481", label: "Uniswap V3 SwapRouter02", protocol: "Uniswap", category: "dex" },
    { address: "0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43", label: "Aerodrome Classic Router", protocol: "Aerodrome", category: "dex" },
    { address: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5", label: "Aerodrome Slipstream Router", protocol: "Aerodrome", category: "dex" },
    { address: "0x6Cb442acF35158D5eDa88fe602221b67B400Be3E", label: "Aerodrome Universal Router", protocol: "Aerodrome", category: "dex" },
    { address: "0x19cEeAd7105607Cd444F5ad10dd51356436095a1", label: "Odos Router V2", protocol: "Odos", category: "aggregator" },
    { address: "0x678Aa4bF4E210cf2166753e054d5b7c31cc7fa86", label: "PancakeSwap SmartRouter", protocol: "PancakeSwap", category: "dex" },
    { address: "0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24", label: "Uniswap V2 Router02", protocol: "Uniswap", category: "dex" },
  ],
  5042: [
    { address: "0x54c177426033d50686ba7d36b690d1a2d7e34625", label: "DustSwap SweepRouter Arc", protocol: "DustSwap", category: "dustswap" },
    { address: "0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77", label: "Arc Uniswap V3 Router", protocol: "Uniswap", category: "dex" },
    { address: "0x8702463e73f74d0b6765aBceb314Ef07aCb92650", label: "Arc Uniswap V4 Universal Router", protocol: "Uniswap", category: "dex" },
    { address: "0x1f7d7550B1b028f7571E69A784071F0205FD2EfA", label: "Arc Uniswap V2 Router", protocol: "Uniswap", category: "dex" },
    { address: "0xA4072583658Fae592A3506A42431cb6316a8d40b", label: "LI.FI Arc Diamond", protocol: "LI.FI", category: "bridge" },
  ],
  10: [
    { address: "0x54c177426033d50686ba7d36b690d1a2d7e34625", label: "DustSwap SweepRouter OP", protocol: "DustSwap", category: "dustswap" },
    { address: "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45", label: "Uniswap V3 SwapRouter02", protocol: "Uniswap", category: "dex" },
    { address: "0xa062aE8A9c5e11aaA026fc2670B0D65cCc8B2858", label: "Velodrome V2 Router", protocol: "Velodrome", category: "dex" },
    { address: "0x4A7b5Da61326A6379179b40d00F57E5bbDC962c2", label: "Uniswap V2 Router", protocol: "Uniswap", category: "dex" },
  ],
  42161: [
    { address: "0xE666b4B2480d17d393F523e749Fd9Ea3854DE49e", label: "DustSwap SweepRouter Arb", protocol: "DustSwap", category: "dustswap" },
    { address: "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45", label: "Uniswap V3 SwapRouter02", protocol: "Uniswap", category: "dex" },
    { address: "0xc873fEcbd354f5A56E00E710B90EF4201db2448d", label: "Camelot V2 Router", protocol: "Camelot", category: "dex" },
  ],
  56: [
    { address: "0xE666b4B2480d17d393F523e749Fd9Ea3854DE49e", label: "DustSwap SweepRouter BSC", protocol: "DustSwap", category: "dustswap" },
    { address: "0x13f4EA83D0bd40E75C8222255bc855a974568Dd4", label: "PancakeSwap SmartRouter", protocol: "PancakeSwap", category: "dex" },
    { address: "0x10ED43C718714eb63d5aA57B78B54704E256024E", label: "PancakeSwap V2 Router", protocol: "PancakeSwap", category: "dex" },
    { address: "0xB971eF87ede563556b2ED4b1C0b0019111Dd85d2", label: "Uniswap V3 SwapRouter02", protocol: "Uniswap", category: "dex" },
  ],
  1: [
    { address: "0xe666b4b2480d17d393f523e749fd9ea3854de49e", label: "DustSwap SweepRouter ETH", protocol: "DustSwap", category: "dustswap" },
    { address: "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45", label: "Uniswap V3 SwapRouter02", protocol: "Uniswap", category: "dex" },
    { address: "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD", label: "Uniswap Universal Router", protocol: "Uniswap", category: "dex" },
    { address: "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D", label: "Uniswap V2 Router02", protocol: "Uniswap", category: "dex" },
  ],
  4663: [
    { address: "0xCaf681a66D020601342297493863E78C959E5cb2", label: "Robinhood Uniswap V3 Router", protocol: "Uniswap", category: "dex" },
    { address: "0x8876789976dEcBfCbBbe364623C63652db8C0904", label: "Robinhood Universal Router", protocol: "Uniswap", category: "dex" },
  ],
};

function getKnownSpendersMap(chainId: number): Map<string, SpenderInfo> {
  const map = new Map<string, SpenderInfo>();
  for (const item of COMMON_GLOBAL_SPENDERS) {
    map.set(item.address.toLowerCase(), { ...item, trusted: true });
  }
  for (const target of getDustSweepV3TargetsForChain(chainId)) {
    map.set(target.spender.toLowerCase(), {
      address: target.spender,
      label: target.name,
      protocol: target.name.split(" ")[0] || "DEX",
      trusted: true,
      category: target.spenderModel === "permit2" ? "permit2" : "dex",
    });
    map.set(target.target.toLowerCase(), {
      address: target.target,
      label: target.name,
      protocol: target.name.split(" ")[0] || "DEX",
      trusted: true,
      category: "dex",
    });
  }
  for (const item of EXTRA_SPENDERS_BY_CHAIN[chainId] || []) {
    map.set(item.address.toLowerCase(), { ...item, trusted: true });
  }
  const chainCfg = getSweepChainConfig(chainId);
  if (chainCfg) {
    const configuredRouter = getChainRouterV3Address(chainCfg);
    if (configuredRouter && !map.has(configuredRouter.toLowerCase())) {
      map.set(configuredRouter.toLowerCase(), {
        address: getAddress(configuredRouter),
        label: `DustSwap SweepRouter (${chainCfg.name})`,
        protocol: "DustSwap",
        trusted: true,
        category: "dustswap",
      });
    }
  }
  return map;
}

type TokenMeta = {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  logoURI?: string;
  priceUsd?: number;
};

async function fetchCandidateTokens(owner: Address, chainId: number): Promise<TokenMeta[]> {
  const chain = getSweepChainConfig(chainId);
  if (!chain) return [];
  const byAddr = new Map<string, TokenMeta>();

  const addSeed = (
    address: Address | undefined,
    symbol: string,
    name: string,
    decimals: number,
    logoURI?: string,
  ) => {
    if (!address || address === "0x0000000000000000000000000000000000000000") return;
    if (chain.nativeGasAssetAddress && address.toLowerCase() === chain.nativeGasAssetAddress.toLowerCase()) {
      // Still scan approvals on Arc native USDC 0x3600... — users CAN approve USDC and revoke it!
    }
    const key = address.toLowerCase();
    if (!byAddr.has(key)) byAddr.set(key, { address: getAddress(address), symbol, name, decimals, logoURI });
  };

  const ICON_USDC = "https://basescan.org/token/images/centre-usdc_28.png";
  const ICON_ETH = "https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png";
  const ICON_BNB = "https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/smartchain/info/logo.png";
  const ICON_USDT = "https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xdAC17F958D2ee523a2206206994597C13D831ec7/logo.png";
  const ICON_DAI = "https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0x6B175474E89094C44Da98b954EedeAC495271d0F/logo.png";
  const ICON_WBTC = "https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599/logo.png";

  const ICON_USDG = "https://assets.coingecko.com/coins/images/51281/standard/GDN_USDG_Token_200x200.png";
  addSeed(
    chain.usdc,
    chainId === ROBINHOOD_CHAIN_ID ? "USDG" : "USDC",
    chainId === ROBINHOOD_CHAIN_ID ? "Global Dollar" : "USD Coin",
    chain.usdcDecimals,
    chainId === ROBINHOOD_CHAIN_ID ? ICON_USDG : ICON_USDC,
  );
  addSeed(chain.weth, chainId === 56 ? "WBNB" : "WETH", chainId === 56 ? "Wrapped BNB" : "Wrapped Ether", 18, chainId === 56 ? ICON_BNB : ICON_ETH);
  addSeed(chain.usdt, "USDT", "Tether USD", chainId === 56 ? 18 : 6, ICON_USDT);
  addSeed(chain.dai, "DAI", "Dai Stablecoin", 18, ICON_DAI);
  addSeed(
    chain.wbtc,
    chainId === 5042 ? "cirBTC" : chainId === 56 ? "BTCB" : "WBTC",
    chainId === 5042 ? "Circle Wrapped BTC" : chainId === 56 ? "Bitcoin BEP2" : "Wrapped BTC",
    chainId === 56 ? 18 : 8,
    ICON_WBTC,
  );
  for (const st of chain.extraStables || []) addSeed(st, "STABLE", "Stablecoin", 6);
  if (chainId === 5042) {
    addSeed("0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1", "EURC", "Euro Coin", 6);
    addSeed("0x8C4252c87081c88c6Ad57d6dD97E1cAFebF842B7", "VIRTUAL", "Virtual Protocol", 18);
  }
  if (chainId === 8453) {
    addSeed("0x940181a94A35A4569E4529A3CDfB74e38FD98631", "AERO", "Aerodrome", 18);
    addSeed("0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", "cbBTC", "Coinbase Wrapped BTC", 8);
    addSeed("0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed", "DEGEN", "Degen", 18);
    addSeed("0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b", "VIRTUAL", "Virtuals Protocol", 18);
  }

  // Pull user's live ERC-20 tokens from Postgres tokens table (top liquid) + Blockscout balances
  try {
    const { data } = await postgresDb
      .from("tokens")
      .select("address,symbol,name,decimals,logo_uri")
      .eq("chain_id", chainId)
      .eq("is_active", true)
      .limit(20);
    if (Array.isArray(data)) {
      for (const row of data) {
        if (row.address && isAddress(row.address)) {
          const key = row.address.toLowerCase();
          if (!byAddr.has(key)) {
            byAddr.set(key, {
              address: getAddress(row.address),
              symbol: String(row.symbol || "TOKEN"),
              name: String(row.name || row.symbol || "Token"),
              decimals: Number(row.decimals ?? 18),
              logoURI: row.logo_uri || undefined,
            });
          } else if (row.logo_uri && !byAddr.get(key)!.logoURI) {
            byAddr.get(key)!.logoURI = row.logo_uri;
          }
        }
      }
    }
  } catch {
    // Non-fatal: seed list still works without DB.
  }

  // Fetch wallet's actual held tokens from public Blockscout snapshot if available
  const bsBase =
    chainId === 8453
      ? "https://base.blockscout.com/api/v2"
      : chain.blockscoutRestBaseUrl && !chain.blockscoutRequiresKey
        ? chain.blockscoutRestBaseUrl
        : null;
  if (bsBase) {
    try {
      const resp = await fetch(`${bsBase.replace(/\/$/, "")}/addresses/${owner}/token-balances`, {
        headers: { Accept: "application/json", "User-Agent": "DustSwap/1.0" },
        signal: AbortSignal.timeout(4_500),
      });
      if (resp.ok) {
        const items = (await resp.json()) as Array<{
          token?: { address_hash?: string; address?: string; symbol?: string; name?: string; decimals?: string | number; icon_url?: string; type?: string; exchange_rate?: string };
        }>;
        if (Array.isArray(items)) {
          for (const item of items.slice(0, 45)) {
            const raw = item.token?.address_hash || item.token?.address;
            if (!raw || !isAddress(raw)) continue;
            if (item.token?.type && item.token.type.toUpperCase() !== "ERC-20") continue;
            const key = raw.toLowerCase();
            const rate = Number(item.token?.exchange_rate ?? 0);
            byAddr.set(key, {
              address: getAddress(raw),
              symbol: item.token?.symbol || byAddr.get(key)?.symbol || "TOKEN",
              name: item.token?.name || byAddr.get(key)?.name || "Token",
              decimals: Number(item.token?.decimals ?? byAddr.get(key)?.decimals ?? 18),
              logoURI: item.token?.icon_url || byAddr.get(key)?.logoURI,
              priceUsd: Number.isFinite(rate) && rate > 0 ? rate : byAddr.get(key)?.priceUsd,
            });
          }
        }
      }
    } catch {
      // Best-effort discovery.
    }
  }

  return Array.from(byAddr.values()).slice(0, 40);
}

async function discoverRecentApprovalLogs(
  owner: Address,
  chainId: number,
): Promise<Array<{ token: Address; spender: Address }>> {
  const found: Array<{ token: Address; spender: Address }> = [];
  const ownerTopic = `0x000000000000000000000000${owner.slice(2).toLowerCase()}` as Hex;
  try {
    const latestHex = await chainRpcRequest<string>(chainId, "eth_blockNumber", []);
    const latest = BigInt(latestHex);
    // Public RPCs typically cap eth_getLogs to <= 10,000 blocks; start safe and retry narrower if needed.
    const windows = chainId === 1 ? [5_000n, 1_500n] : [9_500n, 2_000n];
    let logs: Array<{ address?: string; topics?: string[] }> | null = null;
    for (const lookback of windows) {
      const fromBlock = latest > lookback ? latest - lookback : 0n;
      try {
        logs = await chainRpcRequest<Array<{ address?: string; topics?: string[] }>>(
          chainId,
          "eth_getLogs",
          [
            {
              fromBlock: `0x${fromBlock.toString(16)}`,
              toBlock: `0x${latest.toString(16)}`,
              topics: [APPROVAL_TOPIC0, ownerTopic],
            },
          ],
        );
        break;
      } catch {
        continue;
      }
    }
    if (Array.isArray(logs)) {
      const seen = new Set<string>();
      for (const log of logs.slice(-80)) {
        if (!log.address || !isAddress(log.address) || !log.topics || log.topics.length < 3) continue;
        const spenderHex = `0x${log.topics[2].slice(-40)}`;
        if (!isAddress(spenderHex)) continue;
        const token = getAddress(log.address);
        const spender = getAddress(spenderHex);
        const k = `${token.toLowerCase()}:${spender.toLowerCase()}`;
        if (!seen.has(k)) {
          seen.add(k);
          found.push({ token, spender });
        }
      }
    }
  } catch {
    // Public RPC log range caps are common — curated spender matrix still guarantees live results.
  }
  return found;
}

async function fetchDexScreenerPrices(chainId: number, tokenAddresses: Address[]): Promise<Record<string, number>> {
  const chain = getSweepChainConfig(chainId);
  if (!chain) return {};
  const prices: Record<string, number> = {
    [chain.usdc.toLowerCase()]: 1,
  };
  if (chain.usdt && chain.usdt !== "0x0000000000000000000000000000000000000000") {
    prices[chain.usdt.toLowerCase()] = 1;
  }
  if (chain.dai && chain.dai !== "0x0000000000000000000000000000000000000000") {
    prices[chain.dai.toLowerCase()] = 1;
  }
  for (const st of chain.extraStables || []) {
    if (st && st !== "0x0000000000000000000000000000000000000000") {
      prices[st.toLowerCase()] = 1;
    }
  }
  const missing = tokenAddresses.filter((a) => !prices[a.toLowerCase()]).slice(0, 30);
  if (missing.length === 0) return prices;

  try {
    const r = await fetch(
      `https://api.dexscreener.com/tokens/v1/${chain.dexscreenerSlug}/${missing.join(",")}`,
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(4_500) },
    );
    if (r.ok) {
      const data = (await r.json()) as Array<{
        baseToken?: { address?: string };
        priceUsd?: string;
        liquidity?: { usd?: number };
      }>;
      const best = new Map<string, { price: number; liq: number }>();
      for (const pair of Array.isArray(data) ? data : []) {
        const addr = pair.baseToken?.address?.toLowerCase();
        const price = Number(pair.priceUsd || 0);
        const liq = Number(pair.liquidity?.usd || 0);
        if (!addr || !Number.isFinite(price) || price <= 0) continue;
        const prev = best.get(addr);
        if (!prev || liq > prev.liq) best.set(addr, { price, liq });
      }
      for (const [addr, val] of best) prices[addr] = val.price;
    }
  } catch {
    // Non-fatal.
  }
  return prices;
}

export type ApprovalItem = {
  id: string;
  kind: "erc20" | "permit2";
  chainId: number;
  tokenAddress: Address;
  tokenSymbol: string;
  tokenName: string;
  tokenDecimals: number;
  tokenLogoURI?: string;
  spenderAddress: Address;
  spenderLabel: string;
  spenderProtocol: string;
  spenderTrusted: boolean;
  spenderCategory: SpenderInfo["category"];
  allowanceRaw: string;
  allowanceFormatted: string;
  isUnlimited: boolean;
  permit2Expiration?: number;
  walletBalanceRaw: string;
  walletBalanceFormatted: string;
  tokenPriceUsd: number;
  valueAtRiskUsd: number;
  riskLevel: "critical" | "high" | "medium" | "low";
  riskReason: string;
};

export function computeShieldScore(approvals: ApprovalItem[]): {
  score: number;
  grade: "A+" | "A" | "B" | "C" | "D" | "F";
  totalValueAtRiskUsd: number;
  unlimitedCount: number;
  criticalCount: number;
} {
  let score = 100;
  let totalValueAtRiskUsd = 0;
  let unlimitedCount = 0;
  let criticalCount = 0;

  for (const item of approvals) {
    totalValueAtRiskUsd += item.valueAtRiskUsd;
    if (item.isUnlimited) unlimitedCount += 1;
    if (item.riskLevel === "critical") {
      criticalCount += 1;
      score -= 18;
    } else if (item.riskLevel === "high") {
      score -= 11;
    } else if (item.riskLevel === "medium") {
      score -= 5;
    } else {
      score -= 2;
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade: "A+" | "A" | "B" | "C" | "D" | "F" =
    score >= 95 ? "A+" : score >= 85 ? "A" : score >= 72 ? "B" : score >= 55 ? "C" : score >= 35 ? "D" : "F";

  return {
    score,
    grade,
    totalValueAtRiskUsd: Math.round(totalValueAtRiskUsd * 100) / 100,
    unlimitedCount,
    criticalCount,
  };
}

async function multicallBatch(
  chainId: number,
  calls: Array<{ target: Address; callData: Hex }>,
): Promise<{
  results: Array<{ success: boolean; returnData: Hex }>;
  succeededChunks: number;
  totalChunks: number;
}> {
  if (calls.length === 0) {
    return { results: [], succeededChunks: 0, totalChunks: 0 };
  }
  const CHUNK = 120;
  const CONCURRENCY = 3;
  const chunks: Array<Array<{ target: Address; callData: Hex }>> = [];
  for (let i = 0; i < calls.length; i += CHUNK) {
    chunks.push(calls.slice(i, i + CHUNK));
  }

  const chunkOutputs: Array<Array<{ success: boolean; returnData: Hex }>> = new Array(chunks.length);
  let succeededChunks = 0;

  for (let start = 0; start < chunks.length; start += CONCURRENCY) {
    const wave = chunks.slice(start, start + CONCURRENCY);
    await Promise.all(
      wave.map(async (slice, offset) => {
        const idx = start + offset;
        const callData = encodeFunctionData({
          abi: MULTICALL3_ABI,
          functionName: "aggregate3",
          args: [slice.map((c) => ({ target: c.target, allowFailure: true, callData: c.callData }))],
        });
        try {
          const raw = await chainRpcRequest<Hex>(chainId, "eth_call", [
            { to: MULTICALL3_ADDRESS, data: callData },
            "latest",
          ]);
          const decoded = decodeFunctionResult({
            abi: MULTICALL3_ABI,
            functionName: "aggregate3",
            data: raw,
          }) as ReadonlyArray<{ success: boolean; returnData: Hex }>;
          chunkOutputs[idx] = decoded.map((row) => ({ success: row.success, returnData: row.returnData }));
          succeededChunks += 1;
        } catch {
          chunkOutputs[idx] = slice.map(() => ({ success: false, returnData: "0x" as Hex }));
        }
      }),
    );
  }

  return {
    results: chunkOutputs.flat(),
    succeededChunks,
    totalChunks: chunks.length,
  };
}

function decodeFirstUint256Word(returnData: Hex): bigint | null {
  if (!returnData || returnData.length < 66) return null;
  try {
    return BigInt(returnData.slice(0, 66));
  } catch {
    return null;
  }
}

function decodeSymbolFallback(returnData: Hex): string | null {
  try {
    const decoded = String(
      decodeFunctionResult({ abi: ERC20_ABI, functionName: "symbol", data: returnData }),
    ).trim();
    if (decoded) return decoded.slice(0, 24);
  } catch {
    // Some legacy tokens (e.g. MKR) return fixed bytes32 instead of dynamic string
    if (returnData.length === 66) {
      const hex = returnData.slice(2);
      const bytes: number[] = [];
      for (let i = 0; i < hex.length; i += 2) {
        const b = Number.parseInt(hex.slice(i, i + 2), 16);
        if (b === 0) break;
        if (b >= 32 && b <= 126) bytes.push(b);
      }
      if (bytes.length > 0) return String.fromCharCode(...bytes).trim().slice(0, 24);
    }
  }
  return null;
}

revokeRoutes.get("/chains", (c) => {
  const chains = REVOKE_SUPPORTED_CHAIN_IDS.map((id) => getSweepChainConfig(id))
    .filter((cfg): cfg is NonNullable<typeof cfg> => Boolean(cfg))
    .map((cfg) => ({
      chainId: cfg.chainId,
      slug: cfg.slug,
      name: cfg.name,
      explorerUrl: cfg.explorerUrl,
    }));
  return c.json({ success: true, chains });
});

revokeRoutes.get("/approvals", async (c) => {
  const rawAddress = c.req.query("address") || "";
  const chainId = Number(c.req.query("chainId") || "8453");
  const fresh = c.req.query("fresh") === "1";
  if (!isAddress(rawAddress)) {
    return c.json({ success: false, error: "Valid wallet address required" }, 400);
  }
  const owner = getAddress(rawAddress);
  const chain = getSweepChainConfig(chainId);
  if (!chain) {
    return c.json({ success: false, error: `Unsupported chainId ${chainId}` }, 400);
  }

  const cacheKey = `revoke:scan:${chainId}:${owner.toLowerCase()}`;
  if (!fresh) {
    const cached = runtimeCache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      return c.json(cached);
    }
  }

  const executeScan = async () => {
  const spendersMap = getKnownSpendersMap(chainId);
  const [candidateTokens, logPairs] = await Promise.all([
    fetchCandidateTokens(owner, chainId),
    discoverRecentApprovalLogs(owner, chainId),
  ]);

  const tokenByKey = new Map<string, TokenMeta>();
  for (const t of candidateTokens) tokenByKey.set(t.address.toLowerCase(), t);
  for (const p of logPairs) {
    const key = p.token.toLowerCase();
    if (!tokenByKey.has(key)) {
      tokenByKey.set(key, { address: p.token, symbol: "TOKEN", name: "ERC-20 Token", decimals: 18 });
    }
  }

  const tokens = Array.from(tokenByKey.values());
  const spenderList = Array.from(spendersMap.values());

  // Build unique (token, spender) ERC-20 allowance probe matrix + token balances/metadata + Permit2 allowances
  const pairSeen = new Set<string>();
  const erc20Pairs: Array<{ token: Address; spender: Address }> = [];
  const addPair = (token: Address, spender: Address) => {
    const k = `${token.toLowerCase()}:${spender.toLowerCase()}`;
    if (!pairSeen.has(k)) {
      pairSeen.add(k);
      erc20Pairs.push({ token, spender });
    }
  };
  for (const p of logPairs) addPair(p.token, p.spender);
  // Check top 24 tokens against curated chain spenders
  for (const t of tokens.slice(0, 24)) {
    for (const s of spenderList) addPair(t.address, s.address);
  }

  // Permit2 sub-allowances (for Universal Routers that pull through Permit2)
  const permit2Spenders = spenderList.filter(
    (s) => s.label.toLowerCase().includes("universal") || s.protocol === "Uniswap" || s.protocol === "Aerodrome",
  );
  const permit2Pairs: Array<{ token: Address; spender: Address }> = [];
  for (const t of tokens.slice(0, 14)) {
    for (const s of permit2Spenders.slice(0, 4)) {
      if (s.address.toLowerCase() === PERMIT2_ADDRESS.toLowerCase()) continue;
      permit2Pairs.push({ token: t.address, spender: s.address });
    }
  }

  // Assemble single batched multicall list: balances + ERC-20 allowances + Permit2 allowances + missing metadata
  const calls: Array<{ target: Address; callData: Hex }> = [];
  const balOffset = 0;
  for (const t of tokens) {
    calls.push({
      target: t.address,
      callData: encodeFunctionData({ abi: ERC20_ABI, functionName: "balanceOf", args: [owner] }),
    });
  }
  const allowOffset = calls.length;
  for (const p of erc20Pairs) {
    calls.push({
      target: p.token,
      callData: encodeFunctionData({ abi: ERC20_ABI, functionName: "allowance", args: [owner, p.spender] }),
    });
  }
  const p2Offset = calls.length;
  for (const p of permit2Pairs) {
    calls.push({
      target: PERMIT2_ADDRESS,
      callData: encodeFunctionData({ abi: PERMIT2_ABI, functionName: "allowance", args: [owner, p.token, p.spender] }),
    });
  }

  const [mcBatch, prices] = await Promise.all([
    multicallBatch(chainId, calls),
    fetchDexScreenerPrices(chainId, tokens.map((t) => t.address)),
  ]);

  // Never report a fake "A+ Clean Vault" when every RPC multicall chunk failed!
  if (mcBatch.totalChunks > 0 && mcBatch.succeededChunks === 0) {
    return { rpcUnavailable: true as const };
  }
  const mcResults = mcBatch.results;

  const balances = new Map<string, bigint>();
  for (let i = 0; i < tokens.length; i++) {
    const res = mcResults[balOffset + i];
    if (res?.success) {
      const val = decodeFirstUint256Word(res.returnData);
      if (val !== null) balances.set(tokens[i].address.toLowerCase(), val);
    }
  }

  const activeItems: ApprovalItem[] = [];
  const unknownMetaTokens = new Set<Address>();

  for (let i = 0; i < erc20Pairs.length; i++) {
    const res = mcResults[allowOffset + i];
    if (!res?.success) continue;
    const amount = decodeFirstUint256Word(res.returnData);
    if (amount === null || amount === 0n) continue;

    const pair = erc20Pairs[i];
    const meta = tokenByKey.get(pair.token.toLowerCase())!;
    if (meta.symbol === "TOKEN" || meta.symbol === "STABLE") unknownMetaTokens.add(pair.token);

    const spenderInfo: SpenderInfo = spendersMap.get(pair.spender.toLowerCase()) || {
      address: pair.spender,
      label: `Unverified Contract (${pair.spender.slice(0, 6)}...${pair.spender.slice(-4)})`,
      protocol: "Unknown",
      trusted: false,
      category: "unknown",
    };

    const bal = balances.get(pair.token.toLowerCase()) ?? 0n;
    const isUnlimited = amount >= UNLIMITED_THRESHOLD;
    const price = prices[pair.token.toLowerCase()] ?? meta.priceUsd ?? 0;
    const balFloat = Number(formatUnits(bal, meta.decimals));
    const allowFloat = isUnlimited ? Infinity : Number(formatUnits(amount, meta.decimals));
    const exposedUnits = isUnlimited ? balFloat : Math.min(balFloat, allowFloat);
    const valueAtRiskUsd = Number.isFinite(exposedUnits * price)
      ? Math.round(exposedUnits * price * 100) / 100
      : 0;

    let riskLevel: ApprovalItem["riskLevel"] = "low";
    let riskReason = "Capped approval on known protocol";
    if (!spenderInfo.trusted && (isUnlimited || bal > 0n)) {
      riskLevel = "critical";
      riskReason = isUnlimited
        ? "Unlimited approval granted to an unverified spender contract"
        : "Active approval on held balance to an unverified contract";
    } else if (isUnlimited && bal > 0n) {
      riskLevel = valueAtRiskUsd >= 50 ? "critical" : "high";
      riskReason = "Unlimited approval exposes your entire live token balance";
    } else if (isUnlimited) {
      riskLevel = "medium";
      riskReason = "Standing unlimited approval persists if you hold this token again";
    } else if (!spenderInfo.trusted) {
      riskLevel = "medium";
      riskReason = "Capped approval to an unverified contract";
    }

    activeItems.push({
      id: `erc20:${pair.token.toLowerCase()}:${pair.spender.toLowerCase()}`,
      kind: "erc20",
      chainId,
      tokenAddress: pair.token,
      tokenSymbol: meta.symbol,
      tokenName: meta.name,
      tokenDecimals: meta.decimals,
      tokenLogoURI: meta.logoURI,
      spenderAddress: pair.spender,
      spenderLabel: spenderInfo.label,
      spenderProtocol: spenderInfo.protocol,
      spenderTrusted: spenderInfo.trusted,
      spenderCategory: spenderInfo.category,
      allowanceRaw: amount.toString(),
      allowanceFormatted: isUnlimited
        ? "Unlimited"
        : Number(formatUnits(amount, meta.decimals)).toLocaleString("en-US", { maximumFractionDigits: 4 }),
      isUnlimited,
      walletBalanceRaw: bal.toString(),
      walletBalanceFormatted: balFloat.toLocaleString("en-US", { maximumFractionDigits: 4 }),
      tokenPriceUsd: price,
      valueAtRiskUsd,
      riskLevel,
      riskReason,
    });
  }

  // Decode Permit2 internal allowances
  const nowSec = Math.floor(Date.now() / 1000);
  for (let i = 0; i < permit2Pairs.length; i++) {
    const res = mcResults[p2Offset + i];
    if (!res?.success || res.returnData.length < 194) continue;
    try {
      const [amount, expiration] = decodeFunctionResult({
        abi: PERMIT2_ABI,
        functionName: "allowance",
        data: res.returnData,
      }) as readonly [bigint, number, number];
      if (amount === 0n || Number(expiration) <= nowSec) continue;

      const pair = permit2Pairs[i];
      const meta = tokenByKey.get(pair.token.toLowerCase())!;
      if (meta.symbol === "TOKEN" || meta.symbol === "STABLE") unknownMetaTokens.add(pair.token);
      const spenderInfo = spendersMap.get(pair.spender.toLowerCase())!;
      const bal = balances.get(pair.token.toLowerCase()) ?? 0n;
      const isUnlimited = amount >= MAX_UINT160_UNLIMITED;
      const price = prices[pair.token.toLowerCase()] ?? meta.priceUsd ?? 0;
      const balFloat = Number(formatUnits(bal, meta.decimals));
      const exposedUnits = isUnlimited ? balFloat : Math.min(balFloat, Number(formatUnits(amount, meta.decimals)));
      const valueAtRiskUsd = Math.round(exposedUnits * price * 100) / 100;

      activeItems.push({
        id: `permit2:${pair.token.toLowerCase()}:${pair.spender.toLowerCase()}`,
        kind: "permit2",
        chainId,
        tokenAddress: pair.token,
        tokenSymbol: meta.symbol,
        tokenName: meta.name,
        tokenDecimals: meta.decimals,
        tokenLogoURI: meta.logoURI,
        spenderAddress: pair.spender,
        spenderLabel: `${spenderInfo.label} (via Permit2)`,
        spenderProtocol: spenderInfo.protocol,
        spenderTrusted: spenderInfo.trusted,
        spenderCategory: "permit2",
        allowanceRaw: amount.toString(),
        allowanceFormatted: isUnlimited
          ? "Unlimited (Permit2)"
          : Number(formatUnits(amount, meta.decimals)).toLocaleString("en-US", { maximumFractionDigits: 4 }),
        isUnlimited,
        permit2Expiration: Number(expiration),
        walletBalanceRaw: bal.toString(),
        walletBalanceFormatted: balFloat.toLocaleString("en-US", { maximumFractionDigits: 4 }),
        tokenPriceUsd: price,
        valueAtRiskUsd,
        riskLevel: isUnlimited && bal > 0n ? "high" : "medium",
        riskReason: "Active Permit2 sub-allowance until expiration",
      });
    } catch {
      // Skip non-standard Permit2 replies.
    }
  }

  // Resolve on-chain symbol/decimals for any log-discovered or generic-stable tokens missing metadata
  if (unknownMetaTokens.size > 0) {
    const unkList = Array.from(unknownMetaTokens).slice(0, 12);
    const metaCalls: Array<{ target: Address; callData: Hex }> = [];
    for (const addr of unkList) {
      metaCalls.push({ target: addr, callData: encodeFunctionData({ abi: ERC20_ABI, functionName: "symbol" }) });
      metaCalls.push({ target: addr, callData: encodeFunctionData({ abi: ERC20_ABI, functionName: "decimals" }) });
    }
    const metaRes = (await multicallBatch(chainId, metaCalls)).results;
    for (let i = 0; i < unkList.length; i++) {
      const addrKey = unkList[i].toLowerCase();
      const prevMeta = tokenByKey.get(addrKey);
      let sym = prevMeta?.symbol || "TOKEN";
      let dec = prevMeta?.decimals ?? 18;
      if (metaRes[i * 2]?.success) {
        const parsedSym = decodeSymbolFallback(metaRes[i * 2].returnData);
        if (parsedSym) sym = parsedSym;
      }
      try {
        if (metaRes[i * 2 + 1]?.success) {
          const parsedDec = Number(
            decodeFunctionResult({ abi: ERC20_ABI, functionName: "decimals", data: metaRes[i * 2 + 1].returnData }),
          );
          if (Number.isInteger(parsedDec) && parsedDec >= 0 && parsedDec <= 36) dec = parsedDec;
        }
      } catch {}
      for (const item of activeItems) {
        if (item.tokenAddress.toLowerCase() === addrKey) {
          item.tokenSymbol = sym;
          item.tokenName = sym;
          item.tokenDecimals = dec;
          const rawBal = BigInt(item.walletBalanceRaw || "0");
          const rawAllow = BigInt(item.allowanceRaw || "0");
          const balFloat = Number(formatUnits(rawBal, dec));
          const allowFloat = item.isUnlimited ? Infinity : Number(formatUnits(rawAllow, dec));
          item.walletBalanceFormatted = balFloat.toLocaleString("en-US", { maximumFractionDigits: 4 });
          if (!item.isUnlimited) {
            item.allowanceFormatted = Number(formatUnits(rawAllow, dec)).toLocaleString("en-US", {
              maximumFractionDigits: 4,
            });
          }
          const exposedUnits = item.isUnlimited ? balFloat : Math.min(balFloat, allowFloat);
          item.valueAtRiskUsd = Number.isFinite(exposedUnits * item.tokenPriceUsd)
            ? Math.round(exposedUnits * item.tokenPriceUsd * 100) / 100
            : 0;
          if (item.kind === "erc20" && item.spenderTrusted && item.isUnlimited && rawBal > 0n) {
            item.riskLevel = item.valueAtRiskUsd >= 50 ? "critical" : "high";
          }
        }
      }
    }
  }

  // Sort highest risk & highest USD exposure first
  const riskOrder = { critical: 0, high: 1, medium: 2, low: 3 };
  activeItems.sort((a, b) => {
    const rd = riskOrder[a.riskLevel] - riskOrder[b.riskLevel];
    if (rd !== 0) return rd;
    return b.valueAtRiskUsd - a.valueAtRiskUsd;
  });

  const summary = computeShieldScore(activeItems);

  const payload = {
    success: true,
    chainId,
    chainName: chain.name,
    address: owner,
    scannedTokens: tokens.length,
    scannedPairs: erc20Pairs.length + permit2Pairs.length,
    summary,
    approvals: activeItems,
    checkedAt: new Date().toISOString(),
  };

  runtimeCache.set(cacheKey, payload, 15_000);
  return { rpcUnavailable: false as const, payload };
  };

  const scanOutcome = fresh
    ? await executeScan()
    : await runtimeCache.singleFlight(cacheKey, executeScan);

  if (scanOutcome.rpcUnavailable) {
    return c.json(
      {
        success: false,
        error: `Unable to reach ${chain.name} RPC right now. Please retry in a moment.`,
      },
      503,
    );
  }
  return c.json(scanOutcome.payload);
});

async function countVerifiedRevokesInReceipt(
  chainId: number,
  txHash: string,
  userAddress: Address,
): Promise<{ verified: boolean; revokedLogs: number }> {
  const ownerTopic = `0x000000000000000000000000${userAddress.slice(2).toLowerCase()}`;
  const userLower = userAddress.toLowerCase();

  let receipt: {
    status?: string;
    from?: string;
    logs?: Array<{ address?: string; topics?: string[]; data?: string }>;
  } | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    receipt = await chainRpcRequest<{
      status?: string;
      from?: string;
      logs?: Array<{ address?: string; topics?: string[]; data?: string }>;
    } | null>(chainId, "eth_getTransactionReceipt", [txHash]).catch(() => null);
    if (receipt) break;
    if (attempt < 2) await new Promise((r) => setTimeout(r, 700));
  }

  if (receipt?.status !== "0x1") {
    return { verified: false, revokedLogs: 0 };
  }

  let zeroApprovalCount = 0;
  for (const log of Array.isArray(receipt.logs) ? receipt.logs : []) {
    const topics = Array.isArray(log.topics) ? log.topics : [];
    const topic0 = topics[0]?.toLowerCase();
    const topic1 = topics[1]?.toLowerCase();
    if (!topic0 || topic1 !== ownerTopic) continue;

    if (topic0 === APPROVAL_TOPIC0) {
      const val = decodeFirstUint256Word((log.data || "0x") as Hex);
      if (val === 0n) zeroApprovalCount += 1;
    } else if (topic0 === PERMIT2_APPROVAL_TOPIC0) {
      const amount = decodeFirstUint256Word((log.data || "0x") as Hex);
      if (amount === 0n) zeroApprovalCount += 1;
    } else if (topic0 === PERMIT2_LOCKDOWN_TOPIC0) {
      zeroApprovalCount += 1;
    }
  }

  if (zeroApprovalCount > 0) {
    return { verified: true, revokedLogs: zeroApprovalCount };
  }

  // Fallback for rare non-standard ERC-20s that don't emit Approval on approve(spender, 0):
  // verify tx sender matches userAddress AND calldata invokes approve(address,0) or Permit2.approve(...,0,0).
  if (receipt.from?.toLowerCase() === userLower) {
    const tx = await chainRpcRequest<{ input?: string } | null>(
      chainId,
      "eth_getTransactionByHash",
      [txHash],
    ).catch(() => null);
    const input = (tx?.input || "").toLowerCase();
    if (input.startsWith("0x095ea7b3") || input.startsWith("0x87517c45") || input.startsWith("0xcc53287f")) {
      return { verified: true, revokedLogs: 1 };
    }
  }

  return { verified: false, revokedLogs: 0 };
}

revokeRoutes.post("/record", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    chainId?: number;
    userAddress?: string;
    txHash?: string;
    txHashes?: string[];
    revokedCount?: number;
    protectedUsd?: number;
    gradeBefore?: string;
    gradeAfter?: string;
    scoreAfter?: number;
    revokedSpenders?: string[];
  };

  if (!body.userAddress || !isAddress(body.userAddress)) {
    return c.json({ success: false, error: "Invalid userAddress" }, 400);
  }
  if (!body.txHash || !/^0x[a-fA-F0-9]{64}$/.test(body.txHash)) {
    return c.json({ success: false, error: "Invalid txHash" }, 400);
  }
  const chainId = Number(body.chainId || 8453);
  if (!getSweepChainConfig(chainId)) {
    return c.json({ success: false, error: `Unsupported chainId ${chainId}` }, 400);
  }
  const userAddress = getAddress(body.userAddress);

  // Deduplicate hashes (primary + optional sequential batch hashes, capped at 10)
  const rawHashes = [
    body.txHash,
    ...(Array.isArray(body.txHashes) ? body.txHashes : []),
  ].filter((h): h is string => typeof h === "string" && /^0x[a-fA-F0-9]{64}$/.test(h));
  const uniqueHashes = Array.from(new Set(rawHashes.map((h) => h.toLowerCase()))).slice(0, 10);

  let verifiedRevokesTotal = 0;
  let primaryVerified = false;
  try {
    const checks = await Promise.all(
      uniqueHashes.map((h) => countVerifiedRevokesInReceipt(chainId, h, userAddress)),
    );
    primaryVerified = checks[0]?.verified === true;
    for (const check of checks) {
      if (check.verified) verifiedRevokesTotal += check.revokedLogs;
    }
  } catch {
    primaryVerified = false;
  }

  if (!primaryVerified || verifiedRevokesTotal === 0) {
    return c.json({ success: false, error: "Revocation transaction not verified for this wallet" }, 400);
  }

  // Bust cached scan so immediate re-reads reflect updated allowances
  runtimeCache.invalidate(`revoke:scan:${chainId}:${userAddress.toLowerCase()}`);

  const requestedCount = Math.max(1, Math.min(10, Math.floor(Number(body.revokedCount || 1)) || 1));
  const revokedCount = Math.max(1, Math.min(10, Math.min(requestedCount, verifiedRevokesTotal)));
  const rawUsd = Number(body.protectedUsd || 0);
  const protectedUsd = Number.isFinite(rawUsd) && rawUsd > 0 ? Math.min(100_000_000, Math.round(rawUsd * 100) / 100) : 0;
  const gradeBefore = VALID_GRADES.has(String(body.gradeBefore || "")) ? String(body.gradeBefore) : "C";
  const gradeAfter = VALID_GRADES.has(String(body.gradeAfter || "")) ? String(body.gradeAfter) : "A+";
  const scoreAfter = Number.isFinite(Number(body.scoreAfter))
    ? Math.max(0, Math.min(100, Math.round(Number(body.scoreAfter))))
    : 100;
  const cleanSpenders = Array.isArray(body.revokedSpenders)
    ? body.revokedSpenders.filter((s): s is string => typeof s === "string" && isAddress(s)).slice(0, 10)
    : [];

  try {
    const txLower = body.txHash.toLowerCase();
    const existing = await postgresDb
      .from("revoke_events")
      .select("id")
      .eq("chain_id", chainId)
      .ilike("tx_hash", txLower)
      .maybeSingle();
    if (!existing.data) {
      await postgresDb.from("revoke_events").insert({
        chain_id: chainId,
        user_address: userAddress,
        tx_hash: txLower,
        revoked_count: revokedCount,
        protected_usd: protectedUsd,
        grade_before: gradeBefore,
        grade_after: gradeAfter,
        score_after: scoreAfter,
        revoked_spenders: cleanSpenders,
      });
    }
  } catch (err) {
    console.warn("[revoke/record] DB insert skipped:", err instanceof Error ? err.message : err);
  }

  return c.json({ success: true, verified: true, revokedCount, protectedUsd });
});

revokeRoutes.get("/history", async (c) => {
  const rawAddress = c.req.query("address") || "";
  if (!isAddress(rawAddress)) {
    return c.json({ success: false, error: "Valid address required" }, 400);
  }
  const addr = rawAddress.toLowerCase();
  try {
    const { data } = await postgresDb
      .from("revoke_events")
      .select("*")
      .ilike("user_address", addr)
      .order("created_at", { ascending: false })
      .limit(200);
    const rows = Array.isArray(data) ? data : [];
    const totalRevoked = rows.reduce((acc, r) => acc + Number(r.revoked_count || 0), 0);
    const totalProtectedUsd = rows.reduce((acc, r) => acc + Number(r.protected_usd || 0), 0);
    return c.json({
      success: true,
      totalRevoked,
      totalProtectedUsd: Math.round(totalProtectedUsd * 100) / 100,
      events: rows.slice(0, 20),
    });
  } catch {
    return c.json({ success: true, totalRevoked: 0, totalProtectedUsd: 0, events: [] });
  }
});

export { revokeRoutes };
