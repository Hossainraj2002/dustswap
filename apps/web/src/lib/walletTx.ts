import {
  createPublicClient,
  getAddress,
  type Address,
  type Hex,
  type WalletClient,
} from "viem";
import { getSweepChain } from "@/config/sweepChainConfig";
import { getWagmiTransports } from "@/config/web3";
import { appendBuilderCodeToData, type BuilderCodeMode } from "@/lib/builderCode";
import { type WalletRpcRequest } from "@/lib/dustsweep-wallet-rpc";

export type PublicClientLike = {
  chain?: { id?: number };
  getBytecode: (args: { address: Address }) => Promise<Hex | undefined>;
  waitForTransactionReceipt: (args: {
    hash: Hex;
    timeout?: number;
  }) => Promise<{ status: string; contractAddress?: Address | null }>;
};

export function getReliablePublicClient(
  chainId: number,
  wagmiPublicClient?: PublicClientLike,
): PublicClientLike {
  if (wagmiPublicClient && wagmiPublicClient.chain?.id === chainId) {
    return wagmiPublicClient;
  }
  const sweepChain = getSweepChain(chainId);
  const transports = getWagmiTransports([sweepChain.chain]);
  return createPublicClient({
    chain: sweepChain.chain,
    transport: transports[sweepChain.chain.id],
  }) as unknown as PublicClientLike;
}

export function detectWalletTraits(connector?: { id?: string; name?: string } | null) {
  const raw = `${connector?.id || ""} ${connector?.name || ""}`.toLowerCase();
  const isOkx = raw.includes("okx");
  const isCoinbaseSmartWallet =
    raw.includes("coinbasewalletsdk") ||
    raw.includes("coinbase_smart_wallet") ||
    raw.includes("baseaccount") ||
    raw.includes("base account") ||
    raw.includes("base_account") ||
    raw.includes("base_app");
  const isSmartWallet = isCoinbaseSmartWallet || raw.includes("smart") || raw.includes("safe");
  return { isOkx, isCoinbaseSmartWallet, isSmartWallet };
}

