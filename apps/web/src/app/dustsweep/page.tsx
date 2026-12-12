"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { type WalletListEntry } from "@privy-io/react-auth";
import {
  buildOkxInAppBrowserLink,
  buildTokenPocketInAppBrowserLink,
  shouldOfferOkxAppDeepLink,
  shouldOfferTokenPocketAppDeepLink,
} from "@/lib/ethereumProviders";
import { getOneClickSweepWalletLabels } from "@/lib/eip7702";
import { isDustSweepApprovalBatchingEnabled } from "@/lib/dustsweep-feature-flags";
import { RouteDisplay } from "@/components/sweep/RouteDisplay";
import { SlippageSettings } from "@/components/sweep/SlippageSettings";
import { SweepButton } from "@/components/sweep/SweepButton";
import { SweepCampaignBar } from "@/components/sweep/SweepCampaignBar";
import { SweepCampaignLeaderboard } from "@/components/sweep/SweepCampaignLeaderboard";
import { SweepCampaignModal } from "@/components/sweep/SweepCampaignModal";
import { SweepDetails } from "@/components/sweep/SweepDetails";
import { SweepGuideModal } from "@/components/sweep/SweepGuideModal";
import { SweepStepper } from "@/components/sweep/SweepStepper";
import { SweepSuccessModal } from "@/components/sweep/SweepSuccessModal";
import { SweepNetworkSelect } from "@/components/sweep/SweepNetworkSelect";
import { SwitchOrContinueCard } from "@/components/sweep/SwitchOrContinueCard";
import { TokenFromPanel } from "@/components/sweep/TokenFromPanel";
import { TokenSelectModal } from "@/components/sweep/TokenSelectModal";
import { TokenToPanel } from "@/components/sweep/TokenToPanel";
import { UnavailablePanel } from "@/components/sweep/UnavailablePanel";
import { WalletGateNotice } from "@/components/sweep/WalletGateModal";
import { WalletRouteStatus } from "@/components/sweep/WalletRouteStatus";
import { useDustSweep } from "@/hooks/useDustSweep";
import { useSweepCampaign } from "@/hooks/useSweepCampaign";
import {
  BASE_CHAIN_ID,
  getEnabledSweepChains,
  getGasWarnRatio,
} from "@/config/sweepChainConfig";
import {
  DUST_SWEEP_PRIVY_WALLET_LIST,
  useWalletConnection,
} from "@/hooks/useWalletConnection";
import {
  type DustSweepWalletKey,
  type SweepButtonVisualState,
  type SweepRouteKind,
} from "@/types/dustsweep";

// Maps our internal wallet key to the Privy modal entry so Route B can
// prioritize the matched wallet when the user chooses "Switch to {wallet}".
const WALLET_KEY_TO_PRIVY: Partial<Record<DustSweepWalletKey, WalletListEntry>> = {
  okx: "okx_wallet",
  tokenpocket: "detected_ethereum_wallets",
  metamask: "metamask",
  coinbase: "coinbase_wallet",
  base_account: "base_account",
  rainbow: "rainbow",
  phantom: "phantom",
  zerion: "zerion",
  bitget: "bitget_wallet",
  safe: "safe",
  uniswap: "uniswap",
  cryptocom: "cryptocom",
};

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function shortAddress(address: string) {
  return `${address.slice(0, 4)}...${address.slice(-6)}`;
}

function BlueAlertIcon() {
  return (
    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[12px] font-bold text-white">
      !
    </span>
  );
}

function MergeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="h-[18px] w-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 5v14M6 13l6 6 6-6" />
    </svg>
  );
}

