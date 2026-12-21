"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  encodeFunctionData,
  getAddress,
  isAddress,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { SweepNetworkSelect } from "@/components/sweep/SweepNetworkSelect";
import { ShieldRadarGauge } from "@/components/revoke/ShieldRadarGauge";
import { ShareXCardModal } from "@/components/tools/ShareXCardModal";
import { WalletConnectButton } from "@/components/wallet/WalletConnectButton";
import { BASE_CHAIN_ID, SWEEP_CHAINS, getSweepChain } from "@/config/sweepChainConfig";
import { useSweepChainSwitch } from "@/hooks/useSweepChainSwitch";
import { appendBuilderCodeToData, BUILDER_CODE, DATA_SUFFIX } from "@/lib/builderCode";
import {
  buildWalletSendCallsPayload,
  requestWalletSendCalls,
  type WalletRpcCall,
  type WalletRpcRequest,
} from "@/lib/dustsweep-wallet-rpc";
import { buildBasePaymasterCapabilities, isUserRejectedRequest } from "@/lib/paymaster";
import { getReferralBaseUrl } from "@/lib/referrals";
import {
  detectWalletTraits,
  sendAttributedTxAndWait,
  waitForWalletBatchConfirmed,
} from "@/lib/walletTx";

const PERMIT2_ADDRESS = "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Address;

const ERC20_APPROVE_ABI = parseAbi(["function approve(address spender, uint256 value) returns (bool)"]);
const PERMIT2_APPROVE_ABI = parseAbi([
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);

type ApprovalItem = {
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
  spenderCategory: string;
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

type ShieldSummary = {
  score: number;
  grade: "A+" | "A" | "B" | "C" | "D" | "F";
  totalValueAtRiskUsd: number;
  unlimitedCount: number;
  criticalCount: number;
};

type ScanResponse = {
  success: boolean;
  chainId: number;
  chainName: string;
  address: Address;
  scannedTokens: number;
  scannedPairs: number;
  summary: ShieldSummary;
  approvals: ApprovalItem[];
  checkedAt: string;
  error?: string;
};

type RevokeResult = {
  revokedCount: number;
  protectedUsd: number;
  gradeBefore: string;
  gradeAfter: string;
  scoreAfter: number;
  txHash: string;
  batchMode: "atomic" | "sequential";
};

type FilterTab = "all" | "risky" | "unlimited" | "permit2";
type SortMode = "risk" | "usd";

const DEMO_WALLET_ADDRESS = "0xF113b1dBd848F44684f8543CcDf63C90f9535F57" as Address;

function TokenAvatar({ symbol, logoURI }: { symbol: string; logoURI?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] font-mono text-[12px] font-semibold text-[var(--ds-text-primary)]">
      {logoURI && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoURI}
          alt={symbol}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        symbol.slice(0, 4)
      )}
    </div>
  );
}