function parseHexChainId(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const n = val.startsWith("0x") ? Number.parseInt(val, 16) : Number.parseInt(val, 10);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Sends a builder-attributed transaction reliably even immediately after a cross-chain switch
 * (when wagmi's useWalletClient hook has not yet re-rendered for the newly active chain).
 */
export async function sendAttributedTxAndWait(args: {
  chainId: number;
  account: Address;
  to?: Address;
  data: Hex;
  value?: bigint;
  walletClient?: WalletClient;
  walletRequest?: WalletRpcRequest | null;
  publicClient?: PublicClientLike;
  builderCode?: string | null;
  builderCodeMode?: BuilderCodeMode;
  onSubmitted?: (txHash: Hex) => void;
}): Promise<{ txHash: Hex; contractAddress: Address | null }> {
  const {
    chainId,
    account,
    to,
    data,
    value = 0n,
    walletClient,
    walletRequest,
    publicClient,
    builderCode,
    builderCodeMode = "platform",
    onSubmitted,
  } = args;
  const sweepChain = getSweepChain(chainId);
  const checksumAccount = getAddress(account);
  const attributedData = appendBuilderCodeToData(data, builderCode, builderCodeMode) as Hex;

  let txHash: Hex | null = null;

  // Prefer wagmi walletClient when it is already bound to the target chain
  if (walletClient && walletClient.chain?.id === chainId) {
    txHash = await walletClient.sendTransaction({
      account: checksumAccount,
      chain: sweepChain.chain,
      to: to ? getAddress(to) : undefined,
      data: attributedData,
      value,
    });
  } else if (walletRequest) {
    // Verify live provider chain before issuing raw EIP-1193 eth_sendTransaction
    const liveChainId = parseHexChainId(
      await walletRequest({ method: "eth_chainId" }).catch(() => null),
    );
    if (liveChainId !== null && liveChainId !== chainId) {
      throw new Error(
        `Wallet is on chain ${liveChainId}, expected ${sweepChain.label} (${chainId}). Switch network and retry.`,
      );
    }

    const txParam: Record<string, string> = {
      from: checksumAccount,
      data: attributedData,
      value: `0x${value.toString(16)}`,
    };
    if (to) txParam.to = getAddress(to);

    const rawHash = await walletRequest({
      method: "eth_sendTransaction",
      params: [txParam],
    });
    if (typeof rawHash !== "string" || !/^0x[a-fA-F0-9]{64}$/.test(rawHash)) {
      throw new Error("Wallet did not return a valid transaction hash.");
    }
    txHash = rawHash as Hex;
  } else if (walletClient) {
    txHash = await walletClient.sendTransaction({
      account: checksumAccount,
      chain: sweepChain.chain,
      to: to ? getAddress(to) : undefined,
      data: attributedData,
      value,
    });
  } else {
    throw new Error("Wallet provider unavailable. Please reconnect your wallet and try again.");
  }

  onSubmitted?.(txHash);

  const client = getReliablePublicClient(chainId, publicClient);
  const receiptTimeout = Math.max(90_000, sweepChain.approvalWaitTimeoutMs);
  const receipt = await client.waitForTransactionReceipt({ hash: txHash, timeout: receiptTimeout });
  if (receipt.status !== "success") {
    throw new Error("Transaction reverted on-chain.");
  }

  return {
    txHash,
    contractAddress: receipt.contractAddress ? getAddress(receipt.contractAddress) : null,
  };
}

/**
 * Strictly polls ERC-5792 wallet_getCallsStatus (v1 & v2), checking per-receipt status so
 * pending, reverted, or timed-out batches are NEVER prematurely reported as confirmed.
 */
export async function waitForWalletBatchConfirmed(args: {
  walletRequest: WalletRpcRequest;
  batchId: string;
  timeoutMs?: number;
  expectedCalls?: number;
}): Promise<{ txHash: Hex; txHashes: Hex[] }> {
  const { walletRequest, batchId, timeoutMs = 75_000, expectedCalls = 1 } = args;
  const deadline = Date.now() + timeoutMs;

  type WalletCallsStatusResult = {
    status?: string | number;
    receipts?: Array<{ transactionHash?: string; status?: string | number }>;
  };

  let confirmedWithoutHashPolls = 0;

  while (Date.now() < deadline) {
    await new Promise((r) => window.setTimeout(r, 1500));
    let st: WalletCallsStatusResult | null = null;

    try {
      st = (await walletRequest({
        method: "wallet_getCallsStatus",
        params: [batchId],
      })) as WalletCallsStatusResult | null;
    } catch {
      continue;
    }

    const receipts = Array.isArray(st?.receipts) ? st.receipts : [];
    const rawStatus = st?.status;
    const statusStr = String(rawStatus ?? "").trim().toUpperCase();
    const numericStatus =
      typeof rawStatus === "number"
        ? rawStatus
        : typeof rawStatus === "string" && rawStatus.trim() !== ""
          ? rawStatus.startsWith("0x")
            ? Number.parseInt(rawStatus, 16)
            : Number(rawStatus)
          : Number.NaN;

    // Explicit batch failure (ERC-5792 v1 FAILED or v2 400/500/600)
    if (
      statusStr === "FAILED" ||
      statusStr === "REVERTED" ||
      (Number.isFinite(numericStatus) && numericStatus >= 400)
    ) {
      throw new Error("Batch transaction reverted on-chain.");
    }

    // Check individual receipts for on-chain revert (0x0 / 0)
    const anyReverted = receipts.some((r) => {
      const s = String(r?.status ?? "").toLowerCase();
      return s === "0x0" || s === "0" || s === "reverted";
    });
    if (anyReverted) {
      throw new Error("One or more calls in the batch reverted on-chain.");
    }

    const validHashes = Array.from(
      new Set(
        receipts
          .map((r) => r?.transactionHash)
          .filter((h): h is Hex => typeof h === "string" && /^0x[a-fA-F0-9]{64}$/.test(h)),
      ),
    );

    // NEVER return early while the wallet explicitly reports PENDING (v1) or 100 (v2)
    const isExplicitPending = statusStr === "PENDING" || numericStatus === 100;
    if (isExplicitPending) {
      continue;
    }

    const isExplicitConfirmed = statusStr === "CONFIRMED" || numericStatus === 200;
    const successfulReceipts = receipts.filter((r) => {
      const s = String(r?.status ?? "").toLowerCase();
      return s === "0x1" || s === "1" || s === "success";
    });
    const fallbackReceiptsComplete =
      !statusStr &&
      successfulReceipts.length > 0 &&
      successfulReceipts.length >= Math.min(expectedCalls, receipts.length);

    if ((isExplicitConfirmed || fallbackReceiptsComplete) && validHashes.length > 0) {
      return { txHash: validHashes[validHashes.length - 1], txHashes: validHashes };
    }

    if (isExplicitConfirmed && validHashes.length === 0) {
      confirmedWithoutHashPolls += 1;
      if (confirmedWithoutHashPolls >= 4) {
        throw new Error(
          "Batch confirmed in wallet, but no transaction hash was returned. Refresh to verify on-chain state.",
        );
      }
    }
  }

  throw new Error(
    "Transaction batch was submitted and is still confirming on-chain. Wait a moment and refresh.",
  );
}
