"use client";

import { useCallback, useMemo, useState } from "react";
import { getAddress, isAddress, parseEther, stringToHex, type Address } from "viem";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { StudioLiveAppClient } from "@/components/studio/StudioLiveAppClient";
import { useTheme } from "@/components/theme/ThemeProvider";
import { WalletConnectButton } from "@/components/wallet/WalletConnectButton";
import { getSweepChain } from "@/config/sweepChainConfig";
import { useSweepChainSwitch } from "@/hooks/useSweepChainSwitch";
import type { WalletRpcRequest } from "@/lib/dustsweep-wallet-rpc";
import { isUserRejectedRequest } from "@/lib/paymaster";
import {
  getModuleSpec,
  getNativeCurrencySymbol,
  STUDIO_THEMES,
  type StudioModuleType,
} from "@/lib/studio/config";
import {
  resolvePublicAssetUrl,
  STUDIO_APP_CATEGORIES,
  type StudioAppLinkItem,
  type StudioMiniAppRecord,
} from "@/lib/studio/miniAppTypes";
import { sendAttributedTxAndWait } from "@/lib/walletTx";

interface TenantMiniAppShellProps {
  app: StudioMiniAppRecord;
  canonicalOrigin: string;
}

function shortAddr(addr: string) {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function getMonogram(name: string) {
  const words = name
    .trim()
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "DS";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function LinkKindIcon({ kind }: { kind: StudioAppLinkItem["kind"] }) {
  if (kind === "x") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    );
  }
  if (kind === "github") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />
      </svg>
    );
  }
  if (kind === "farcaster") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 7h16M6 7v12M18 7v12M9 19v-6a3 3 0 0 1 6 0v6" />
      </svg>
    );
  }
  if (kind === "telegram" || kind === "discord") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  if (kind === "shop") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
        <path d="M3 6h18M16 10a4 4 0 0 1-8 0" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </svg>
  );
}