function shortAddr(addr: string) {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function formatUsd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "$0";
  if (val < 0.01) return "<$0.01";
  if (val >= 1000) return `$${Math.round(val).toLocaleString("en-US")}`;
  return `$${val.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function buildRevokeCall(item: ApprovalItem): WalletRpcCall {
  if (item.kind === "permit2") {
    return {
      to: PERMIT2_ADDRESS,
      data: encodeFunctionData({
        abi: PERMIT2_APPROVE_ABI,
        functionName: "approve",
        args: [item.tokenAddress, item.spenderAddress, 0n, 0],
      }),
    };
  }
  return {
    to: item.tokenAddress,
    data: encodeFunctionData({
      abi: ERC20_APPROVE_ABI,
      functionName: "approve",
      args: [item.spenderAddress, 0n],
    }),
  };
}

function extractBatchId(raw: unknown): string | null {
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  if (raw && typeof raw === "object" && "id" in raw && typeof (raw as { id?: unknown }).id === "string") {
    return (raw as { id: string }).id;
  }
  return null;
}

function riskBadgeStyle(risk: ApprovalItem["riskLevel"]) {
  if (risk === "critical") {
    return "border-[#F1B4B4] bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)] dark:border-[#7F1D1D]";
  }
  if (risk === "high") {
    return "border-[#F2D399] bg-[var(--ds-warning-bg)] text-[var(--ds-warning-text)] dark:border-[#78350F]";
  }
  if (risk === "medium") {
    return "border-[#BFD0FF] bg-[var(--ds-bg-soft)] text-[var(--ds-accent)] dark:border-[#3B5CC4] dark:text-[#93B4FF]";
  }
  return "border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] text-[var(--ds-text-secondary)]";
}

export function WalletShieldClient() {
  const { address: connectedAddress, isConnected, connector } = useAccount();
  const [chainId, setChainId] = useState<number>(BASE_CHAIN_ID);
  const { data: walletClient } = useWalletClient({ chainId });
  const publicClient = usePublicClient({ chainId });
  const { isOnChain, isSwitching, switchToSweepChain } = useSweepChainSwitch(chainId);

  const sweepChain = useMemo(() => getSweepChain(chainId), [chainId]);
  const [inspectInput, setInspectInput] = useState("");
  const [activeWallet, setActiveWallet] = useState<Address | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanData, setScanData] = useState<ScanResponse | null>(null);

  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [sortMode, setSortMode] = useState<SortMode>("risk");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [historyStats, setHistoryStats] = useState<{ totalRevoked: number; totalProtectedUsd: number } | null>(null);

  const [revoking, setRevoking] = useState(false);
  const [revokeStatus, setRevokeStatus] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<RevokeResult | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const scanReqIdRef = useRef(0);
  const scanAbortRef = useRef<AbortController | null>(null);

  // Sync connected wallet as default inspected wallet unless user explicitly typed another
  useEffect(() => {
    if (connectedAddress && isAddress(connectedAddress)) {
      if (!inspectInput.trim()) {
        setActiveWallet(getAddress(connectedAddress));
      }
    } else if (!inspectInput.trim()) {
      setActiveWallet(null);
      setScanData(null);
    }
  }, [connectedAddress, inspectInput]);

  const runScan = useCallback(async (targetWallet: Address, targetChainId: number, fresh = false) => {
    const reqId = ++scanReqIdRef.current;
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;

    setScanning(true);
    setScanError(null);
    setRevokeError(null);
    try {
      const resp = await fetch(
        `/api/revoke/approvals?address=${encodeURIComponent(targetWallet)}&chainId=${targetChainId}${fresh ? "&fresh=1" : ""}`,
        { cache: "no-store", signal: controller.signal },
      );
      const json = (await resp.json()) as ScanResponse;
      if (reqId !== scanReqIdRef.current) return;
      if (!resp.ok || !json.success) {
        throw new Error(json.error || "Unable to audit wallet approvals");
      }
      setScanData(json);
      // Pre-select critical/high unlimited approvals (up to 10) for true 1-click flow
      const autoPick = json.approvals
        .filter((a) => a.riskLevel === "critical" || a.riskLevel === "high")
        .slice(0, 10)
        .map((a) => a.id);
      setSelectedIds(new Set(autoPick));
    } catch (err) {
      if (controller.signal.aborted || reqId !== scanReqIdRef.current) return;
      setScanData(null);
      setSelectedIds(new Set());
      setScanError(err instanceof Error ? err.message : "Failed to scan approvals");
    } finally {
      if (reqId === scanReqIdRef.current) {
        setScanning(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!activeWallet) {
      setHistoryStats(null);
      return;
    }
    setLastResult(null);
    void runScan(activeWallet, chainId);
    let cancelled = false;
    void fetch(`/api/revoke/history?address=${encodeURIComponent(activeWallet)}`)
      .then((r) => r.json())
      .then((d: { success?: boolean; totalRevoked?: number; totalProtectedUsd?: number }) => {
        if (!cancelled && d.success && (d.totalRevoked || 0) > 0) {
          setHistoryStats({
            totalRevoked: Number(d.totalRevoked || 0),
            totalProtectedUsd: Number(d.totalProtectedUsd || 0),
          });
        } else if (!cancelled) {
          setHistoryStats(null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeWallet, chainId, runScan]);

  const handleInspectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inspectInput.trim();
    if (!trimmed) {
      if (connectedAddress) setActiveWallet(getAddress(connectedAddress));
      return;
    }
    if (!isAddress(trimmed)) {
      setScanError("Enter a valid 0x EVM wallet address to inspect.");
      return;
    }
    setActiveWallet(getAddress(trimmed));
  };

  const isInspectingOwnWallet =
    Boolean(connectedAddress && activeWallet) &&
    connectedAddress!.toLowerCase() === activeWallet!.toLowerCase();

  const filteredApprovals = useMemo(() => {
    let list = scanData?.approvals ?? [];
    if (filterTab === "risky") list = list.filter((a) => a.riskLevel === "critical" || a.riskLevel === "high");
    else if (filterTab === "unlimited") list = list.filter((a) => a.isUnlimited);
    else if (filterTab === "permit2") list = list.filter((a) => a.kind === "permit2");

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (a) =>
          a.tokenSymbol.toLowerCase().includes(q) ||
          a.tokenName.toLowerCase().includes(q) ||
          a.spenderLabel.toLowerCase().includes(q) ||
          a.spenderProtocol.toLowerCase().includes(q) ||
          a.spenderAddress.toLowerCase().includes(q),
      );
    }

    if (sortMode === "usd") {
      return [...list].sort((a, b) => b.valueAtRiskUsd - a.valueAtRiskUsd);
    }
    return list;
  }, [scanData, filterTab, searchQuery, sortMode]);

  const riskBreakdown = useMemo(() => {
    const list = scanData?.approvals ?? [];
    const total = list.length;
    if (total === 0) return null;
    const critical = list.filter((a) => a.riskLevel === "critical").length;
    const high = list.filter((a) => a.riskLevel === "high").length;
    const medium = list.filter((a) => a.riskLevel === "medium").length;
    const low = list.filter((a) => a.riskLevel === "low").length;
    return {
      total,
      criticalPct: (critical / total) * 100,
      highPct: (high / total) * 100,
      mediumPct: (medium / total) * 100,
      lowPct: (low / total) * 100,
      critical,
      high,
      medium,
      low,
    };
  }, [scanData]);

  const selectedItems = useMemo(() => {
    const list = scanData?.approvals ?? [];
    return list.filter((a) => selectedIds.has(a.id));
  }, [scanData, selectedIds]);

  const selectedUsdRisk = useMemo(
    () => Math.round(selectedItems.reduce((sum, item) => sum + item.valueAtRiskUsd, 0) * 100) / 100,
    [selectedItems],
  );

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else if (next.size < 10) {
        next.add(id);
      }
      return next;
    });
  };

  const selectPreset = (kind: "risky" | "unlimited" | "all" | "none") => {
    const list = scanData?.approvals ?? [];
    if (kind === "none") {
      setSelectedIds(new Set());
      return;
    }
    const picked =
      kind === "risky"
        ? list.filter((a) => a.riskLevel === "critical" || a.riskLevel === "high")
        : kind === "unlimited"
          ? list.filter((a) => a.isUnlimited)
          : list;
    setSelectedIds(new Set(picked.slice(0, 10).map((a) => a.id)));
  };

  const getWalletRequest = useCallback(async (): Promise<WalletRpcRequest | null> => {
    const provider = await connector?.getProvider?.().catch(() => null);
    if (provider && typeof (provider as { request?: unknown }).request === "function") {
      return (args) => (provider as { request: WalletRpcRequest }).request(args);
    }
    if (walletClient && typeof walletClient.request === "function") {
      return (args) =>
        (walletClient as unknown as { request: WalletRpcRequest }).request(args);
    }
    return null;
  }, [connector, walletClient]);

  const handleBatchRevoke = async (overrideItems?: ApprovalItem[]) => {
    const targetList = overrideItems && overrideItems.length > 0 ? overrideItems : selectedItems;
    if (!connectedAddress || !isInspectingOwnWallet || targetList.length === 0) return;
    setRevoking(true);
    setRevokeError(null);
    setRevokeStatus("Checking network…");

    const gradeBefore = scanData?.summary.grade ?? "C";
    const itemsToRevoke = targetList.slice(0, 10);
    const usdProtected = Math.round(
      itemsToRevoke.reduce((sum, item) => sum + item.valueAtRiskUsd, 0) * 100,
    ) / 100;

    try {
      if (!isOnChain) {
        setRevokeStatus(`Switching to ${sweepChain.label}…`);
        const switched = await switchToSweepChain();
        if (!switched) {
          throw new Error(`Please switch your wallet to ${sweepChain.label} to revoke.`);
        }
      }

      const calls = itemsToRevoke.map(buildRevokeCall);
      let finalTxHash: string | null = null;
      let confirmedTxHashes: string[] = [];
      let completedItems: ApprovalItem[] = [];
      let batchMode: "atomic" | "sequential" = "sequential";

      const request = await getWalletRequest();
      const { isOkx, isCoinbaseSmartWallet, isSmartWallet } = detectWalletTraits(connector);
      // Only attach non-optional Base paymasterService for Coinbase/Base Smart Wallets;
      // MetaMask/Rabby EIP-7702 reject unsupported non-optional paymasterService capabilities.
      const capabilities =
        chainId === BASE_CHAIN_ID && isCoinbaseSmartWallet
          ? buildBasePaymasterCapabilities()
          : { dataSuffix: { value: DATA_SUFFIX, optional: true } };

      // Prefer ERC-5792 atomic batching for smart wallets or multi-revoke batches (skip OKX standalone
      // approval-only batches which OKX's 7702 security engine blocks, and skip single-call EOA prompts).
      const shouldTryAtomic = Boolean(request && (isSmartWallet || (calls.length > 1 && !isOkx)));
      let batchSubmitted = false;

      if (shouldTryAtomic && request) {
        try {
          setRevokeStatus(
            `Confirm atomic batch (${calls.length} revocation${calls.length === 1 ? "" : "s"}) in wallet…`,
          );
          const attributedBatchCalls: WalletRpcCall[] = calls.map((call) => ({
            ...call,
            data: appendBuilderCodeToData(call.data) as Hex,
          }));
          const payload = buildWalletSendCallsPayload({
            account: getAddress(connectedAddress),
            chainId,
            calls: attributedBatchCalls,
            atomicRequired: false,
            capabilities,
          });
          const rawBatch = await requestWalletSendCalls(request, payload);
          const batchId = extractBatchId(rawBatch);
          if (batchId) {
            batchSubmitted = true;
            batchMode = "atomic";
            setRevokeStatus("Confirming atomic revocation on-chain…");
            const confirmed = await waitForWalletBatchConfirmed({
              walletRequest: request,
              batchId,
              timeoutMs: chainId === 1 ? 120_000 : 75_000,
              expectedCalls: calls.length,
            });
            finalTxHash = confirmed.txHash;
            confirmedTxHashes = confirmed.txHashes;
            completedItems = itemsToRevoke;
          }
        } catch (batchErr) {
          if (isUserRejectedRequest(batchErr)) {
            throw new Error("Transaction cancelled in wallet.");
          }
          // Never double-send if the atomic batch was already submitted on-chain
          if (batchSubmitted) {
            throw batchErr;
          }
          finalTxHash = null;
          batchMode = "sequential";
        }
      }

      // Sequential EOA execution (attaches ERC-8021 Base Builder Code bc_tpolfjho and works immediately after chain switches!)
      if (!finalTxHash && !batchSubmitted) {
        for (let idx = 0; idx < calls.length; idx++) {
          const item = itemsToRevoke[idx];
          const call = calls[idx];
          setRevokeStatus(
            `Revoking ${idx + 1}/${calls.length}: ${item.tokenSymbol} → ${item.spenderProtocol}…`,
          );
          try {
            const sent = await sendAttributedTxAndWait({
              chainId,
              account: getAddress(connectedAddress),
              to: call.to,
              data: call.data,
              value: 0n,
              walletClient,
              walletRequest: request,
              publicClient,
              onSubmitted: () =>
                setRevokeStatus(`Confirming ${idx + 1}/${calls.length} on ${sweepChain.label}…`),
            });
            finalTxHash = sent.txHash;
            confirmedTxHashes.push(sent.txHash);
            completedItems.push(item);
          } catch (stepErr) {
            // If earlier revocations already confirmed on-chain before user cancelled/failed,
            // refresh live allowances & record the confirmed subset so UI never shows stale revoked rows!
            if (completedItems.length > 0 && finalTxHash) {
              const partialUsd =
                Math.round(completedItems.reduce((sum, i) => sum + i.valueAtRiskUsd, 0) * 100) / 100;
              setRevokeStatus("Refreshing updated allowances after partial revocation…");
              const partialRefresh = await fetch(
                `/api/revoke/approvals?address=${encodeURIComponent(connectedAddress)}&chainId=${chainId}&fresh=1`,
                { cache: "no-store" },
              )
                .then((r) => r.json() as Promise<ScanResponse>)
                .catch(() => null);
              const partialGradeAfter = partialRefresh?.success ? partialRefresh.summary.grade : gradeBefore;
              const partialScoreAfter = partialRefresh?.success ? partialRefresh.summary.score : (scanData?.summary.score ?? 100);
              if (partialRefresh?.success) {
                setScanData(partialRefresh);
                setSelectedIds(new Set());
              }
              void fetch("/api/revoke/record", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  chainId,
                  userAddress: connectedAddress,
                  txHash: finalTxHash,
                  txHashes: confirmedTxHashes,
                  revokedCount: completedItems.length,
                  protectedUsd: partialUsd,
                  gradeBefore,
                  gradeAfter: partialGradeAfter,
                  scoreAfter: partialScoreAfter,
                  revokedSpenders: completedItems.map((i) => i.spenderAddress),
                }),
              }).catch(() => {});
              throw new Error(
                isUserRejectedRequest(stepErr)
                  ? `Revoked ${completedItems.length} of ${calls.length} approvals on-chain before wallet cancellation.`
                  : `Revoked ${completedItems.length} of ${calls.length} approvals on-chain; remaining failed: ${stepErr instanceof Error ? stepErr.message : "unknown error"}`,
              );
            }
            throw stepErr;
          }
        }
      }

      if (!finalTxHash) {
        throw new Error("Revocation did not confirm on-chain. Please retry.");
      }

      // 3. Re-scan live allowances (fresh=1 bypasses 15s cache) to verify upgraded score
      setRevokeStatus("Verifying updated Shield Score on-chain…");
      const refreshResp = await fetch(
        `/api/revoke/approvals?address=${encodeURIComponent(connectedAddress)}&chainId=${chainId}&fresh=1`,
        { cache: "no-store" },
      );
      const refreshed = (await refreshResp.json()) as ScanResponse;
      const gradeAfter = refreshed?.success ? refreshed.summary.grade : "A+";
      const scoreAfter = refreshed?.success ? refreshed.summary.score : 100;
      if (refreshed?.success) {
        setScanData(refreshed);
        setSelectedIds(new Set());
      }

      if (finalTxHash && /^0x[a-fA-F0-9]{64}$/.test(finalTxHash)) {
        void fetch("/api/revoke/record", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chainId,
            userAddress: connectedAddress,
            txHash: finalTxHash,
            txHashes: confirmedTxHashes,
            revokedCount: itemsToRevoke.length,
            protectedUsd: usdProtected,
            gradeBefore,
            gradeAfter,
            scoreAfter,
            revokedSpenders: itemsToRevoke.map((i) => i.spenderAddress),
          }),
        }).catch(() => {});
      }

      setLastResult({
        revokedCount: itemsToRevoke.length,
        protectedUsd: usdProtected,
        gradeBefore,
        gradeAfter,
        scoreAfter,
        txHash: finalTxHash || "",
        batchMode,
      });
      setShareOpen(true);
    } catch (err) {
      if (isUserRejectedRequest(err)) {
        setRevokeError("Revocation cancelled in wallet.");
      } else {
        setRevokeError(err instanceof Error ? err.message : "Revocation failed. Please retry.");
      }
    } finally {
      setRevoking(false);
      setRevokeStatus(null);
    }
  };

  // Share Card URL & OG PNG parameters (works both post-revoke and for live Shield Score flex)
  const shareParams = useMemo(() => {
    const wallet = activeWallet || connectedAddress || "0x0000000000000000000000000000000000000000";
    const grade = lastResult?.gradeAfter ?? scanData?.summary.grade ?? "A+";
    const before = lastResult?.gradeBefore ?? "";
    const score = lastResult?.scoreAfter ?? scanData?.summary.score ?? 100;
    const revoked = lastResult?.revokedCount ?? 0;
    const activeCount = scanData?.approvals.length ?? 0;
    const usdMetric =
      revoked > 0
        ? (lastResult?.protectedUsd ?? 0)
        : (scanData?.summary.totalValueAtRiskUsd ?? 0);
    const usdParam =
      usdMetric >= 100 ? String(Math.round(usdMetric)) : String(Math.round(usdMetric * 100) / 100);

    const qs = new URLSearchParams({
      wallet,
      grade,
      score: String(score),
      revoked: String(revoked),
      protectedUsd: usdParam,
      chain: sweepChain.label,
    });
    if (revoked === 0) qs.set("active", String(activeCount));
    if (before && before !== grade) qs.set("before", before);

    const origin = getReferralBaseUrl();
    const shareUrl = `${origin}/revoke/share?${qs.toString()}`;
    const ogImagePath = `/api/og/revoke.png?${qs.toString()}`;
    const tweetText =
      revoked > 0
        ? `Just cleared ${revoked} risky token approval${revoked === 1 ? "" : "s"} on ${sweepChain.label} in one sweep with DustSwap Wallet Shield (${before ? `${before} → ` : ""}${grade} · ${score}/100). Check your wallet exposure:`
        : `My ${sweepChain.label} Wallet Shield Grade is ${grade} (${score}/100) on DustSwap. Audit & revoke unlimited approvals in 1 tap:`;

    return { shareUrl, ogImagePath, tweetText, grade, score, revoked };
  }, [activeWallet, connectedAddress, lastResult, scanData, sweepChain.label]);

  const summary = scanData?.summary;

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 sm:py-8">
      {/* Editorial Hero Header — overflow-hidden kept ONLY on background layer so SweepNetworkSelect dropdown never clips! */}
      <section className="ds-card-rise relative z-20 rounded-[26px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] shadow-[var(--ds-shadow-soft)]">
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[26px]">
          <div className="h-1.5 w-full bg-gradient-to-r from-[#1B4BFF] to-[#4F7BFF]" />
          <div className="ds-editorial-grid absolute inset-0 opacity-[0.22]" />
        </div>

        <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[1.25fr_auto] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BFD0FF] bg-[var(--ds-bg-soft)] px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--ds-accent)] dark:border-[#2A428A]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--ds-accent)]" />
                Wallet Shield
              </span>
              <span className="inline-flex items-center rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] px-3 py-1 font-mono text-[11px] text-[var(--ds-text-secondary)]">
                ERC-20 &amp; Permit2 · 7 Chains
              </span>
              <span className="inline-flex items-center rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-2.5 py-1 font-mono text-[11px] text-[var(--ds-text-muted)]">
                {BUILDER_CODE}
              </span>
            </div>

            <h1 className="editorial-heading mt-3 text-[34px] font-semibold leading-[1.08] tracking-tight text-[var(--ds-text-primary)] sm:text-[44px]">
              Audit &amp; revoke risky approvals in one sweep.
            </h1>
            <p className="mt-2.5 max-w-[600px] text-[14px] leading-relaxed text-[var(--ds-text-secondary)] sm:text-[15px]">
              Old unlimited DEX and Permit2 approvals leave your live balances exposed forever. Scan any wallet across Base, Arc, Optimism, Arbitrum, BSC, Ethereum, and Robinhood — then batch-revoke up to 10 spenders atomically.
            </p>

            {/* Controls: Network Selector + Inspect Any Wallet */}
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="self-start sm:self-auto">
                <SweepNetworkSelect
                  chains={SWEEP_CHAINS}
                  chainId={chainId}
                  onChainChange={(nextId) => {
                    setChainId(nextId);
                    setFilterTab("all");
                    setSearchQuery("");
                  }}
                  disabled={revoking}
                />
              </div>

              <form onSubmit={handleInspectSubmit} className="flex flex-1 items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={inspectInput}
                    onChange={(e) => setInspectInput(e.target.value)}
                    placeholder={
                      connectedAddress
                        ? `Connected: ${shortAddr(connectedAddress)} (or paste any 0x)`
                        : "Paste any 0x wallet address to audit free…"
                    }
                    aria-label="Inspect wallet address"
                    className="min-h-[44px] w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] py-2 pl-3.5 pr-9 font-mono text-[12px] text-[var(--ds-text-primary)] placeholder:font-sans placeholder:text-[13px] placeholder:text-[var(--ds-text-muted)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                  {inspectInput && (
                    <button
                      type="button"
                      aria-label="Clear inspected wallet"
                      onClick={() => {
                        setInspectInput("");
                        setScanError(null);
                        if (connectedAddress) {
                          setActiveWallet(getAddress(connectedAddress));
                        } else {
                          setActiveWallet(null);
                          setScanData(null);
                        }
                      }}
                      className="absolute right-2 top-1/2 inline-flex h-6 w-6 min-h-0 min-w-0 -translate-y-1/2 items-center justify-center rounded-full text-[var(--ds-text-muted)] hover:bg-[var(--ds-bg-muted)] hover:text-[var(--ds-text-primary)]"
                    >
                      ×
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={scanning}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[14px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-muted)] px-4 text-[13px] font-semibold text-[var(--ds-text-primary)] shadow-[0_2px_0_var(--ds-border-soft)] transition-colors hover:border-[var(--ds-accent)] hover:text-[var(--ds-accent)] disabled:opacity-60"
                >
                  {scanning ? "Scanning…" : "Audit"}
                </button>
              </form>
            </div>
            {activeWallet && connectedAddress && !isInspectingOwnWallet && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--ds-text-secondary)]">
                <span className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-2.5 py-0.5 font-mono text-[11px]">
                  Viewing {shortAddr(activeWallet)} (Read-Only)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setInspectInput("");
                    setActiveWallet(getAddress(connectedAddress));
                  }}
                  className="min-h-0 min-w-0 font-semibold text-[var(--ds-accent)] underline decoration-dotted underline-offset-2"
                >
                  Return to my wallet
                </button>
              </div>
            )}
          </div>

          {/* Right Sculptural Shield Gauge */}
          <div className="flex flex-col items-center justify-center rounded-[22px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)]/80 px-6 py-4">
            <ShieldRadarGauge
              score={summary?.score ?? 100}
              grade={summary?.grade ?? "A+"}
              scanning={scanning}
              idle={(!activeWallet || (!scanData && !scanError)) && !scanning}
              error={Boolean(activeWallet && scanError && !scanData && !scanning)}
              beforeGrade={lastResult?.gradeBefore}
            />
            {activeWallet && scanData && !scanning && (
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="mt-3 inline-flex min-h-[38px] items-center gap-2 rounded-full border border-[#161513] bg-[#161513] px-4 py-1.5 text-[12px] font-semibold text-[#FCFBF8] shadow-[0_2px_0_#000000] transition-transform hover:-translate-y-[1px] dark:border-[#F4EFE6] dark:bg-[#F4EFE6] dark:text-[#12110F]"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
                <span>Share Shield Card on X</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Post-Revoke Upgrade Celebration Banner */}
      {lastResult && (
        <section className="ds-badge-pop mt-5 rounded-[22px] border border-[#157347]/40 bg-[var(--ds-success-bg)] p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#157347] text-white shadow-[0_2px_0_#0D4D30]">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
              </div>
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-success-text)]">
                  {lastResult.batchMode === "atomic" ? "Atomic Batch Confirmed" : "Revocations Confirmed"} · {sweepChain.label}
                </div>
                <h2 className="editorial-heading text-[22px] font-semibold text-[var(--ds-text-primary)]">
                  Cleared {lastResult.revokedCount} approval{lastResult.revokedCount === 1 ? "" : "s"} · Upgraded{" "}
                  {lastResult.gradeBefore !== lastResult.gradeAfter
                    ? `${lastResult.gradeBefore} → ${lastResult.gradeAfter}`
                    : `${lastResult.gradeAfter}`}
                </h2>
                <p className="mt-0.5 text-[13px] text-[var(--ds-text-secondary)]">
                  Secured {formatUsd(lastResult.protectedUsd)} of active token exposure.
                  {lastResult.txHash && (
                    <>
                      {" "}
                      <a
                        href={`${sweepChain.explorerUrl}/tx/${lastResult.txHash}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline min-h-0 min-w-0 font-mono underline decoration-dotted underline-offset-2 hover:text-[var(--ds-accent)]"
                      >
                        View tx ↗
                      </a>
                    </>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-[14px] bg-[#161513] px-5 py-2.5 text-[13px] font-semibold text-[#FCFBF8] shadow-[0_2px_0_#000000] transition-transform hover:-translate-y-[1px] dark:bg-[#F4EFE6] dark:text-[#12110F]"
            >
              <span>Flex Card on X</span>
            </button>
          </div>
        </section>
      )}

      {/* Lifetime Shield History Strip */}
      {historyStats && historyStats.totalRevoked > 0 && (
        <section className="ds-card-rise mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[18px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-4 py-3 text-[13px] shadow-[var(--ds-shadow-card)]">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]">
              ✓
            </span>
            <span className="text-[var(--ds-text-secondary)]">
              Lifetime DustSwap Shield record:{" "}
              <strong className="font-mono text-[var(--ds-text-primary)]">
                {historyStats.totalRevoked} approval{historyStats.totalRevoked === 1 ? "" : "s"} revoked
              </strong>
              {historyStats.totalProtectedUsd > 0 && (
                <>
                  {" · "}
                  <strong className="font-mono text-[var(--ds-success-text)]">
                    {formatUsd(historyStats.totalProtectedUsd)} secured
                  </strong>
                </>
              )}
            </span>
          </div>
          <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
            Verified onchain
          </span>
        </section>
      )}

      {/* KPI Editorial Strip */}
      {activeWallet && (
        <section className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="ds-card-rise rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-4 shadow-[var(--ds-shadow-card)]">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
              USD at Risk
            </div>
            <div className="editorial-heading mt-1 text-[28px] font-semibold text-[var(--ds-text-primary)]">
              {scanning ? "—" : formatUsd(summary?.totalValueAtRiskUsd ?? 0)}
            </div>
            <div className="text-[12px] text-[var(--ds-text-secondary)]">Live held balance exposed</div>
          </div>

          <div className="ds-card-rise rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-4 shadow-[var(--ds-shadow-card)]" style={{ animationDelay: "40ms" }}>
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
              Active Approvals
            </div>
            <div className="editorial-heading mt-1 text-[28px] font-semibold text-[var(--ds-text-primary)]">
              {scanning ? "—" : scanData?.approvals.length ?? 0}
            </div>
            <div className="text-[12px] text-[var(--ds-text-secondary)]">
              {scanData ? `${scanData.scannedPairs} pairs audited` : "Multicall3 probe"}
            </div>
          </div>

          <div className="ds-card-rise rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-4 shadow-[var(--ds-shadow-card)]" style={{ animationDelay: "80ms" }}>
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
              Unlimited
            </div>
            <div className="editorial-heading mt-1 text-[28px] font-semibold text-[var(--ds-warning-text)]">
              {scanning ? "—" : summary?.unlimitedCount ?? 0}
            </div>
            <div className="text-[12px] text-[var(--ds-text-secondary)]">Infinite spend ceilings</div>
          </div>

          <div className="ds-card-rise rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-4 shadow-[var(--ds-shadow-card)]" style={{ animationDelay: "120ms" }}>
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
              Critical Flags
            </div>
            <div className="editorial-heading mt-1 text-[28px] font-semibold text-[var(--ds-danger-text)]">
              {scanning ? "—" : summary?.criticalCount ?? 0}
            </div>
            <div className="text-[12px] text-[var(--ds-text-secondary)]">High priority revokes</div>
          </div>
        </section>
      )}

      {/* Main Approvals Workbench */}
      <section className="mt-5 rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-4 shadow-[var(--ds-shadow-card)] sm:p-6">
        {!activeWallet ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--ds-border-soft)] bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]">
              <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="M12 8v4" />
                <circle cx="12" cy="15.5" r="0.6" fill="currentColor" />
              </svg>
            </div>
            <h2 className="editorial-heading mt-4 text-[26px] font-semibold text-[var(--ds-text-primary)]">
              Connect a wallet or paste any address
            </h2>
            <p className="mt-1.5 max-w-[440px] text-[14px] text-[var(--ds-text-secondary)]">
              We scan your live ERC-20 and Permit2 allowances directly via on-chain Multicall3 — read-only until you choose which spenders to revoke.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <WalletConnectButton connectLabel="Connect Wallet to Audit" />
              <button
                type="button"
                onClick={() => {
                  setInspectInput(DEMO_WALLET_ADDRESS);
                  setActiveWallet(DEMO_WALLET_ADDRESS);
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[14px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-app)] px-4 py-2 text-[13px] font-semibold text-[var(--ds-text-primary)] shadow-[0_2px_0_var(--ds-border-soft)] transition-all hover:-translate-y-[1px] hover:border-[var(--ds-accent)] hover:text-[var(--ds-accent)]"
              >
                <span>Try Live {sweepChain.label} Audit</span>
                <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Toolbar: Filter Tabs + Batch Quick-Select + Re-scan */}
            <div className="flex flex-col justify-between gap-3 border-b border-[var(--ds-border-soft)] pb-4 md:flex-row md:items-center">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "all", label: `All (${scanData?.approvals.length ?? 0})` },
                    {
                      key: "risky",
                      label: `Critical & High (${(scanData?.approvals ?? []).filter((a) => a.riskLevel === "critical" || a.riskLevel === "high").length})`,
                    },
                    { key: "unlimited", label: `Unlimited (${summary?.unlimitedCount ?? 0})` },
                    {
                      key: "permit2",
                      label: `Permit2 (${(scanData?.approvals ?? []).filter((a) => a.kind === "permit2").length})`,
                    },
                  ] as Array<{ key: FilterTab; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilterTab(tab.key)}
                    className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-all ${
                      filterTab === tab.key
                        ? "bg-[var(--ds-text-primary)] text-[var(--ds-bg-elevated)] shadow-sm"
                        : "border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-secondary)] hover:border-[var(--ds-border-strong)] hover:text-[var(--ds-text-primary)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {scanData && scanData.approvals.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => selectPreset("unlimited")}
                      className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] px-3 py-1.5 text-[12px] font-medium text-[var(--ds-text-primary)] hover:border-[var(--ds-accent)]"
                    >
                      Select Unlimited
                    </button>
                    <button
                      type="button"
                      onClick={() => selectPreset(selectedIds.size > 0 ? "none" : "all")}
                      className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1.5 text-[12px] font-medium text-[var(--ds-text-secondary)] hover:text-[var(--ds-text-primary)]"
                    >
                      {selectedIds.size > 0 ? "Clear Selection" : "Select Up to 10"}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => activeWallet && void runScan(activeWallet, chainId, true)}
                  disabled={scanning || revoking}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1.5 text-[12px] font-medium text-[var(--ds-text-secondary)] hover:border-[var(--ds-accent)] hover:text-[var(--ds-accent)] disabled:opacity-50"
                >
                  <svg viewBox="0 0 20 20" className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6M16.5 3.5v3.5H13" />
                  </svg>
                  <span>Rescan</span>
                </button>
              </div>
            </div>

            {/* Exposure Breakdown Bar + Search/Sort Controls */}
            {!scanning && scanData && scanData.approvals.length > 0 && (
              <div className="mt-4 space-y-3">
                {riskBreakdown && (
                  <div className="rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[var(--ds-text-muted)]">
                      <span>EXPOSURE BREAKDOWN</span>
                      <div className="flex flex-wrap items-center gap-3">
                        {riskBreakdown.critical > 0 && (
                          <span className="inline-flex items-center gap-1 text-[var(--ds-danger-text)]">
                            <span className="h-2 w-2 rounded-full bg-[var(--ds-danger-text)]" />
                            {riskBreakdown.critical} Critical
                          </span>
                        )}
                        {riskBreakdown.high > 0 && (
                          <span className="inline-flex items-center gap-1 text-[var(--ds-warning-text)]">
                            <span className="h-2 w-2 rounded-full bg-[var(--ds-warning-text)]" />
                            {riskBreakdown.high} High
                          </span>
                        )}
                        {riskBreakdown.medium > 0 && (
                          <span className="inline-flex items-center gap-1 text-[var(--ds-accent)]">
                            <span className="h-2 w-2 rounded-full bg-[var(--ds-accent)]" />
                            {riskBreakdown.medium} Medium
                          </span>
                        )}
                        {riskBreakdown.low > 0 && (
                          <span className="inline-flex items-center gap-1 text-[var(--ds-text-secondary)]">
                            <span className="h-2 w-2 rounded-full bg-[var(--ds-border-strong)]" />
                            {riskBreakdown.low} Low
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-[var(--ds-border-soft)]">
                      {riskBreakdown.criticalPct > 0 && (
                        <div style={{ width: `${riskBreakdown.criticalPct}%`, backgroundColor: "var(--ds-danger-text)" }} />
                      )}
                      {riskBreakdown.highPct > 0 && (
                        <div style={{ width: `${riskBreakdown.highPct}%`, backgroundColor: "var(--ds-warning-text)" }} />
                      )}
                      {riskBreakdown.mediumPct > 0 && (
                        <div style={{ width: `${riskBreakdown.mediumPct}%`, backgroundColor: "var(--ds-accent)" }} />
                      )}
                      {riskBreakdown.lowPct > 0 && (
                        <div style={{ width: `${riskBreakdown.lowPct}%`, backgroundColor: "var(--ds-border-strong)" }} />
                      )}
                    </div>
                  </div>
                )}

                {scanData.approvals.length >= 2 && (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter by token, protocol, or spender address…"
                      aria-label="Filter approvals"
                      className="min-h-[38px] w-full rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1.5 text-[13px] text-[var(--ds-text-primary)] placeholder:text-[var(--ds-text-muted)] focus:border-[var(--ds-accent)] focus:outline-none sm:max-w-[320px]"
                    />
                    <div className="inline-flex items-center gap-1 self-start rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-0.5 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setSortMode("risk")}
                        className={`min-h-0 min-w-0 rounded-full px-3 py-1 transition-colors ${
                          sortMode === "risk"
                            ? "bg-[var(--ds-bg-elevated)] text-[var(--ds-text-primary)] shadow-sm"
                            : "text-[var(--ds-text-muted)] hover:text-[var(--ds-text-primary)]"
                        }`}
                      >
                        Sort: Risk
                      </button>
                      <button
                        type="button"
                        onClick={() => setSortMode("usd")}
                        className={`min-h-0 min-w-0 rounded-full px-3 py-1 transition-colors ${
                          sortMode === "usd"
                            ? "bg-[var(--ds-bg-elevated)] text-[var(--ds-text-primary)] shadow-sm"
                            : "text-[var(--ds-text-muted)] hover:text-[var(--ds-text-primary)]"
                        }`}
                      >
                        Sort: USD Exposed
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {scanError && (
              <div className="mt-4 rounded-[16px] border border-[#F1B4B4] bg-[var(--ds-danger-bg)] px-4 py-3 text-[13px] text-[var(--ds-danger-text)]">
                {scanError}
              </div>
            )}

            {revokeError && (
              <div className="mt-4 rounded-[16px] border border-[#F1B4B4] bg-[var(--ds-danger-bg)] px-4 py-3 text-[13px] text-[var(--ds-danger-text)]">
                {revokeError}
              </div>
            )}

            {/* Loading Skeleton */}
            {scanning ? (
              <div className="mt-4 space-y-3">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="ds-shimmer-bar h-[76px] rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)]"
                  />
                ))}
              </div>
            ) : scanError && !scanData ? (
              <div className="my-8 flex flex-col items-center justify-center rounded-[20px] border border-[#F1B4B4] bg-[var(--ds-danger-bg)]/50 px-6 py-10 text-center">
                <h3 className="editorial-heading text-[22px] font-semibold text-[var(--ds-text-primary)]">
                  Unable to complete live audit on {sweepChain.label}
                </h3>
                <p className="mt-1 max-w-[440px] text-[13px] text-[var(--ds-text-secondary)]">
                  {scanError}
                </p>
                <button
                  type="button"
                  onClick={() => activeWallet && void runScan(activeWallet, chainId, true)}
                  className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-[14px] bg-[var(--ds-accent)] px-5 py-2 text-[13px] font-semibold text-white shadow-[0_2px_0_var(--ds-indigo-deep)]"
                >
                  Retry {sweepChain.label} Scan
                </button>
              </div>
            ) : filteredApprovals.length === 0 ? (
              <div className="my-8 flex flex-col items-center justify-center rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-6 py-10 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]">
                  <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </div>
                <h3 className="editorial-heading mt-3 text-[24px] font-semibold text-[var(--ds-text-primary)]">
                  {scanData?.approvals.length === 0
                    ? `Clean Vault on ${sweepChain.label}`
                    : "No approvals match this filter"}
                </h3>
                <p className="mt-1 max-w-[440px] text-[13px] text-[var(--ds-text-secondary)]">
                  {scanData?.approvals.length === 0
                    ? `Zero risky ERC-20 or Permit2 allowances detected across ${scanData.scannedPairs} audited spender pairs. Share your A+ Shield Card on X or check another network.`
                    : "Switch back to All approvals to view other active spenders on this chain."}
                </p>
                {scanData?.approvals.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setShareOpen(true)}
                    className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-[14px] bg-[var(--ds-accent)] px-5 py-2 text-[13px] font-semibold text-white shadow-[0_2px_0_var(--ds-indigo-deep)]"
                  >
                    Share A+ Shield Card on X
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {filteredApprovals.map((item, idx) => {
                  const checked = selectedIds.has(item.id);
                  const disabledCheck = !checked && selectedIds.size >= 10;
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (!revoking && !disabledCheck) toggleItem(item.id);
                      }}
                      role="checkbox"
                      aria-checked={checked}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if ((e.key === "Enter" || e.key === " ") && !revoking && !disabledCheck) {
                          e.preventDefault();
                          toggleItem(item.id);
                        }
                      }}
                      style={{ animationDelay: `${Math.min(idx * 35, 280)}ms` }}
                      className={`ds-card-rise group flex flex-col justify-between gap-3 rounded-[18px] border p-4 transition-all duration-150 sm:flex-row sm:items-center ${
                        disabledCheck
                          ? "cursor-not-allowed border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] opacity-60"
                          : checked
                            ? "cursor-pointer border-[var(--ds-accent)] bg-[var(--ds-bg-soft)]/55 shadow-[0_2px_0_var(--ds-accent)]"
                            : "cursor-pointer border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] hover:border-[var(--ds-border-strong)]"
                      }`}
                      title={disabledCheck ? "Maximum 10 approvals per batch — uncheck one to select this item" : undefined}
                    >
                      <div className="flex items-start gap-3">
                        {/* Tactile Checkbox */}
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border transition-colors ${
                            checked
                              ? "border-[var(--ds-accent)] bg-[var(--ds-accent)] text-white"
                              : "border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)]"
                          }`}
                        >
                          {checked && (
                            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                              <path d="m3.5 8.5 3 3 6-6.5" />
                            </svg>
                          )}
                        </span>

                        {/* Token Badge */}
                        <TokenAvatar symbol={item.tokenSymbol} logoURI={item.tokenLogoURI} />

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[15px] font-semibold text-[var(--ds-text-primary)]">
                              {item.tokenSymbol}
                            </span>
                            <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${riskBadgeStyle(item.riskLevel)}`}>
                              {item.riskLevel}
                            </span>
                            {item.kind === "permit2" && (
                              <span className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--ds-text-secondary)]">
                                Permit2
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[13px] font-medium text-[var(--ds-text-secondary)]">
                            Spender: <span className="text-[var(--ds-text-primary)]">{item.spenderLabel}</span>{" "}
                            <a
                              href={`${sweepChain.explorerUrl}/address/${item.spenderAddress}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline min-h-0 min-w-0 font-mono text-[11px] text-[var(--ds-text-muted)] underline decoration-dotted hover:text-[var(--ds-accent)] dark:text-[#A59D90]"
                            >
                              {shortAddr(item.spenderAddress)} ↗
                            </a>
                          </div>
                          <div className="mt-0.5 text-[12px] text-[var(--ds-text-muted)]">{item.riskReason}</div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4 border-t border-[var(--ds-border-soft)] pt-2.5 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                        <div className="text-left sm:text-right">
                          <div className="font-mono text-[12px] font-semibold text-[var(--ds-text-primary)]">
                            {item.isUnlimited ? (
                              <span className="text-[var(--ds-danger-text)]">Unlimited Allowance</span>
                            ) : (
                              `${item.allowanceFormatted} ${item.tokenSymbol}`
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--ds-text-muted)]">
                            Bal: {item.walletBalanceFormatted} {item.tokenSymbol}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="rounded-xl border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-1 font-mono text-[12px] font-semibold text-[var(--ds-text-primary)]">
                            {formatUsd(item.valueAtRiskUsd)} at risk
                          </div>
                          {isInspectingOwnWallet && (
                            <button
                              type="button"
                              disabled={revoking || isSwitching}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleBatchRevoke([item]);
                              }}
                              className="inline-flex min-h-[34px] items-center justify-center rounded-xl border border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] px-3 py-1 text-[12px] font-semibold text-[var(--ds-danger-text)] transition-colors hover:border-[var(--ds-danger-text)] hover:bg-[var(--ds-danger-bg)] disabled:opacity-50"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Sticky Editorial Action Bar */}
            {scanData && scanData.approvals.length > 0 && (
              <div
                className={`mt-5 flex flex-col justify-between gap-3 rounded-[20px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)]/95 p-4 backdrop-blur-md sm:flex-row sm:items-center ${
                  selectedItems.length > 0
                    ? "sticky bottom-[calc(80px+var(--safe-area-bottom))] z-20 shadow-[0_10px_28px_rgba(22,21,19,0.14)] lg:bottom-4"
                    : ""
                }`}
              >
                <div>
                  <div className="text-[14px] font-semibold text-[var(--ds-text-primary)]">
                    {selectedItems.length} approval{selectedItems.length === 1 ? "" : "s"} selected{" "}
                    {selectedItems.length >= 10 && (
                      <span className="font-mono text-[11px] font-medium text-[var(--ds-text-muted)]">
                        (batch max 10)
                      </span>
                    )}{" "}
                    {selectedUsdRisk > 0 && (
                      <span className="font-mono text-[13px] text-[var(--ds-success-text)]">
                        · {formatUsd(selectedUsdRisk)} protected
                      </span>
                    )}
                  </div>
                  <div className="text-[12px] text-[var(--ds-text-secondary)]">
                    {revokeStatus
                      ? revokeStatus
                      : isInspectingOwnWallet
                        ? `Executes via 1-tap ERC-5792 batch (or sequential EOA fallback) on ${sweepChain.label} with ${BUILDER_CODE}.`
                        : "You are inspecting another wallet in read-only mode. Connect this wallet to revoke."}
                  </div>
                </div>

                {!isConnected ? (
                  <WalletConnectButton connectLabel="Connect Wallet to Revoke" />
                ) : !isInspectingOwnWallet ? (
                  <button
                    type="button"
                    onClick={() => {
                      setInspectInput("");
                      if (connectedAddress) setActiveWallet(getAddress(connectedAddress));
                    }}
                    className="inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-[14px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] px-5 text-[13px] font-semibold text-[var(--ds-text-primary)]"
                  >
                    Switch to My Connected Wallet
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={revoking || isSwitching || selectedItems.length === 0}
                    onClick={() => void handleBatchRevoke()}
                    className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-[14px] bg-[var(--ds-accent)] px-6 py-2.5 text-[14px] font-semibold text-white shadow-[0_2px_0_var(--ds-indigo-deep)] transition-all hover:-translate-y-[1px] hover:bg-[var(--ds-accent-hover)] active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {revoking ? (
                      <>
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                        <span>Revoking…</span>
                      </>
                    ) : !isOnChain ? (
                      <span>Switch to {sweepChain.label} &amp; Revoke ({selectedItems.length})</span>
                    ) : (
                      <span>Revoke {selectedItems.length} Approval{selectedItems.length === 1 ? "" : "s"}</span>
                    )}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {/* Editorial Cross-Links: DustSweep + Onchain Studio */}
      <section className="mt-5 grid gap-3 sm:grid-cols-2">
        <Link
          href="/dustsweep"
          className="group flex items-center justify-between gap-4 rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-4 shadow-[var(--ds-shadow-card)] transition-all hover:-translate-y-[1px] hover:border-[var(--ds-accent)]"
        >
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-accent)]">
              Clean Your Balances Too
            </div>
            <div className="editorial-heading mt-0.5 text-[20px] font-semibold text-[var(--ds-text-primary)]">
              Sweep token dust into ETH or USDC
            </div>
            <div className="text-[12px] text-[var(--ds-text-secondary)]">
              Turn stray tokens across 7 chains into clean assets in 1 batch.
            </div>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] text-[var(--ds-text-primary)] transition-transform group-hover:translate-x-0.5">
            →
          </span>
        </Link>

        <Link
          href="/studio"
          className="group flex items-center justify-between gap-4 rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-4 shadow-[var(--ds-shadow-card)] transition-all hover:-translate-y-[1px] hover:border-[var(--ds-accent)]"
        >
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-accent)]">
              Build Onchain Footprint
            </div>
            <div className="editorial-heading mt-0.5 text-[20px] font-semibold text-[var(--ds-text-primary)]">
              Launch a live app in Onchain Studio
            </div>
            <div className="text-[12px] text-[var(--ds-text-secondary)]">
              Guestbook, Tip Jar, ERC-20 Token, 100% Onchain SVG NFT, or Poll.
            </div>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] text-[var(--ds-text-primary)] transition-transform group-hover:translate-x-0.5">
            →
          </span>
        </Link>
      </section>

      <ShareXCardModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        eyebrow="Wallet Shield Share Card"
        heading={
          shareParams.revoked > 0
            ? `Flex Your ${shareParams.grade} Upgrade on X`
            : `Share Your ${shareParams.grade} Shield Score`
        }
        subline="X automatically embeds this live 1200×630 PNG card when you post your link."
        ogImagePath={shareParams.ogImagePath}
        shareUrl={shareParams.shareUrl}
        defaultTweetText={shareParams.tweetText}
        downloadFilename={`dustswap-shield-${shareParams.grade.replace("+", "plus").toLowerCase()}.png`}
      />
    </div>
  );
}
