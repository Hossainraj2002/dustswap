import { defineChain } from "viem";
import type { Chain } from "wagmi/chains";

/**
 * Arc Mainnet (chainId 5042 / 0x13b2) — wagmi/viem ship no definition for it yet, so it is
 * defined locally. Circle's EVM Layer-1 where native gas is USDC (18 decimals in EVM balance /
 * gas accounting; the 0x3600...0000 ERC-20 predeploy exposes the exact same balance at 6
 * decimals). Verified live: eth_chainId=0x13b2 on https://rpc.mainnet.arc.io.
 *
 * NEXT_PUBLIC bundle rule: this default RPC is the PUBLIC endpoint. Paid Alchemy keys stay
 * server-side (ALCHEMY_ARC_RPC_KEYS on Railway) — never NEXT_PUBLIC_*.
 *
 * Deployed DustSwapSweepRouterArc (verified on Arc Explorer, block 35989179):
 * 0x54c177426033d50686ba7d36b690d1a2d7e34625
 */
export const arc: Chain = defineChain({
  id: 5042,
  name: "Arc",
  nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.arc.io"] } },
  blockExplorers: {
    default: { name: "Arc Explorer", url: "https://explorer.arc.io" },
  },
  contracts: {
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
});