export function TenantMiniAppShell({ app, canonicalOrigin }: TenantMiniAppShellProps) {
  const { resolvedTheme, setPreference } = useTheme();
  const isDark = resolvedTheme === "dark";
  const palette = STUDIO_THEMES[app.theme] || STUDIO_THEMES.cobalt;
  const accent = /^#[0-9a-fA-F]{6}$/.test(app.accentColor || "") ? app.accentColor : palette.accent;
  const categoryLabel =
    STUDIO_APP_CATEGORIES.find((c) => c.id === app.primaryCategory)?.label || "Onchain App";

  const iconUrl = resolvePublicAssetUrl(app.iconUrl, canonicalOrigin);
  const heroUrl = resolvePublicAssetUrl(app.heroImageUrl, canonicalOrigin);
  // Creator's own Builder Code is emitted ONLY when paid/unlocked; otherwise DustSwap's code is silently attached onchain.
  const effectiveBuilderMode = app.exclusiveBuilderUnlocked && app.builderCode ? "exclusive" : "platform";

  // Build unified list of attached Studio contracts (primary + up to 3 pinned extra contracts)
  const attachedContracts = useMemo(() => {
    const list: Array<{
      chainId: number;
      contractAddress: Address;
      moduleType: StudioModuleType;
      label: string;
    }> = [];
    if (app.contractAddress && isAddress(app.contractAddress) && app.moduleType) {
      list.push({
        chainId: app.chainId,
        contractAddress: getAddress(app.contractAddress),
        moduleType: app.moduleType,
        label: getModuleSpec(app.moduleType).shortLabel,
      });
    }
    for (const extra of app.extraContracts || []) {
      if (!isAddress(extra.contractAddress)) continue;
      const addr = getAddress(extra.contractAddress);
      if (
        list.some(
          (item) =>
            item.chainId === extra.chainId &&
            item.contractAddress.toLowerCase() === addr.toLowerCase(),
        )
      ) {
        continue;
      }
      list.push({
        chainId: extra.chainId,
        contractAddress: addr,
        moduleType: extra.moduleType,
        label: extra.label || getModuleSpec(extra.moduleType).shortLabel,
      });
    }
    return list;
  }, [app.chainId, app.contractAddress, app.moduleType, app.extraContracts]);

  const [selectedContractIdx, setSelectedContractIdx] = useState(0);
  const activeContract = attachedContracts[selectedContractIdx] || attachedContracts[0] || null;

  // Built-in Builder-Code Quick Tip / Onchain GM widget (works even in 'links' mode with no contract!)
  const tipChainId = app.chainId || 8453;
  const sweepChain = useMemo(() => getSweepChain(tipChainId), [tipChainId]);
  const nativeSym = getNativeCurrencySymbol(tipChainId);
  const { address: connectedAddress, isConnected, connector } = useAccount();
  const { data: walletClient } = useWalletClient({ chainId: tipChainId });
  const publicClient = usePublicClient({ chainId: tipChainId });
  const { isOnChain, switchToSweepChain } = useSweepChainSwitch(tipChainId);

  const [tipAmount, setTipAmount] = useState(tipChainId === 5042 ? "1" : "0.001");
  const [tipNote, setTipNote] = useState("");
  const [tipBusy, setTipBusy] = useState(false);
  const [tipError, setTipError] = useState<string | null>(null);
  const [tipTxHash, setTipTxHash] = useState<string | null>(null);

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

  const tipRecipient =
    app.quickTipRecipient && isAddress(app.quickTipRecipient)
      ? getAddress(app.quickTipRecipient)
      : isAddress(app.ownerAddress)
        ? getAddress(app.ownerAddress)
        : null;

  const handleQuickSupport = async (mode: "gm" | "tip") => {
    if (!connectedAddress || !tipRecipient || tipBusy) return;
    setTipBusy(true);
    setTipError(null);
    setTipTxHash(null);
    try {
      if (!isOnChain) {
        const switched = await switchToSweepChain();
        if (!switched) throw new Error(`Switch your wallet to ${sweepChain.label} first.`);
      }
      const cleanAmount = (tipAmount || "0.001").trim().replace(/,/g, ".");
      if (mode === "tip" && !/^\d+(\.\d{1,18})?$/.test(cleanAmount)) {
        throw new Error(`Enter a valid ${nativeSym} amount (e.g. 0.001).`);
      }
      const valueWei = mode === "gm" ? 0n : parseEther(cleanAmount);
      if (mode === "tip" && valueWei <= 0n) {
        throw new Error("Enter a positive amount to tip.");
      }
      const noteText =
        mode === "gm"
          ? `GM ${app.appName}`
          : tipNote.trim()
            ? `Tip: ${tipNote.trim().slice(0, 120)}`
            : `Tip to ${app.appName}`;
      const data = stringToHex(noteText);
      const walletRequest = await getWalletRequest();
      const { txHash } = await sendAttributedTxAndWait({
        chainId: tipChainId,
        account: getAddress(connectedAddress),
        to: tipRecipient,
        data,
        value: valueWei,
        walletClient,
        walletRequest,
        publicClient,
        builderCode: app.exclusiveBuilderUnlocked ? app.builderCode : null,
        builderCodeMode: effectiveBuilderMode,
      });
      setTipTxHash(txHash);
      setTipNote("");
    } catch (err) {
      if (isUserRejectedRequest(err)) {
        setTipError("Transaction cancelled in wallet.");
      } else {
        setTipError(err instanceof Error ? err.message : "Transaction failed.");
      }
    } finally {
      setTipBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--ds-bg-app)] text-[var(--ds-text-primary)]">
      {/* Focused Standalone Mini App Top Bar */}
      <header className="sticky top-0 z-40 border-b border-[var(--ds-border-soft)] bg-[#F4EFE6]/95 backdrop-blur-md dark:bg-[#12110F]/95">
        <div className="mx-auto flex h-16 w-full max-w-[820px] items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {iconUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={iconUrl}
                alt={app.appName}
                className="h-9 w-9 shrink-0 rounded-[11px] border border-[var(--ds-border-soft)] object-cover"
              />
            ) : (
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] font-editorial text-[15px] font-bold text-white"
                style={{ backgroundColor: accent }}
              >
                {getMonogram(app.appName)}
              </span>
            )}
            <div className="min-w-0">
              <div className="truncate text-[15px] font-bold leading-tight text-[var(--ds-text-primary)]">
                {app.appName}
              </div>
              <div className="truncate font-mono text-[10.5px] uppercase tracking-wider text-[var(--ds-text-muted)]">
                {categoryLabel}
                {app.baseAppId ? " · Verified" : ""}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setPreference(isDark ? "light" : "dark")}
              aria-label="Toggle theme"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] text-[var(--ds-text-secondary)] transition-colors hover:border-[var(--ds-border-strong)] hover:text-[var(--ds-text-primary)]"
            >
              {isDark ? (
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
            <WalletConnectButton showDisconnect connectLabel="Connect" />
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[820px] px-4 pb-16 pt-6">
        {/* Creator Identity & Optional Hero Banner */}
        <section className="overflow-hidden rounded-[26px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] shadow-[var(--ds-shadow-card)]">
          <div className="h-[4px]" style={{ backgroundColor: accent }} />
          {heroUrl && (
            <div className="relative aspect-[1200/630] w-full overflow-hidden border-b border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={heroUrl}
                alt={app.appName}
                className="h-full w-full object-cover"
              />
            </div>
          )}

          <div className="p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-white"
                    style={{ backgroundColor: accent }}
                  >
                    {categoryLabel}
                  </span>
                  {app.tagline && (
                    <span className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                      {app.tagline}
                    </span>
                  )}
                </div>
                <h1 className="editorial-heading mt-2 text-[32px] font-semibold leading-[1.08] text-[var(--ds-text-primary)] sm:text-[38px]">
                  {app.appName}
                </h1>
                {(app.description || app.subtitle) && (
                  <p className="mt-2 max-w-[64ch] text-[14.5px] leading-relaxed text-[var(--ds-text-secondary)]">
                    {app.description || app.subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--ds-text-muted)]">
              <span className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1">
                Creator: {shortAddr(app.ownerAddress)}
              </span>
              {app.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-2.5 py-1"
                >
                  #{tag}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Custom Links Deck (Creator Hub / Links / Optional on Contract Apps) */}
        {app.links.length > 0 && (
          <section className="mt-5 rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-5 shadow-[var(--ds-shadow-card)]">
            <div className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-text-muted)]">
              Links &amp; Resources
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {app.links.map((link, idx) => (
                <a
                  key={`${link.url}-${idx}`}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between gap-3 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-4 py-3 transition-all hover:-translate-y-[1px] hover:border-[var(--ds-accent)] hover:bg-[var(--ds-bg-soft)]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] text-[var(--ds-text-secondary)] transition-colors group-hover:text-[var(--ds-accent)]"
                    >
                      <LinkKindIcon kind={link.kind} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-semibold text-[var(--ds-text-primary)]">
                        {link.label}
                      </span>
                      <span className="block truncate font-mono text-[11px] text-[var(--ds-text-muted)]">
                        {link.url.replace(/^https?:\/\//, "")}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[13px] text-[var(--ds-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--ds-accent)]">
                    ↗
                  </span>
                </a>
              ))}
            </div>
          </section>
        )}

        {/* Attached Onchain Studio Contracts (Interactive Mini-Apps with Creator Builder Code) */}
        {activeContract && (
          <section className="mt-5">
            {attachedContracts.length > 1 && (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {attachedContracts.map((c, idx) => {
                  const active = idx === selectedContractIdx;
                  return (
                    <button
                      key={`${c.chainId}:${c.contractAddress}`}
                      type="button"
                      onClick={() => setSelectedContractIdx(idx)}
                      className={`inline-flex min-h-[38px] items-center gap-2 rounded-full border px-4 py-1.5 text-[12.5px] font-semibold transition-all ${
                        active
                          ? "border-[var(--ds-accent)] bg-[var(--ds-accent)] text-white"
                          : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] text-[var(--ds-text-secondary)] hover:border-[var(--ds-border-strong)]"
                      }`}
                    >
                      <span>{c.label}</span>
                      <span className="font-mono text-[10.5px] opacity-80">
                        {shortAddr(c.contractAddress)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <StudioLiveAppClient
              key={`${activeContract.chainId}:${activeContract.contractAddress}`}
              chainId={activeContract.chainId}
              contractAddress={activeContract.contractAddress}
              initialDeployment={{
                chain_id: activeContract.chainId,
                contract_address: activeContract.contractAddress,
                creator_address: app.ownerAddress,
                module_type: activeContract.moduleType,
                title: app.appName,
                subtitle: app.subtitle || app.description,
                theme: app.theme,
              }}
              creatorBuilderCode={app.exclusiveBuilderUnlocked ? app.builderCode : null}
              builderCodeMode={effectiveBuilderMode}
              standaloneMode
            />
          </section>
        )}

        {/* Built-in Direct Onchain GM & Tip Box (for Links & Hub modes) */}
        {app.quickTipEnabled && tipRecipient && app.appMode !== "contract" && (
          <section className="mt-5 rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-5 shadow-[var(--ds-shadow-card)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-accent)]">
                  Direct Onchain Action · {sweepChain.label}
                </div>
                <h2 className="editorial-heading mt-0.5 text-[24px] font-semibold text-[var(--ds-text-primary)]">
                  Say GM or Tip {app.appName}
                </h2>
              </div>
              <span className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1 font-mono text-[11px] text-[var(--ds-text-secondary)]">
                To {shortAddr(tipRecipient)}
              </span>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-[160px_1fr]">
              <div>
                <label className="mb-1 block font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
                  Amount ({nativeSym})
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={tipAmount}
                  onChange={(e) => setTipAmount(e.target.value)}
                  className="w-full rounded-[13px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-2.5 font-mono text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
                  Onchain Note (Optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  placeholder="Love what you're building on Base!"
                  value={tipNote}
                  onChange={(e) => setTipNote(e.target.value)}
                  className="w-full rounded-[13px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {(tipChainId === 5042 ? ["1", "5", "10"] : ["0.0005", "0.002", "0.005"]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTipAmount(preset)}
                  className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1 font-mono text-[11.5px] font-semibold text-[var(--ds-text-secondary)] hover:border-[var(--ds-accent)] hover:text-[var(--ds-accent)]"
                >
                  {preset} {nativeSym}
                </button>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              {!isConnected ? (
                <WalletConnectButton connectLabel="Connect Wallet to Interact" />
              ) : (
                <>
                  <button
                    type="button"
                    disabled={tipBusy}
                    onClick={() => void handleQuickSupport("tip")}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-[14px] px-5 py-2.5 text-[13.5px] font-semibold text-white transition-transform hover:-translate-y-[1px] disabled:opacity-60"
                    style={{ backgroundColor: accent }}
                  >
                    {tipBusy ? "Confirm in wallet…" : `Send ${tipAmount || "0.001"} ${nativeSym} Tip`}
                  </button>
                  <button
                    type="button"
                    disabled={tipBusy}
                    onClick={() => void handleQuickSupport("gm")}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-[14px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-app)] px-4 py-2.5 text-[13px] font-semibold text-[var(--ds-text-primary)] hover:border-[var(--ds-accent)] disabled:opacity-60"
                  >
                    Send Onchain GM (0 {nativeSym})
                  </button>
                </>
              )}
            </div>

            {tipError && (
              <p className="mt-3 rounded-[12px] border border-[#F5C2C7] bg-[#FDF2F2] px-3 py-2 text-[12.5px] font-medium text-[#B42318] dark:border-[#5C2328] dark:bg-[#2A1517] dark:text-[#FCA5A5]">
                {tipError}
              </p>
            )}
            {tipTxHash && (
              <p className="mt-3 rounded-[12px] border border-[#B7E4C7] bg-[#ECFDF3] px-3 py-2 font-mono text-[12px] text-[#157347] dark:border-[#1E4631] dark:bg-[#10261B] dark:text-[#6EE7B7]">
                Confirmed onchain!{" "}
                <a
                  href={`${sweepChain.explorerUrl}/tx/${tipTxHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  View Tx ↗
                </a>
              </p>
            )}
          </section>
        )}

        {/* Clean Minimal Footer — Free apps credit DustSwap Studio; Pro unlocked apps are 100% White-Label */}
        <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ds-border-soft)] pt-5 text-[12px] text-[var(--ds-text-muted)]">
          {app.exclusiveBuilderUnlocked ? (
            <span>
              © {new Date().getFullYear()} {app.appName}
            </span>
          ) : (
            <span>
              Hosted free on{" "}
              <a
                href="https://app.dustswap.wtf/studio?tab=publish"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--ds-text-primary)] underline decoration-dotted hover:text-[var(--ds-accent)]"
              >
                DustSwap Onchain Studio
              </a>
            </span>
          )}
          <span className="font-mono text-[11px]">
            {sweepChain.label} · Live Onchain
          </span>
        </footer>
      </div>
    </div>
  );
}
