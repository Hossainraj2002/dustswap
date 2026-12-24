"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { SweepNetworkSelect } from "@/components/sweep/SweepNetworkSelect";
import { SweepNetworkIcon } from "@/components/sweep/SweepNetworkIcon";
import { StudioLivePreview } from "@/components/studio/StudioLivePreview";
import {
  MiniAppPublisherClient,
  type DeploySeedContract,
} from "@/components/studio/MiniAppPublisherClient";
import { ShareXCardModal } from "@/components/tools/ShareXCardModal";
import { WalletConnectButton } from "@/components/wallet/WalletConnectButton";
import { BASE_CHAIN_ID, SWEEP_CHAINS, getSweepChain } from "@/config/sweepChainConfig";
import { useSweepChainSwitch } from "@/hooks/useSweepChainSwitch";
import { type WalletRpcRequest } from "@/lib/dustsweep-wallet-rpc";
import { getReferralBaseUrl } from "@/lib/referrals";
import { detectWalletTraits } from "@/lib/walletTx";
import {
  buildStudioDeploymentSummary,
  DEFAULT_STUDIO_FORM,
  deployStudioContract,
  getModuleSpec,
  getNativeCurrencySymbol,
  STUDIO_MODULES,
  STUDIO_THEMES,
  type StudioFormState,
  type StudioModuleType,
  type StudioThemeKey,
} from "@/lib/studio/config";

type ShowcaseRow = {
  id?: number;
  chain_id: number;
  contract_address: string;
  tx_hash: string;
  creator_address: string;
  module_type: StudioModuleType;
  title: string;
  subtitle: string;
  theme: StudioThemeKey;
  interaction_count?: number;
  created_at?: string;
};

type DeployedLaunch = {
  chainId: number;
  chainLabel: string;
  explorerUrl: string;
  contractAddress: Address;
  creatorAddress: Address;
  txHash: Hex;
  moduleType: StudioModuleType;
  title: string;
  subtitle: string;
  theme: StudioThemeKey;
  statLabel: string;
  statValue: string;
  mode: "create2" | "create";
  tokenSymbol?: string;
  tokenDecimals?: number;
};

function shortAddr(addr: string) {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function ModuleIcon({ id, className = "h-5 w-5" }: { id: StudioModuleType; className?: string }) {
  if (id === "guestbook") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z" />
        <path d="M8.5 8h7M8.5 12h5" />
      </svg>
    );
  }
  if (id === "edition") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
        <circle cx="12" cy="10.5" r="3.2" />
        <path d="M7.5 17h9" />
      </svg>
    );
  }
  if (id === "tipjar") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 4h8l1.2 4H6.8L8 4Z" />
        <rect x="5" y="8" width="14" height="12" rx="3" />
        <path d="M12 11.5v5M10 13.5c0-.8.9-1.3 2-1.3s2 .5 2 1.3-.9 1.3-2 1.3-2 .5-2 1.3.9 1.2 2 1.2 2-.4 2-1.2" />
      </svg>
    );
  }
  if (id === "token") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="5" />
        <path d="M12 9.5v5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 10h8M8 14h5" />
    </svg>
  );
}

const DEPLOY_STAGES: Array<{ key: "encoding" | "signing" | "confirming" | "indexing"; label: string }> = [
  { key: "encoding", label: "Encoding bytecode" },
  { key: "signing", label: "Confirm in wallet" },
  { key: "confirming", label: "Confirming onchain" },
  { key: "indexing", label: "Publishing live app" },
];

type StudioPreset = { label: string; patch: Partial<StudioFormState> };

const STUDIO_PRESETS: Record<StudioModuleType, StudioPreset[]> = {
  guestbook: [
    {
      label: "Base GM Wall",
      patch: { theme: "cobalt", gbTitle: "Base Builders Guestbook", gbGreeting: "Drop your permanent GM onchain.", gbSignFee: "0" },
    },
    {
      label: "Event Proof Book",
      patch: { theme: "obsidian", gbTitle: "Onchain Meetup Registry", gbGreeting: "Sign to prove you were here live.", gbSignFee: "0" },
    },
    {
      label: "VIP Patron Wall",
      patch: { theme: "forest", gbTitle: "Supporters Hall of Fame", gbGreeting: "Leave your permanent message & support.", gbSignFee: "0.0005" },
    },
  ],
  edition: [
    {
      label: "Free Genesis Drop",
      patch: { theme: "cobalt", edName: "Genesis Studio Print", edSymbol: "GSP", edMaxSupply: "500", edMintPrice: "0", edMaxPerWallet: "5" },
    },
    {
      label: "Collector 100 Print",
      patch: { theme: "obsidian", edName: "Obsidian Series 01", edSymbol: "OBS1", edMaxSupply: "100", edMintPrice: "0.001", edMaxPerWallet: "2" },
    },
    {
      label: "Open Community Seal",
      patch: { theme: "forest", edName: "Onchain Builder Seal", edSymbol: "SEAL", edMaxSupply: "5000", edMintPrice: "0", edMaxPerWallet: "10" },
    },
  ],
  tipjar: [
    {
      label: "Espresso Tip Jar",
      patch: { theme: "terracotta", tipCreatorName: "Buy Me an Onchain Espresso", tipBio: "Direct non-custodial tips with a permanent thank-you wall." },
    },
    {
      label: "OSS Builder Pay Link",
      patch: { theme: "cobalt", tipCreatorName: "Open Source Maintainer Jar", tipBio: "Fuel public goods & Base builder tools straight to my contract." },
    },
  ],
  token: [
    {
      label: "1M Fixed Community Coin",
      patch: { theme: "cobalt", tokenName: "Dust Community Coin", tokenSymbol: "DUSTC", tokenDecimals: 18, tokenSupply: "1000000", tokenMintable: false, tokenBurnable: true },
    },
    {
      label: "1B Meme Supply",
      patch: { theme: "terracotta", tokenName: "Based Paper Token", tokenSymbol: "PAPER", tokenDecimals: 18, tokenSupply: "1000000000", tokenMintable: false, tokenBurnable: true },
    },
    {
      label: "6-Dec Utility Credits",
      patch: { theme: "forest", tokenName: "Studio Credits", tokenSymbol: "CRED", tokenDecimals: 6, tokenSupply: "100000", tokenMintable: true, tokenBurnable: true },
    },
  ],
  poll: [
    {
      label: "Next Feature Vote",
      patch: { theme: "cobalt", pollQuestion: "Which tool should DustSwap ship next?", pollOptions: ["Onchain Portfolio Flex Card", "Gasless Claim Drop", "Multi-Chain Token Locker"], pollDurationDays: 7 },
    },
    {
      label: "Quick Yes / No Signal",
      patch: { theme: "obsidian", pollQuestion: "Should we launch weekly Base Builder seasons?", pollOptions: ["Yes — ship it", "No — focus on core sweep"], pollDurationDays: 3 },
    },
  ],
};