function getSweepButtonState(args: {
  selectedCount: number;
  hasTokenOut: boolean;
  quoteReady: boolean;
  isLoading: boolean;
  isQuoting: boolean;
  isDetectingRoute: boolean;
  hasQuoteError: boolean;
  sweepStep: ReturnType<typeof useDustSweep>["sweepStep"];
  routeKind: SweepRouteKind;
  explorerName: string;
}): SweepButtonVisualState {
  if (args.sweepStep === "success") return { state: "success", label: `Swept! View on ${args.explorerName}` };
  if (args.sweepStep === "error") return { state: "error", label: "Try again" };
  if (args.sweepStep === "approving") {
    return args.routeKind === "batch"
      ? { state: "approving", label: "Approve tokens..." }
      : { state: "setup", label: "Approve setup..." };
  }
  if (args.sweepStep === "signing") return { state: "signing", label: "Sign in wallet..." };
  if (args.sweepStep === "pending") return { state: "pending", label: "Sweeping..." };
  if (args.isLoading && args.selectedCount === 0) return { state: "loading", label: "Finding balances..." };
  if (args.selectedCount === 0) return { state: "disabled", label: "Select tokens" };
  if (!args.hasTokenOut) return { state: "disabled", label: "Select output token" };
  if (args.isQuoting) return { state: "loading", label: "Finding route..." };
  if (args.isDetectingRoute) return { state: "loading", label: "Checking wallet..." };
  if (args.quoteReady) return { state: "ready", label: "Sweep" };
  if (args.hasQuoteError) return { state: "disabled", label: "No route available" };
  return { state: "loading", label: "Finding route..." };
}

/* ─── Main sweep view ───────────────────────────────────────────────── */
function CheckMiniIcon({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 13l4 4L19 7" />
    </svg>
  );
}

// Three discovery phases that map to the real scan timers in useTokenBalances
// (balances → prices → routes). The active phase is derived from elapsed time,
// so each step advances because the backend actually moved on — not theatre.
function ScanPhaseStepper({ stage }: { stage: number }) {
  const phases = ["Balances", "Pricing", "Routes"];
  return (
    <div className="flex items-center gap-1.5">
      {phases.map((label, index) => {
        const done = index < stage;
        const active = index === stage;
        return (
          <div key={label} className="flex flex-1 items-center gap-1.5">
            <span
              className={cx(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition-colors",
                done
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300"
                  : active
                    ? "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-400/25 dark:bg-blue-400/10 dark:text-blue-300"
                    : "border-slate-200 bg-slate-50 text-slate-400 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-500",
              )}
            >
              {done ? (
                <CheckMiniIcon className="h-2.5 w-2.5" />
              ) : active ? (
                <span className="h-2.5 w-2.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
              )}
              {label}
            </span>
            {index < phases.length - 1 ? (
              <span className={cx("h-px flex-1", done ? "bg-emerald-200 dark:bg-emerald-400/20" : "bg-slate-200 dark:bg-white/10")} />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function BalanceScanStatus({
  isLoading,
  message,
  discoveredCount,
  elapsedMs,
  sweepableCount,
}: {
  isLoading: boolean;
  message: string;
  discoveredCount: number;
  elapsedMs?: number;
  sweepableCount: number;
}) {
  const [progress, setProgress] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [showDone, setShowDone] = useState(false);
  const startRef = useRef<number | null>(null);
  const wasLoadingRef = useRef(false);

  useEffect(() => {
    if (isLoading) {
      setShowDone(false);
      startRef.current = Date.now();
      wasLoadingRef.current = true;
      const tick = () => {
        const seconds = (Date.now() - (startRef.current ?? Date.now())) / 1000;
        setElapsed(seconds);
        // Time-estimated trickle: eases toward 92%, snaps to 100% on completion.
        setProgress(Math.min(92, 92 * (1 - Math.exp(-seconds / 4.5))));
      };
      tick();
      const interval = window.setInterval(tick, 120);
      return () => window.clearInterval(interval);
    }
    if (wasLoadingRef.current) {
      wasLoadingRef.current = false;
      startRef.current = null;
      setProgress(100);
      setShowDone(true);
      const timer = window.setTimeout(() => setShowDone(false), 2400);
      return () => window.clearTimeout(timer);
    }
    return;
  }, [isLoading]);

  if (!isLoading) {
    if (!showDone || (discoveredCount <= 0 && sweepableCount <= 0)) return null;
    return (
      <div className="flex items-center justify-between gap-3 rounded-[16px] border border-emerald-200 bg-emerald-50 px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)] dark:border-emerald-400/20 dark:bg-emerald-400/10">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#157347] text-white">
            <CheckMiniIcon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#157347] dark:text-[#4ADE80]">Scan complete</p>
            <p className="truncate text-xs text-[#157347]/80 dark:text-[#4ADE80]/80">
              {discoveredCount} balance{discoveredCount === 1 ? "" : "s"} scanned
              {sweepableCount > 0 ? ` · ${sweepableCount} sweepable` : ""}
            </p>
          </div>
        </div>
        {elapsedMs ? (
          <span className="shrink-0 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            {(elapsedMs / 1000).toFixed(1)}s
          </span>
        ) : null}
      </div>
    );
  }

  const stage = elapsed < 3.5 ? 0 : elapsed < 8 ? 1 : 2;
  const seconds = Math.max(1, Math.round(elapsed));

  return (
    <div className="rounded-2xl border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-4 py-3.5 shadow-[var(--ds-shadow-card)]">
      <div className="flex items-center gap-3">
        <span className="sweep-radar flex h-10 w-10 shrink-0 items-center justify-center">
          <span className="relative z-[1] h-1.5 w-1.5 rounded-full bg-[#1B4BFF] dark:bg-[#4F7BFF]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <p className="truncate text-sm font-bold text-[var(--ds-text-primary)]">Scanning your wallet</p>
            <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-[#1B4BFF] dark:text-[#4F7BFF]">
              {Math.round(progress)}%
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-[var(--ds-text-muted)]">{message}</p>
        </div>
      </div>

      <div className="mt-3">
        <ScanPhaseStepper stage={stage} />
      </div>

      <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--ds-bg-muted)]">
        <div
          className="sweep-bar-shimmer h-full rounded-full bg-[#1B4BFF] transition-[width] duration-200 ease-out dark:bg-[#4F7BFF]"
          style={{ width: `${progress}%` }}
        />
      </div>

      <p className="mt-2 text-xs text-[var(--ds-text-muted)]">
        {elapsed > 6
          ? "Large wallets take a few seconds — your funds aren't touched while we scan."
          : `Checking balances, prices, and routes · ${seconds}s`}
      </p>
    </div>
  );
}

export default function DustSweepPage() {
  const { address, isConnected } = useAccount();
  // Active sweep chain. Persisted per-session; defaults to Base. The selector below is only
  // rendered when more than one chain is enabled, so with the flag off the page is unchanged.
  const enabledSweepChains = useMemo(() => getEnabledSweepChains(), []);
  // Always render Base on the server AND the first client render, then restore the stored chain
  // after mount — reading sessionStorage during the initial render made SSR and client HTML
  // disagree (hydration error) for anyone whose stored chain wasn't Base.
  const [sweepChainId, setSweepChainId] = useState<number>(BASE_CHAIN_ID);
  useEffect(() => {
    const stored = Number(window.sessionStorage.getItem("dustsweep:chainId"));
    if (enabledSweepChains.some((chain) => chain.id === stored)) {
      setSweepChainId(stored);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const sweep = useDustSweep({ chainId: sweepChainId });
  const walletConnection = useWalletConnection();
  useEffect(() => {
    try {
      window.sessionStorage.setItem("dustsweep:chainId", String(sweepChainId));
    } catch {
      // sessionStorage may be unavailable (private mode) — non-fatal.
    }
  }, [sweepChainId]);
  const [tokenModalMode, setTokenModalMode] = useState<"multi" | "single" | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [routeBContinued, setRouteBContinued] = useState(false);

  // Rewards campaign (flag-gated; renders nothing when disabled or inactive).
  const campaign = useSweepCampaign(address);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const { refreshAfterSweep } = campaign;
  useEffect(() => {
    // Campaign volume is verified on-chain asynchronously — after a completed
    // sweep, poll the campaign status a few times so progress updates live.
    if (sweep.completionSummary) {
      refreshAfterSweep();
    }
  }, [sweep.completionSummary, refreshAfterSweep]);
  // Price-impact UI (row, banners, confirm gate) is parked for now — the server still computes
  // impact and uses it for aggregator rescue routing. Revisit later.

  // Internal diagnostics (the wallet route-status card + batch notice) are hidden
  // from the public. Append ?dev (or ?=dev) to the URL to reveal them. Resolved
  // after mount so the default production render never includes these blocks.
  const [isDevView, setIsDevView] = useState(false);
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      setIsDevView(params.has("dev") || Array.from(params.values()).includes("dev"));
    } catch {
      setIsDevView(false);
    }
  }, []);

  // Persist the user's "continue with current wallet" choice per address for the
  // session so Route B never nags on every quote refresh (2.4).
  useEffect(() => {
    if (!address) {
      setRouteBContinued(false);
      return;
    }
    try {
      setRouteBContinued(
        sessionStorage.getItem(`dustsweep:routeb-continue:${address.toLowerCase()}`) === "1",
      );
    } catch {
      setRouteBContinued(false);
    }
  }, [address]);

  const handleContinueWithCurrent = () => {
    if (address) {
      try {
        sessionStorage.setItem(`dustsweep:routeb-continue:${address.toLowerCase()}`, "1");
      } catch {
        // sessionStorage may be unavailable (private mode); the in-memory flag still applies.
      }
    }
    setRouteBContinued(true);
  };

  const handleSwitchWallet = async () => {
    const key = sweep.recommendedWallet?.key;
    // On a plain mobile browser, route OKX through its in-app browser deep link
    // (native injected connect) rather than the flaky WalletConnect relay.
    if (key === "okx" && shouldOfferOkxAppDeepLink()) {
      window.location.href = buildOkxInAppBrowserLink();
      return;
    }
    if (key === "tokenpocket" && shouldOfferTokenPocketAppDeepLink()) {
      window.location.href = buildTokenPocketInAppBrowserLink();
      return;
    }
    try {
      await walletConnection.disconnectWallet();
    } catch {
      // Ignore — reopening the modal lets the user pick a wallet regardless.
    }
    const entry = key ? WALLET_KEY_TO_PRIVY[key] : undefined;
    const list: WalletListEntry[] = entry
      ? [entry, ...DUST_SWEEP_PRIVY_WALLET_LIST.filter((wallet) => wallet !== entry)]
      : DUST_SWEEP_PRIVY_WALLET_LIST;
    await walletConnection.openWalletModal(
      sweep.recommendedWallet
        ? `Connect ${sweep.recommendedWallet.label} for one-click batching.`
        : "Connect a wallet to sweep.",
      list,
    );
  };

  const tokenOutBalanceUSD = useMemo(() => {
    if (!sweep.tokenOut) return 0;
    const token = [...sweep.outputTokens, ...sweep.swappableTokens].find(
      (item) => item.address.toLowerCase() === sweep.tokenOut?.address.toLowerCase(),
    );
    return token?.valueUSD ?? 0;
  }, [sweep.outputTokens, sweep.swappableTokens, sweep.tokenOut]);

  const baseButtonState = getSweepButtonState({
    selectedCount: sweep.selectedTokens.length,
    hasTokenOut: Boolean(sweep.tokenOut),
    // A WETH→ETH unwrap-only quote has zero router routes but is still sweepable.
    quoteReady: Boolean(
      sweep.quote && (sweep.quote.routes.length > 0 || sweep.quote.wethUnwrap),
    ),
    isLoading: sweep.isLoading,
    isQuoting: sweep.isQuoting,
    isDetectingRoute: sweep.isDetectingRoute,
    hasQuoteError: Boolean(sweep.quoteError),
    sweepStep: sweep.sweepStep,
    routeKind: sweep.routeKind,
    explorerName:
      enabledSweepChains.find((chain) => chain.id === sweepChainId)?.explorerName ?? "Basescan",
  });

  const walletModeNotice =
    sweep.executionNotice ||
    (isDevView && sweep.batchMode && sweep.selectedTokens.length > 0
      ? sweep.walletProfile.batchNotice
      : null);

  // Truly-blocked = the wallet can't sign typed data at all (no Permit2, no
  // batch). This is the only remaining hard-stop; everything else has a route.
  const hasConnectedWallet = Boolean(isConnected && address);
  const isTrulyBlocked =
    hasConnectedWallet && !sweep.walletStatus.isChecking && !sweep.walletStatus.isSupported;

  // Route B card shows only while delegated-elsewhere AND the user hasn't opted
  // to continue on the current wallet for this session.
  const showSwitchCard =
    hasConnectedWallet &&
    !isTrulyBlocked &&
    sweep.routeKind === "switch_or_permit2" &&
    !routeBContinued &&
    Boolean(sweep.recommendedWallet);

  // The chip reflects the path the user will actually take: once they continue
  // past Route B, surface the Permit2 (Sign & Sweep) status instead.
  const chipRouteKind: SweepRouteKind =
    sweep.routeKind === "switch_or_permit2" && routeBContinued
      ? "permit2"
      : sweep.routeKind;

  const isExecuting =
    sweep.sweepStep === "approving" ||
    sweep.sweepStep === "signing" ||
    sweep.sweepStep === "pending" ||
    sweep.sweepStep === "success";

  // Wallet-on-wrong-network gate. Once the user has a sweep ready to send, the primary button
  // becomes "Switch to <chain>" until the connected wallet's LIVE chain matches the selected sweep
  // chain — so a sweep can never be signed/submitted on the wrong network (the reported bug).
  const activeChainLabel =
    enabledSweepChains.find((chain) => chain.id === sweepChainId)?.label ?? "the selected network";
  const needsChainSwitch =
    hasConnectedWallet &&
    !sweep.isOnSweepChain &&
    sweep.selectedTokens.length > 0 &&
    Boolean(sweep.tokenOut) &&
    !isExecuting;
  const buttonState: SweepButtonVisualState = needsChainSwitch
    ? {
        state: "switch",
        label: sweep.isSwitchingChain
          ? `Switching to ${activeChainLabel}...`
          : `Switch to ${activeChainLabel}`,
      }
    : baseButtonState;
  const usesStandardMetaMaskApprovals =
    sweep.routeKind === "batch" &&
    sweep.walletProfile.walletKey === "metamask" &&
    !isDustSweepApprovalBatchingEnabled(sweep.walletProfile.walletKey);

  return (
    <div className="theme-page relative flex min-h-[calc(100dvh-138px)] flex-col bg-[var(--ds-bg-app)] px-3 py-4 sm:px-6 sm:py-8 lg:min-h-[calc(100dvh-var(--ds-desktop-header-height))]">
      <SweepGuideModal />

      <TokenSelectModal
        isOpen={tokenModalMode !== null}
        mode={tokenModalMode || "multi"}
        title={tokenModalMode === "single" ? "Select a token" : "Select tokens"}
        swappableTokens={sweep.swappableTokens}
        unavailableTokens={sweep.pickerUnavailableTokens}
        selectedTokens={sweep.selectedTokens}
        outputTokens={sweep.outputTokens}
        selectedOutputToken={sweep.tokenOut}
        discoveredCount={sweep.balanceScan.discoveredCount}
        isScanning={sweep.isLoading}
        onSelectToken={sweep.addToken}
        onRemoveToken={sweep.removeToken}
        onSelectOutputToken={sweep.setTokenOut}
        onSelectAll={sweep.selectAllTokens}
        onClose={() => setTokenModalMode(null)}
        routeMaxCap={sweep.routeMaxCap}
        enabledChains={enabledSweepChains}
        chainId={sweepChainId}
        onChainChange={setSweepChainId}
        chainChangeDisabled={sweep.isSweeping || sweep.isSwitchingChain}
      />

      <SlippageSettings
        isOpen={settingsOpen}
        slippageBps={sweep.slippageBps}
        onChange={sweep.setSlippageBps}
        batchMode={sweep.batchMode}
        onBatchModeChange={sweep.setBatchMode}
        smartRouting={sweep.smartRouting}
        onSmartRoutingChange={sweep.setSmartRouting}
        autoSelectionUsd={sweep.autoSelectionUsd}
        onAutoSelectionUsdChange={sweep.setAutoSelectionUsd}
        removeFailedTokens={sweep.removeFailedTokens}
        onRemoveFailedTokensChange={sweep.setRemoveFailedTokens}
        onClose={() => setSettingsOpen(false)}
      />

      <SweepSuccessModal
        summary={sweep.completionSummary}
        onClose={sweep.dismissCompletionSummary}
      />

      {campaign.enabled ? (
        <SweepCampaignModal
          open={campaignOpen}
          status={campaign.status}
          address={address}
          onClose={() => setCampaignOpen(false)}
          onRefresh={() => void campaign.refresh({ force: true })}
        />
      ) : null}

      <div className="relative z-10 mx-auto flex w-full max-w-[640px] flex-1 flex-col pb-4 sm:pb-8">
        {/* ── Swiss Editorial Header ── */}
        <div className="mb-5 text-center">
          <h1 className="font-editorial text-[34px] font-semibold leading-[1.08] tracking-[-0.025em] text-[var(--ds-text-primary)] sm:text-[44px]">
            Sweep Wallet Dust
          </h1>
          <p className="mt-1.5 text-sm text-[var(--ds-text-secondary)]">
            Convert leftover token balances into clean USDC or ETH in one transaction.
          </p>
        </div>

        {/* ── Unified Centered Network Selection Dropdown ── */}
        {enabledSweepChains.length > 0 ? (
          <section
            aria-label="Network selection"
            className="mb-5 flex flex-col items-center justify-center"
          >
            <span className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#7C756B] dark:text-[#8E877C]">
              Select Network
            </span>
            <SweepNetworkSelect
              chains={enabledSweepChains}
              chainId={sweepChainId}
              onChainChange={setSweepChainId}
              disabled={sweep.isSweeping || sweep.isSwitchingChain}
            />
          </section>
        ) : null}

        {campaign.enabled ? (
          <SweepCampaignBar
            status={campaign.status}
            isLoading={campaign.isLoading}
            isConnected={isConnected}
            onOpen={() => setCampaignOpen(true)}
          />
        ) : null}

        {/* ── Main card ── */}
        <div className="my-auto w-full space-y-3">
          {/* Delegation-aware route status — decided at connect, shown early. */}
          {hasConnectedWallet ? (
            isTrulyBlocked ? (
              <WalletGateNotice
                walletName={sweep.walletStatus.walletName}
                reason={sweep.walletStatus.reason}
                onSwitchWallet={() => void handleSwitchWallet()}
              />
            ) : isDevView ? (
              <WalletRouteStatus
                routeKind={chipRouteKind}
                isDetecting={sweep.isDetectingRoute}
                recommendedWalletLabel={sweep.recommendedWallet?.label}
                permit2SetupCount={sweep.permit2SetupCount}
                delegateAddress={sweep.delegation.address}
                atomicStatus={sweep.walletProfile.atomicStatus}
                walletName={sweep.walletProfile.walletName}
                walletKey={sweep.walletProfile.walletKey}
                delegation={sweep.delegation.info}
                supportedWalletLabels={getOneClickSweepWalletLabels()}
              />
            ) : null
          ) : null}

          <BalanceScanStatus
            isLoading={sweep.isLoading}
            message={sweep.balanceScan.message}
            discoveredCount={sweep.balanceScan.discoveredCount}
            elapsedMs={sweep.balanceScan.elapsedMs}
            sweepableCount={sweep.swappableTokens.length}
          />

          {/* Unified trade card: From → merge → To → receiver */}
          <div className="sweep-card space-y-1.5 p-2.5">
            <TokenFromPanel
              chainId={sweep.chainId}
              selectedTokens={sweep.selectedTokens}
              onRemove={sweep.removeToken}
              onClearAll={sweep.clearSelectedTokens}
              onAddMore={() => setTokenModalMode("multi")}
              autoMode={sweep.autoMode}
              onToggleAuto={() => sweep.setAutoMode(!sweep.autoMode)}
              onOpenSettings={() => setSettingsOpen(true)}
              routeMaxCap={sweep.routeMaxCap}
              failedTokenAddresses={sweep.quoteFailedTokenAddresses}
            />

            <div className="relative z-10 -my-3.5 flex justify-center" aria-hidden="true">
              <span className="sweep-merge flex h-9 w-9 items-center justify-center rounded-[12px]">
                <MergeIcon />
              </span>
            </div>

            <TokenToPanel
              chainId={sweep.chainId}
              tokenOut={sweep.tokenOut}
              quote={sweep.quote}
              balanceUSD={tokenOutBalanceUSD}
              onOpenSelect={() => setTokenModalMode("single")}
            />

            {/* Receiver address */}
            <div className="flex items-center justify-between border-t border-[#E6DFD2] px-2 pb-1 pt-3 dark:border-[#2E2A24]">
              <span className="text-[12.5px] text-[#7C756B] dark:text-[#8E877C]">Receiver</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[12.5px] font-semibold tabular-nums text-[#161513] dark:text-[#F4EFE6]">
                {address ? shortAddress(address) : "Not connected"}
              </span>
            </div>
          </div>

          {/* Quote/sweep errors */}
          {sweep.quoteError ? (
            <div className="flex items-center justify-between gap-3 rounded-[14px] border border-[#F5C2C7] bg-[#FFF5F5] px-4 py-3 text-sm text-[#B42318] dark:border-[#5C2329] dark:bg-[#2A1517] dark:text-[#FCA5A5]">
              <span>Could not get quote.</span>
              <button
                type="button"
                onClick={() => void sweep.refreshQuote()}
                className="shrink-0 font-semibold underline underline-offset-2"
              >
                Retry
              </button>
            </div>
          ) : null}

          {sweep.error ? (
            <div className="rounded-[14px] border border-[#F5C2C7] bg-[#FFF5F5] px-4 py-3 text-sm text-[#B42318] dark:border-[#5C2329] dark:bg-[#2A1517] dark:text-[#FCA5A5]">
              {sweep.error}
            </div>
          ) : null}

          {/* Route section */}
          {sweep.selectedTokens.length > 0 ? (
            <div className="space-y-2">
              <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.09em] text-[#7C756B] dark:text-[#8E877C]">
                Route
              </p>
              {sweep.quote ? (
                <RouteDisplay
                  quote={sweep.quote}
                  tokenOut={sweep.tokenOut}
                  selectedTokens={sweep.selectedTokens}
                  chainId={sweep.chainId}
                />
              ) : (
                <div className="flex items-center justify-center gap-2 rounded-[16px] border border-dashed border-[#DDD5C7] bg-[#FCFBF8] py-6 text-sm text-[#7C756B] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#8E877C]">
                  {sweep.isQuoting ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#1B4BFF] border-t-transparent dark:border-[#4F7BFF]" />
                      Finding the best route...
                    </>
                  ) : (
                    "Route will appear after quote"
                  )}
                </div>
              )}
            </div>
          ) : null}

          {/* Slippage / Fee / Price Impact */}
          {sweep.quote ? (
            <div className="rounded-[16px] border border-[#DDD5C7] bg-[#FCFBF8] px-4 py-3.5 shadow-[0_2px_0_#DDD5C7] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-[0_2px_0_#2E2A24]">
              <SweepDetails
                quote={sweep.quote}
                slippageBps={sweep.slippageBps}
                tokenOut={sweep.tokenOut}
              />
            </div>
          ) : null}

          {/* Unavailable tokens */}
          {sweep.unavailableTokens.length > 0 ? (
            <UnavailablePanel
              chainId={sweep.chainId}
              tokens={sweep.unavailableTokens}
              onClearAll={sweep.clearUnavailableTokens}
              onRemove={sweep.removeUnavailableToken}
            />
          ) : null}

          {/* Price-impact banners/gate parked for now (server still computes impact for
              aggregator rescue routing). Revisit later. */}

          {walletModeNotice ? (
            <div className="rounded-[14px] border border-[#BFD1FF] bg-[#E8EEFF] px-4 py-3 text-sm font-medium text-[#102A7A] dark:border-[#4F7BFF]/35 dark:bg-[#172554]/55 dark:text-[#BFD1FF]">
              {walletModeNotice}
            </div>
          ) : null}

          {/* Route B — calm, inline switch/continue card (never blocks). */}
          {showSwitchCard && sweep.recommendedWallet ? (
            <SwitchOrContinueCard
              walletLabel={sweep.recommendedWallet.label}
              currentWalletName={sweep.walletProfile.walletName}
              onSwitch={() => void handleSwitchWallet()}
              onContinue={handleContinueWithCurrent}
            />
          ) : null}

          {/* Honest, route-aware step indicator during execution. */}
          {isExecuting ? (
            <SweepStepper
              routeKind={sweep.routeKind === "batch" ? "batch" : "permit2"}
              sweepStep={sweep.sweepStep}
              hasSetup={sweep.permit2SetupCount > 0 || sweep.sweepStep === "approving"}
              approvalMode={usesStandardMetaMaskApprovals ? "standard" : undefined}
            />
          ) : null}

          {/* Gas-vs-basket warning — only on non-Base chains (Base gas is negligible, so this
              preserves the existing Base UX). Mainnet gas can dwarf a small dust basket. */}
          {sweep.chainId !== BASE_CHAIN_ID &&
          sweep.quote &&
          sweep.quote.gasEstimateUSD > 0 &&
          (sweep.quote.gasToBasketRatio ?? 0) >= getGasWarnRatio() ? (
            <div className="mb-2 rounded-[12px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-amber-300">
              Network fee ≈{" "}
              {sweep.quote.gasEstimateUSD < 0.01
                ? "<$0.01"
                : `$${sweep.quote.gasEstimateUSD.toFixed(2)}`}{" "}
              (~{Math.round((sweep.quote.gasToBasketRatio ?? 0) * 100)}% of your basket). Gas can
              exceed the value of small dust — consider sweeping fewer, higher-value tokens.
            </div>
          ) : null}

          {/* Sweep button */}
          <SweepButton
            visualState={buttonState}
            onClick={() => {
              if (buttonState.state === "switch") {
                void sweep.switchChain();
                return;
              }
              void sweep.executeSweep();
            }}
            busy={needsChainSwitch && sweep.isSwitchingChain}
            txHash={sweep.txHash}
            chainId={sweep.chainId}
          />
        </div>

        {campaign.enabled ? (
          <SweepCampaignLeaderboard
            leaderboard={campaign.leaderboard}
            isLoading={campaign.isLoading}
          />
        ) : null}
      </div>
    </div>
  );
}