export function OnchainStudioClient() {
  const { address: connectedAddress, isConnected, connector } = useAccount();
  const [chainId, setChainId] = useState<number>(BASE_CHAIN_ID);
  const { data: walletClient } = useWalletClient({ chainId });
  const publicClient = usePublicClient({ chainId });
  const { isOnChain, isSwitching, switchToSweepChain } = useSweepChainSwitch(chainId);

  const sweepChain = useMemo(() => getSweepChain(chainId), [chainId]);
  const nativeSym = getNativeCurrencySymbol(chainId);

  const [activeModule, setActiveModule] = useState<StudioModuleType>("guestbook");
  const [studioTab, setStudioTab] = useState<"contracts" | "publish">("contracts");
  const [publishSeed, setPublishSeed] = useState<DeploySeedContract | null>(null);
  const [form, setForm] = useState<StudioFormState>(DEFAULT_STUDIO_FORM);

  // Honor deep links like /studio?tab=publish&chainId=8453&address=0x...&module=guestbook
  useEffect(() => {
    if (typeof window === "undefined") return;
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("tab") === "publish") {
      setStudioTab("publish");
      const addr = qs.get("address") || "";
      const mod = (qs.get("module") || "guestbook") as StudioModuleType;
      const cid = Number(qs.get("chainId") || BASE_CHAIN_ID);
      if (addr && isAddress(addr)) {
        setPublishSeed({
          chainId: Number.isFinite(cid) ? cid : BASE_CHAIN_ID,
          contractAddress: getAddress(addr),
          moduleType: STUDIO_MODULES.some((m) => m.id === mod) ? mod : "guestbook",
        });
      }
    }
  }, []);

  const [deploying, setDeploying] = useState(false);
  const [deployStage, setDeployStage] = useState<"encoding" | "signing" | "confirming" | "indexing" | null>(null);
  const [deployError, setDeployError] = useState<string | null>(null);
  const [launch, setLaunch] = useState<DeployedLaunch | null>(null);
  const [shareOpen, setShareOpen] = useState(false);

  // Community Showcase state + unfiltered creator contracts for Mini App Publisher
  const [showcase, setShowcase] = useState<ShowcaseRow[]>([]);
  const [myContracts, setMyContracts] = useState<ShowcaseRow[]>([]);
  const [showcaseLoading, setShowcaseLoading] = useState(false);
  const [showcaseFilter, setShowcaseFilter] = useState<"all" | StudioModuleType>("all");
  const [onlyMine, setOnlyMine] = useState(false);
  const [watchTokenNote, setWatchTokenNote] = useState<string | null>(null);
  const showcaseReqIdRef = useRef(0);

  const activeSpec = useMemo(() => getModuleSpec(activeModule), [activeModule]);

  const loadShowcase = useCallback(async () => {
    const reqId = ++showcaseReqIdRef.current;
    setShowcaseLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "24" });
      if (showcaseFilter !== "all") qs.set("module", showcaseFilter);
      if (onlyMine && connectedAddress) qs.set("creator", connectedAddress);
      const resp = await fetch(`/api/studio/deployments?${qs.toString()}`, { cache: "no-store" });
      const data = (await resp.json()) as { success?: boolean; deployments?: ShowcaseRow[] };
      if (reqId === showcaseReqIdRef.current && data.success && Array.isArray(data.deployments)) {
        setShowcase(data.deployments);
      }
    } catch {
      // Non-fatal.
    } finally {
      if (reqId === showcaseReqIdRef.current) {
        setShowcaseLoading(false);
      }
    }
  }, [showcaseFilter, onlyMine, connectedAddress]);

  useEffect(() => {
    void loadShowcase();
  }, [loadShowcase]);

  useEffect(() => {
    if (!connectedAddress) {
      setMyContracts([]);
      return;
    }
    let cancelled = false;
    void fetch(`/api/studio/deployments?creator=${encodeURIComponent(connectedAddress)}&limit=20`, {
      cache: "no-store",
    })
      .then((r) => r.json() as Promise<{ success?: boolean; deployments?: ShowcaseRow[] }>)
      .then((data) => {
        if (!cancelled && data.success && Array.isArray(data.deployments)) {
          setMyContracts(data.deployments);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [connectedAddress, launch]);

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

  const walletTraits = useMemo(() => detectWalletTraits(connector), [connector]);

  const handleDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectedAddress || deploying) return;

    setDeploying(true);
    setDeployError(null);
    setWatchTokenNote(null);
    setDeployStage("encoding");

    try {
      if (!isOnChain) {
        const switched = await switchToSweepChain();
        if (!switched) {
          throw new Error(`Please switch your wallet to ${sweepChain.label} to deploy.`);
        }
      }

      const summary = buildStudioDeploymentSummary(activeModule, form, chainId);
      const walletRequest = await getWalletRequest();
      const checksumCreator = getAddress(connectedAddress);

      const result = await deployStudioContract({
        moduleType: activeModule,
        form,
        chainId,
        account: checksumCreator,
        walletClient,
        publicClient,
        walletRequest,
        preferCreate2SmartWallet: walletTraits.isSmartWallet,
        isCoinbaseSmartWallet: walletTraits.isCoinbaseSmartWallet,
        onStage: (st) => setDeployStage(st),
      });

      setDeployStage("indexing");
      const deployPayload = JSON.stringify({
        chainId,
        contractAddress: result.contractAddress,
        txHash: result.txHash,
        creatorAddress: checksumCreator,
        moduleType: activeModule,
        title: summary.title,
        subtitle: summary.subtitle,
        theme: form.theme,
        metadata: summary.metadata,
      });
      // Retry indexing once after brief delay if Railway RPC lags newly mined block
      for (let idxAttempt = 0; idxAttempt < 2; idxAttempt++) {
        try {
          const idxResp = await fetch("/api/studio/deployments", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: deployPayload,
          });
          if (idxResp.ok) break;
        } catch {
          // Retry once
        }
        if (idxAttempt === 0) await new Promise((r) => window.setTimeout(r, 1200));
      }

      const deployedLaunch: DeployedLaunch = {
        chainId,
        chainLabel: sweepChain.label,
        explorerUrl: sweepChain.explorerUrl,
        contractAddress: result.contractAddress,
        creatorAddress: checksumCreator,
        txHash: result.txHash,
        moduleType: activeModule,
        title: summary.title,
        subtitle: summary.subtitle,
        theme: form.theme,
        statLabel: summary.statLabel,
        statValue: summary.statValue,
        mode: result.mode,
        tokenSymbol: activeModule === "token" ? (form.tokenSymbol.trim() || "STUDIO").toUpperCase() : undefined,
        tokenDecimals: activeModule === "token" ? form.tokenDecimals : undefined,
      };
      setLaunch(deployedLaunch);
      setShareOpen(true);
      void loadShowcase();
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : "Contract deployment failed.");
    } finally {
      setDeploying(false);
      setDeployStage(null);
    }
  };

  const handleAddTokenToWallet = async () => {
    if (!launch || launch.moduleType !== "token") return;
    try {
      if (walletClient && typeof walletClient.watchAsset === "function") {
        await walletClient.watchAsset({
          type: "ERC20",
          options: {
            address: launch.contractAddress,
            symbol: launch.tokenSymbol || "TOKEN",
            decimals: launch.tokenDecimals || 18,
          },
        });
        setWatchTokenNote(`Added $${launch.tokenSymbol} to wallet`);
        window.setTimeout(() => setWatchTokenNote(null), 2600);
        return;
      }
      const req = await getWalletRequest();
      if (!req) return;
      await req({
        method: "wallet_watchAsset",
        params: {
          type: "ERC20",
          options: {
            address: launch.contractAddress,
            symbol: launch.tokenSymbol || "TOKEN",
            decimals: launch.tokenDecimals || 18,
          },
        } as unknown as unknown[],
      });
      setWatchTokenNote(`Added $${launch.tokenSymbol} to wallet`);
      window.setTimeout(() => setWatchTokenNote(null), 2600);
    } catch {
      // Wallet declined or doesn't support wallet_watchAsset.
    }
  };

  const updatePollOption = (idx: number, val: string) => {
    setForm((prev) => {
      const next = [...prev.pollOptions];
      next[idx] = val;
      return { ...prev, pollOptions: next };
    });
  };

  const addPollOption = () => {
    setForm((prev) =>
      prev.pollOptions.length < 4
        ? { ...prev, pollOptions: [...prev.pollOptions, `Option ${prev.pollOptions.length + 1}`] }
        : prev,
    );
  };

  const removePollOption = (idx: number) => {
    setForm((prev) =>
      prev.pollOptions.length > 2
        ? { ...prev, pollOptions: prev.pollOptions.filter((_, i) => i !== idx) }
        : prev,
    );
  };

  // Share Card URL & OG PNG parameters for the deployed contract
  const shareConfig = useMemo(() => {
    if (!launch) return null;
    const origin = getReferralBaseUrl();
    const livePath = `/studio/app/${launch.chainId}/${launch.contractAddress}`;
    const shareUrl = `${origin}${livePath}`;
    const qs = new URLSearchParams({
      module: launch.moduleType,
      title: launch.title,
      subtitle: launch.subtitle,
      chain: launch.chainLabel,
      address: launch.contractAddress,
      creator: launch.creatorAddress || connectedAddress || "",
      s1l: launch.statLabel,
      s1v: launch.statValue,
      theme: launch.theme,
    });
    const ogImagePath = `/api/og/studio.png?${qs.toString()}`;
    const verb =
      launch.moduleType === "guestbook"
        ? "Sign my onchain Guestbook"
        : launch.moduleType === "edition"
          ? "Mint my 100% Onchain SVG Edition"
          : launch.moduleType === "tipjar"
            ? "Check out my onchain Tip Jar"
            : launch.moduleType === "poll"
              ? "Vote live onchain in my Poll"
              : `Just deployed $${launch.tokenSymbol} on ${launch.chainLabel}`;
    const tweetText = `${verb} — "${launch.title}" deployed on ${launch.chainLabel} via DustSwap Onchain Studio:`;
    return { shareUrl, ogImagePath, tweetText, livePath };
  }, [launch, connectedAddress]);

  const stageIndex = deployStage ? DEPLOY_STAGES.findIndex((s) => s.key === deployStage) : -1;

  return (
    <div className="mx-auto w-full max-w-[1160px] px-4 py-6 sm:px-6 sm:py-8">
      {/* Studio Editorial Hero — overflow-hidden kept ONLY on background layer so SweepNetworkSelect dropdown never clips! */}
      <section className="ds-card-rise relative z-20 rounded-[26px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] shadow-[var(--ds-shadow-soft)]">
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[26px]">
          <div className="h-1.5 w-full bg-gradient-to-r from-[#1B4BFF] to-[#4F7BFF]" />
          <div className="ds-editorial-grid absolute inset-0 opacity-[0.22]" />
        </div>

        <div className="relative flex flex-col justify-between gap-5 p-5 sm:p-7 lg:flex-row lg:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BFD0FF] bg-[var(--ds-bg-soft)] px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--ds-accent)] dark:border-[#2A428A]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--ds-accent)]" />
                Onchain Studio
              </span>
              <span className="inline-flex items-center rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] px-3 py-1 font-mono text-[11px] text-[var(--ds-text-secondary)]">
                5 Live Apps · 7 Chains
              </span>
              <span className="inline-flex items-center rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-2.5 py-1 font-mono text-[11px] text-[var(--ds-text-muted)]">
                Audited Solidity
              </span>
            </div>

            <h1 className="editorial-heading mt-3 text-[34px] font-semibold leading-[1.06] tracking-tight text-[var(--ds-text-primary)] sm:text-[46px]">
              Ship live onchain apps in one click.
            </h1>
            <p className="mt-2.5 max-w-[620px] text-[14px] leading-relaxed text-[var(--ds-text-secondary)] sm:text-[15px]">
              Deploy 5 audited smart-contract apps across 7 chains, or publish a standard Base web app with custom links, icons, and base.dev verification.
            </p>

            {/* Primary Studio Workspace Switcher */}
            <div className="mt-4 flex w-full flex-col gap-1 rounded-[18px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] p-1 sm:inline-flex sm:w-auto sm:flex-row sm:items-center sm:rounded-full">
              <button
                type="button"
                onClick={() => setStudioTab("contracts")}
                className={`inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-[14px] px-4 py-1.5 text-[12.5px] font-semibold sm:min-h-[36px] sm:w-auto sm:rounded-full ${
                  studioTab === "contracts"
                    ? "bg-[var(--ds-bg-elevated)] text-[var(--ds-text-primary)] shadow-sm ring-1 ring-[var(--ds-border-soft)]"
                    : "text-[var(--ds-text-secondary)] hover:text-[var(--ds-text-primary)]"
                }`}
              >
                <span>1. Deploy Contract</span>
              </button>
              <button
                type="button"
                onClick={() => setStudioTab("publish")}
                className={`inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-[14px] px-4 py-1.5 text-[12.5px] font-semibold sm:min-h-[36px] sm:w-auto sm:rounded-full ${
                  studioTab === "publish"
                    ? "bg-[var(--ds-accent)] text-white shadow-sm"
                    : "text-[var(--ds-text-secondary)] hover:text-[var(--ds-text-primary)]"
                }`}
              >
                <span>2. Publish Web App</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
                    studioTab === "publish"
                      ? "bg-white/20 text-white"
                      : "bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                  }`}
                >
                  Base.dev
                </span>
              </button>
            </div>
          </div>

          {studioTab === "contracts" && (
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
              Target Deployment Network
            </span>
            <SweepNetworkSelect
              chains={SWEEP_CHAINS}
              chainId={chainId}
              onChainChange={(nextId) => setChainId(nextId)}
              disabled={deploying}
            />
          </div>
          )}
        </div>
      </section>

      {studioTab === "publish" ? (
        <MiniAppPublisherClient
          initialContract={publishSeed}
          knownContracts={myContracts.map((row) => ({
            chainId: row.chain_id,
            contractAddress: row.contract_address,
            moduleType: row.module_type,
            title: row.title,
            subtitle: row.subtitle,
            theme: row.theme,
          }))}
        />
      ) : (
        <>

      {/* 5-Module Tactile Studio Picker */}
      <section aria-label="Choose Studio module" className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {STUDIO_MODULES.map((mod, idx) => {
          const active = mod.id === activeModule;
          return (
            <button
              key={mod.id}
              type="button"
              onClick={() => {
                setActiveModule(mod.id);
                setDeployError(null);
              }}
              style={{ animationDelay: `${idx * 35}ms` }}
              className={`ds-card-rise group flex flex-col justify-between rounded-[20px] border p-4 text-left transition-all duration-150 ${
                active
                  ? "border-[var(--ds-accent)] bg-[var(--ds-bg-elevated)] shadow-[0_3px_0_var(--ds-accent)]"
                  : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)]/85 hover:-translate-y-[1px] hover:border-[var(--ds-border-strong)]"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-colors ${
                      active
                        ? "border-[var(--ds-accent)] bg-[var(--ds-accent)] text-white"
                        : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] text-[var(--ds-text-secondary)] group-hover:text-[var(--ds-text-primary)]"
                    }`}
                  >
                    <ModuleIcon id={mod.id} />
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                      active
                        ? "bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                        : "bg-[var(--ds-bg-muted)] text-[var(--ds-text-muted)]"
                    }`}
                  >
                    {mod.badge}
                  </span>
                </div>
                <div className="mt-3 text-[14px] font-semibold text-[var(--ds-text-primary)]">
                  {mod.shortLabel}
                </div>
                <p className="mt-1 text-[12px] leading-snug text-[var(--ds-text-secondary)]">
                  {mod.tagline}
                </p>
              </div>
            </button>
          );
        })}
      </section>

      {/* Post-Deploy Launch Celebration Banner */}
      {launch && shareConfig && (
        <section className="ds-badge-pop mt-5 rounded-[24px] border border-[#157347]/45 bg-[var(--ds-success-bg)] p-5">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div>
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-success-text)]">
                Live Onchain · {launch.chainLabel} · {launch.mode === "create2" ? "Smart Wallet CREATE2" : "EOA CREATE"}
              </div>
              <h2 className="editorial-heading mt-1 text-[26px] font-semibold text-[var(--ds-text-primary)]">
                {launch.title} is live!
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[12px] text-[var(--ds-text-secondary)]">
                <span>Contract: {shortAddr(launch.contractAddress)}</span>
                <a
                  href={`${launch.explorerUrl}/address/${launch.contractAddress}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline min-h-0 min-w-0 underline decoration-dotted hover:text-[var(--ds-accent)]"
                >
                  Explorer ↗
                </a>
                <a
                  href={`${launch.explorerUrl}/tx/${launch.txHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline min-h-0 min-w-0 underline decoration-dotted hover:text-[var(--ds-accent)]"
                >
                  Deploy Tx ↗
                </a>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href={shareConfig.livePath}
                className="inline-flex min-h-[44px] items-center justify-center rounded-[14px] bg-[var(--ds-accent)] px-5 py-2.5 text-[13px] font-semibold text-white shadow-[0_2px_0_var(--ds-indigo-deep)] transition-transform hover:-translate-y-[1px]"
              >
                Open Live App →
              </Link>
              <button
                type="button"
                onClick={() => {
                  setPublishSeed({
                    chainId: launch.chainId,
                    contractAddress: launch.contractAddress,
                    moduleType: launch.moduleType,
                    title: launch.title,
                    subtitle: launch.subtitle,
                    theme: launch.theme,
                  });
                  setStudioTab("publish");
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-[14px] border border-[var(--ds-accent)] bg-[var(--ds-bg-soft)] px-4 py-2.5 text-[13px] font-semibold text-[var(--ds-accent)] hover:bg-[var(--ds-accent)] hover:text-white"
              >
                Connect Domain &amp; Base.dev →
              </button>
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] bg-[#161513] px-5 py-2.5 text-[13px] font-semibold text-[#FCFBF8] shadow-[0_2px_0_#000000] dark:bg-[#F4EFE6] dark:text-[#12110F]"
              >
                Share Launch Card on X
              </button>
              {launch.moduleType === "token" && (
                <button
                  type="button"
                  onClick={() => void handleAddTokenToWallet()}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[14px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] px-4 py-2.5 text-[13px] font-semibold text-[var(--ds-text-primary)]"
                >
                  {watchTokenNote || `+ Add $${launch.tokenSymbol} to Wallet`}
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Split-Pane Studio Workbench: Left Config Form | Right Live Preview & Deploy Spec */}
      <section className="mt-5 grid gap-5 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        <form
          onSubmit={(e) => void handleDeploy(e)}
          className="rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-5 shadow-[var(--ds-shadow-card)] sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ds-border-soft)] pb-4">
            <div>
              <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-accent)]">
                Configure Contract · {activeSpec.contractName}.sol
              </div>
              <h2 className="editorial-heading mt-0.5 text-[26px] font-semibold text-[var(--ds-text-primary)]">
                {activeSpec.label}
              </h2>
            </div>
            <span className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1 font-mono text-[11px] text-[var(--ds-text-secondary)]">
              100% You-Owned
            </span>
          </div>

          {/* Quick Starter Templates */}
          <div className="mt-4">
            <div className="mb-2 font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
              Templates
            </div>
            <div className="flex flex-wrap gap-2">
              {STUDIO_PRESETS[activeModule].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const patch = { ...preset.patch };
                    if (chainId === 5042) {
                      if (patch.gbSignFee && Number(patch.gbSignFee) > 0) patch.gbSignFee = "1";
                      if (patch.edMintPrice && Number(patch.edMintPrice) > 0) patch.edMintPrice = "2";
                    }
                    setForm((p) => ({ ...p, ...patch }));
                  }}
                  className="inline-flex min-h-[34px] items-center rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1 text-[12px] font-semibold text-[var(--ds-text-secondary)] transition-colors hover:border-[var(--ds-accent)] hover:bg-[var(--ds-bg-soft)] hover:text-[var(--ds-accent)]"
                >
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Theme Palette Selector */}
          <div className="mt-4">
            <div className="mb-2 font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
              Theme
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(STUDIO_THEMES) as StudioThemeKey[]).map((key) => {
                const t = STUDIO_THEMES[key];
                const selected = form.theme === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, theme: key }))}
                    className={`flex items-center gap-2 rounded-[12px] border px-3 py-2 text-left text-[12px] font-semibold transition-all ${
                      selected
                        ? "border-[var(--ds-accent)] bg-[var(--ds-bg-soft)] text-[var(--ds-text-primary)]"
                        : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-secondary)] hover:border-[var(--ds-border-strong)]"
                    }`}
                  >
                    <span
                      className="h-4 w-4 shrink-0 rounded-full border"
                      style={{ backgroundColor: t.accent, borderColor: t.border }}
                    />
                    <span className="truncate">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Module-Specific Inputs */}
          <div className="mt-5 space-y-4">
            {activeModule === "guestbook" && (
              <>
                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                    Guestbook Title
                  </label>
                  <input
                    type="text"
                    maxLength={70}
                    required
                    value={form.gbTitle}
                    onChange={(e) => setForm((p) => ({ ...p, gbTitle: e.target.value }))}
                    className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                    Greeting Prompt
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={form.gbGreeting}
                    onChange={(e) => setForm((p) => ({ ...p, gbGreeting: e.target.value }))}
                    className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                      Optional Minimum Sign Fee ({nativeSym})
                    </label>
                    <div className="flex items-center gap-1.5">
                      {(chainId === 5042 ? ["0", "0.5", "2"] : ["0", "0.0005", "0.002"]).map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, gbSignFee: val }))}
                          className={`min-h-0 min-w-0 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                            form.gbSignFee === val
                              ? "border-[var(--ds-accent)] bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                              : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-muted)]"
                          }`}
                        >
                          {val === "0" ? "Free" : `${val} ${nativeSym}`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.gbSignFee}
                    onChange={(e) => setForm((p) => ({ ...p, gbSignFee: e.target.value }))}
                    placeholder="0"
                    className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 font-mono text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>
              </>
            )}

            {activeModule === "tipjar" && (
              <>
                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                    Creator / Project Display Name
                  </label>
                  <input
                    type="text"
                    maxLength={70}
                    required
                    value={form.tipCreatorName}
                    onChange={(e) => setForm((p) => ({ ...p, tipCreatorName: e.target.value }))}
                    className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                    Bio / Thank-You Note
                  </label>
                  <textarea
                    rows={3}
                    maxLength={180}
                    value={form.tipBio}
                    onChange={(e) => setForm((p) => ({ ...p, tipBio: e.target.value }))}
                    className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>
              </>
            )}

            {activeModule === "token" && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                      Token Name
                    </label>
                    <input
                      type="text"
                      maxLength={48}
                      required
                      value={form.tokenName}
                      onChange={(e) => setForm((p) => ({ ...p, tokenName: e.target.value }))}
                      className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                      Ticker Symbol
                    </label>
                    <input
                      type="text"
                      maxLength={12}
                      required
                      value={form.tokenSymbol}
                      onChange={(e) => setForm((p) => ({ ...p, tokenSymbol: e.target.value.toUpperCase() }))}
                      className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 font-mono text-[14px] uppercase text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                      Initial Supply (whole tokens)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={form.tokenSupply}
                      onChange={(e) => setForm((p) => ({ ...p, tokenSupply: e.target.value.replace(/[^0-9]/g, "") }))}
                      className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 font-mono text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                      Decimals
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {([18, 6] as const).map((dec) => (
                        <button
                          key={dec}
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, tokenDecimals: dec }))}
                          className={`min-h-[44px] rounded-[12px] border font-mono text-[13px] font-semibold ${
                            form.tokenDecimals === dec
                              ? "border-[var(--ds-accent)] bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                              : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-secondary)]"
                          }`}
                        >
                          {dec} dec
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center justify-between rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-3">
                    <div>
                      <div className="text-[13px] font-semibold text-[var(--ds-text-primary)]">Burnable</div>
                      <div className="text-[11px] text-[var(--ds-text-muted)]">Holders can burn tokens</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={form.tokenBurnable}
                      onChange={(e) => setForm((p) => ({ ...p, tokenBurnable: e.target.checked }))}
                      className="h-4 w-4 accent-[#1B4BFF]"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-3">
                    <div>
                      <div className="text-[13px] font-semibold text-[var(--ds-text-primary)]">Owner Mintable</div>
                      <div className="text-[11px] text-[var(--ds-text-muted)]">Permanently lockable anytime</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={form.tokenMintable}
                      onChange={(e) => setForm((p) => ({ ...p, tokenMintable: e.target.checked }))}
                      className="h-4 w-4 accent-[#1B4BFF]"
                    />
                  </label>
                </div>
              </>
            )}

            {activeModule === "edition" && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                      Edition Title
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      required
                      value={form.edName}
                      onChange={(e) => setForm((p) => ({ ...p, edName: e.target.value }))}
                      className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                      Collection Symbol
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      required
                      value={form.edSymbol}
                      onChange={(e) => setForm((p) => ({ ...p, edSymbol: e.target.value.toUpperCase() }))}
                      className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 font-mono text-[14px] uppercase text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                    Edition Description (plain text — quotes &amp; XML symbols stripped for safe onchain SVG)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={form.edDescription}
                    onChange={(e) => setForm((p) => ({ ...p, edDescription: e.target.value }))}
                    className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                      Max Supply
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={form.edMaxSupply}
                      onChange={(e) => setForm((p) => ({ ...p, edMaxSupply: e.target.value.replace(/[^0-9]/g, "") }))}
                      className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 font-mono text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-1">
                      <label className="text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                        Mint Price ({nativeSym})
                      </label>
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, edMintPrice: "0" }))}
                        className="min-h-0 min-w-0 font-mono text-[10px] font-semibold text-[var(--ds-accent)] hover:underline"
                      >
                        Free
                      </button>
                    </div>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={form.edMintPrice}
                      onChange={(e) => setForm((p) => ({ ...p, edMintPrice: e.target.value }))}
                      className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 font-mono text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                      Max / Wallet
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={form.edMaxPerWallet}
                      onChange={(e) => setForm((p) => ({ ...p, edMaxPerWallet: e.target.value.replace(/[^0-9]/g, "") }))}
                      className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 font-mono text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                    />
                  </div>
                </div>
              </>
            )}

            {activeModule === "poll" && (
              <>
                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                    Poll Question
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    required
                    value={form.pollQuestion}
                    onChange={(e) => setForm((p) => ({ ...p, pollQuestion: e.target.value }))}
                    className="w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                      Choices (2–4 options)
                    </label>
                    {form.pollOptions.length < 4 && (
                      <button
                        type="button"
                        onClick={addPollOption}
                        className="font-mono text-[11px] font-semibold text-[var(--ds-accent)] hover:underline"
                      >
                        + Add Choice
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {form.pollOptions.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          maxLength={64}
                          required
                          value={opt}
                          onChange={(e) => updatePollOption(idx, e.target.value)}
                          placeholder={`Option ${idx + 1}`}
                          className="w-full rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2 text-[13px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                        />
                        {form.pollOptions.length > 2 && (
                          <button
                            type="button"
                            onClick={() => removePollOption(idx)}
                            aria-label={`Remove option ${idx + 1}`}
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--ds-border-soft)] text-[var(--ds-text-muted)] hover:text-[var(--ds-danger-text)]"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                    Voting Duration
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {[1, 3, 7, 30].map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, pollDurationDays: days }))}
                        className={`min-h-[42px] rounded-[12px] border font-mono text-[12px] font-semibold ${
                          form.pollDurationDays === days
                            ? "border-[var(--ds-accent)] bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                            : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-secondary)]"
                        }`}
                      >
                        {days}d
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Animated 4-Stage Deploy Progress Rail */}
          {deploying && (
            <div className="mt-5 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-3.5">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {DEPLOY_STAGES.map((st, idx) => {
                  const done = idx < stageIndex;
                  const active = idx === stageIndex;
                  return (
                    <div
                      key={st.key}
                      className={`rounded-[10px] border px-2.5 py-2 font-mono text-[11px] transition-colors ${
                        done
                          ? "border-[#157347]/40 bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]"
                          : active
                            ? "border-[var(--ds-accent)] bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                            : "border-[var(--ds-border-soft)] text-[var(--ds-text-muted)]"
                      }`}
                    >
                      {done ? "✓ " : active ? "● " : `${idx + 1}. `}
                      {st.label}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {deployError && (
            <div className="mt-4 rounded-[14px] border border-[#F1B4B4] bg-[var(--ds-danger-bg)] px-4 py-3 text-[13px] text-[var(--ds-danger-text)]">
              {deployError}
            </div>
          )}

          {/* Deploy Submit Bar */}
          <div className="mt-6 flex flex-col justify-between gap-3 border-t border-[var(--ds-border-soft)] pt-5 sm:flex-row sm:items-center">
            <div className="text-[12px] text-[var(--ds-text-secondary)]">
              <div className="font-semibold text-[var(--ds-text-primary)]">
                Deploying to {sweepChain.label} · 0% Studio Platform Fee
              </div>
              <div>
                Direct wallet deployment · OpenZeppelin 5.x · 100% You-Owned
              </div>
            </div>

            {!isConnected ? (
              <WalletConnectButton connectLabel="Connect Wallet to Deploy" />
            ) : (
              <button
                type="submit"
                disabled={deploying || isSwitching}
                className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-[14px] bg-[var(--ds-accent)] px-6 py-2.5 text-[14px] font-semibold text-white shadow-[0_2px_0_var(--ds-indigo-deep)] transition-all hover:-translate-y-[1px] hover:bg-[var(--ds-accent-hover)] active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {deploying ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    <span>{isSwitching ? `Switching to ${sweepChain.label}…` : "Deploying…"}</span>
                  </>
                ) : !isOnChain ? (
                  <span>Switch to {sweepChain.label} &amp; Deploy</span>
                ) : (
                  <span>{activeSpec.ctaLabel} on {sweepChain.label}</span>
                )}
              </button>
            )}
          </div>
        </form>

        {/* Right Live Interactive Preview (sticky on desktop) */}
        <div className="space-y-4 lg:sticky lg:top-[92px]">
          <StudioLivePreview
            moduleType={activeModule}
            form={form}
            chainId={chainId}
            chainLabel={sweepChain.label}
            creatorAddress={connectedAddress}
          />
        </div>
      </section>

      {/* Live Community Showcase Feed */}
      <section className="mt-8">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-accent)]">
              Community Showcase
            </div>
            <h2 className="editorial-heading mt-0.5 text-[28px] font-semibold text-[var(--ds-text-primary)]">
              Recently launched onchain apps
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "guestbook", "edition", "tipjar", "token", "poll"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setShowcaseFilter(tab)}
                className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                  showcaseFilter === tab
                    ? "bg-[var(--ds-text-primary)] text-[var(--ds-bg-elevated)]"
                    : "border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] text-[var(--ds-text-secondary)] hover:text-[var(--ds-text-primary)]"
                }`}
              >
                {tab === "all" ? "All" : getModuleSpec(tab).shortLabel}
              </button>
            ))}
            {connectedAddress && (
              <button
                type="button"
                onClick={() => setOnlyMine((v) => !v)}
                className={`rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                  onlyMine
                    ? "border-[var(--ds-accent)] bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                    : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-secondary)]"
                }`}
              >
                My Launches
              </button>
            )}
          </div>
        </div>

        {showcaseLoading ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="ds-shimmer-bar h-[156px] rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)]"
              />
            ))}
          </div>
        ) : showcase.length === 0 ? (
          <div className="mt-4 rounded-[22px] border border-dashed border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)]/60 px-6 py-10 text-center">
            <div className="editorial-heading text-[22px] font-semibold text-[var(--ds-text-primary)]">
              Be the first to publish in this category
            </div>
            <p className="mt-1 text-[13px] text-[var(--ds-text-secondary)]">
              Deploy a Guestbook, SVG Edition, Tip Jar, Token, or Poll above — your verified contract appears here live immediately.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {showcase.map((row, idx) => {
              const modSpec = getModuleSpec(row.module_type);
              const rowChain = getSweepChain(row.chain_id);
              const palette = STUDIO_THEMES[row.theme] || STUDIO_THEMES.cobalt;
              return (
                <Link
                  key={`${row.chain_id}:${row.contract_address}`}
                  href={`/studio/app/${row.chain_id}/${row.contract_address}`}
                  style={{ animationDelay: `${Math.min(idx * 35, 240)}ms` }}
                  className="ds-card-rise group flex flex-col justify-between overflow-hidden rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] shadow-[var(--ds-shadow-card)] transition-all hover:-translate-y-[2px] hover:border-[var(--ds-accent)]"
                >
                  <div className="h-1 w-full" style={{ backgroundColor: palette.accent }} />
                  <div className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          row.theme === "forest"
                            ? "bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]"
                            : row.theme === "terracotta"
                              ? "bg-[#FDECE4] text-[#C2410C] dark:bg-[#C2410C]/20 dark:text-[#FB923C]"
                              : row.theme === "obsidian"
                                ? "bg-[#161513] text-[#F4EFE6] dark:bg-[#4F7BFF]/20 dark:text-[#8FB0FF]"
                                : "bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                        }`}
                      >
                        {modSpec.shortLabel}
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ds-text-muted)]">
                        <SweepNetworkIcon chainId={row.chain_id} className="h-3.5 w-3.5 rounded-full" decorative />
                        {rowChain.label}
                      </span>
                    </div>

                    <h3 className="editorial-heading mt-2.5 truncate text-[21px] font-semibold text-[var(--ds-text-primary)] group-hover:text-[var(--ds-accent)]">
                      {row.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-[12px] text-[var(--ds-text-secondary)]">
                      {row.subtitle || modSpec.tagline}
                    </p>

                    <div className="mt-4 flex items-center justify-between border-t border-[var(--ds-border-soft)] pt-2.5 font-mono text-[11px] text-[var(--ds-text-muted)]">
                      <span>by {shortAddr(row.creator_address)}</span>
                      <span className="text-[var(--ds-accent)]">
                        {row.interaction_count ? `${row.interaction_count} tx · ` : ""}Open →
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
      </>
      )}

      {launch && shareConfig && (
        <ShareXCardModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          eyebrow={`${getModuleSpec(launch.moduleType).shortLabel} Launch Card`}
          heading={`Share "${launch.title}" on X`}
          subline="Your X post automatically shows this 1200×630 PNG card and links directly to your live interactive app."
          ogImagePath={shareConfig.ogImagePath}
          shareUrl={shareConfig.shareUrl}
          defaultTweetText={shareConfig.tweetText}
          downloadFilename={`dustswap-studio-${launch.moduleType}.png`}
        />
      )}
    </div>
  );
}
