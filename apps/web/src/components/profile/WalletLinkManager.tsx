"use client";

import { useCallback, useEffect, useState } from "react";
import { useSignMessage } from "wagmi";
import type { Hex } from "viem";
import { QRCodeSVG } from "qrcode.react";
import { WALLET_LINKING_ENABLED } from "@/lib/dustsweep-feature-flags";
import { isMobileDevice } from "@/lib/device";
import { ensureSiweSession } from "@/lib/siweAuth";
import { BASE_CHAIN_ID } from "@/lib/tokens";
import {
  buildBaseAppLink,
  buildWalletLinkMessage,
  createWalletLinkRequest,
  fetchLinkedWallets,
  unlinkWallet,
  type LinkedWallet,
} from "@/lib/walletLinkAuth";

type Props = {
  address?: string;
};

type CopyTarget = "direct" | "baseapp";

function shortAddr(value: string) {
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

function formatCountdown(msLeft: number) {
  const total = Math.max(0, Math.floor(msLeft / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function WalletLinkManager({ address }: Props) {
  const { signMessageAsync } = useSignMessage();
  const [wallets, setWallets] = useState<LinkedWallet[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [directLink, setDirectLink] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [bonusPp, setBonusPp] = useState(0);
  const [copied, setCopied] = useState<CopyTarget | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [isMobile, setIsMobile] = useState(false);

  // Compute device in an effect so SSR markup matches first client render.
  useEffect(() => {
    setIsMobile(isMobileDevice());
  }, []);

  const refreshWallets = useCallback(async () => {
    if (!address) return;
    setLoading(true);
    try {
      // /wallet-link/wallets now requires a verified session for this address.
      await ensureSiweSession({
        address: address as `0x${string}`,
        chainId: BASE_CHAIN_ID,
        signMessage: ({ message }) => signMessageAsync({ message }) as Promise<Hex>,
        statement: "Sign in to DustSwap to view your profile.",
      }).catch(() => null);
      const result = await fetchLinkedWallets(address);
      setWallets(result.wallets);
    } catch {
      // non-fatal — leave list as-is
    } finally {
      setLoading(false);
    }
  }, [address, signMessageAsync]);

  useEffect(() => {
    void refreshWallets();
  }, [refreshWallets]);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  const linkExpired = Boolean(expiresAt && now >= expiresAt);
  const atWalletCap = wallets.length >= 2;
  const baseAppLink = token ? buildBaseAppLink(token) : null;
  const linkReady = Boolean(token && directLink) && !linkExpired;

  const handleCreateLink = useCallback(async () => {
    if (!address) return;
    setError(null);
    setBusy(true);
    try {
      const message = buildWalletLinkMessage({ address, action: "create-link-request" });
      const signature = await signMessageAsync({ message });
      const result = await createWalletLinkRequest({ address, message, signature });
      setToken(result.token);
      setDirectLink(result.url);
      setBonusPp(result.bonusPp);
      setExpiresAt(
        result.expiresAt ? new Date(result.expiresAt).getTime() : Date.now() + 30 * 60 * 1000
      );
      setNow(Date.now());
      setCopied(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create a link.");
    } finally {
      setBusy(false);
    }
  }, [address, signMessageAsync]);

  const handleCopy = useCallback(async (text: string, which: CopyTarget) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      window.setTimeout(() => setCopied((c) => (c === which ? null : c)), 1500);
    } catch {
      setError("Couldn't copy — select and copy the link manually.");
    }
  }, []);

  const handleUnlink = useCallback(
    async (wallet: string) => {
      if (!address) return;
      setError(null);
      setBusy(true);
      try {
        const message = buildWalletLinkMessage({
          address,
          action: "unlink-wallet",
          wallet,
        });
        const signature = await signMessageAsync({ message });
        await unlinkWallet({ address, walletToUnlink: wallet, message, signature });
        await refreshWallets();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not unlink this wallet.");
      } finally {
        setBusy(false);
      }
    },
    [address, refreshWallets, signMessageAsync]
  );

  if (!WALLET_LINKING_ENABLED) {
    return null;
  }

  const connected = address ? address.toLowerCase() : null;

  return (
    <section className="rounded-[18px] border border-[#DDD5C7] bg-[#FCFBF8] p-4 dark:border-[#2E2A24] dark:bg-[#23201B]">
      <h3 className="text-sm font-bold text-[#161513] dark:text-[#F4EFE6]">Linked wallets</h3>
      <p className="mt-1 text-xs text-[#57524A] dark:text-[#BFB8AC]">
        Link your Base Account so both wallets share one DustSwap profile. Earn a
        one-time bonus, get spin tickets in both wallets, and keep quests &amp;
        socials together.
      </p>

      <div className="mt-3 space-y-2">
        {wallets.map((wallet) => {
          const isConnected = connected === wallet.wallet_address.toLowerCase();
          return (
            <div
              key={wallet.wallet_address}
              className="flex items-center justify-between rounded-[12px] border border-[#DDD5C7] bg-[#F4EFE6] px-3 py-2 dark:border-[#2E2A24] dark:bg-[#1A1815]"
            >
              <div className="min-w-0">
                <p className="font-mono text-sm font-semibold text-[#161513] dark:text-[#F4EFE6]">
                  {shortAddr(wallet.wallet_address)}
                  {wallet.is_primary && (
                    <span className="ml-2 rounded-full bg-[#E8EEFF] px-2 py-0.5 font-sans text-[10px] font-bold text-[#1B4BFF] dark:bg-[#172554] dark:text-[#7FA2FF]">
                      Primary
                    </span>
                  )}
                  {isConnected && !wallet.is_primary && (
                    <span className="ml-2 font-sans text-[10px] text-[#7C756B]">connected</span>
                  )}
                </p>
              </div>
              {!wallet.is_primary && isConnected && (
                <button
                  type="button"
                  onClick={() => void handleUnlink(wallet.wallet_address)}
                  disabled={busy}
                  className="rounded-[10px] border border-[#F5C2C7] px-2.5 py-1 text-xs font-semibold text-[#B42318] hover:bg-[#FFF5F5] disabled:opacity-50"
                >
                  Unlink
                </button>
              )}
              {!wallet.is_primary && !isConnected && (
                <span className="text-[10px] text-[#7C756B]">connect to unlink</span>
              )}
            </div>
          );
        })}
        {!loading && wallets.length === 0 && (
          <p className="text-xs text-[#7C756B]">No linked wallets yet.</p>
        )}
      </div>

      {error && <p className="mt-3 text-xs text-[#B42318]">{error}</p>}

      {!atWalletCap && (
        <div className="mt-4">
          {!linkReady ? (
            <button
              type="button"
              onClick={() => void handleCreateLink()}
              disabled={busy}
              className="w-full rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] disabled:opacity-60 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
            >
              {busy ? "Preparing…" : "Link a Base Account"}
            </button>
          ) : (
            <div className="rounded-[14px] border border-[#B6E2CA] bg-[#DFF2E8] p-3 dark:border-[#157347]/40 dark:bg-[#157347]/20">
              {bonusPp > 0 && (
                <p className="text-center text-xs font-semibold text-[#157347] dark:text-[#4ADE80]">
                  Open in Base App to link and earn{" "}
                  {new Intl.NumberFormat("en-US").format(bonusPp)} PP.
                </p>
              )}

              {/* Base App deep link — mobile: open button; desktop: QR */}
              {isMobile ? (
                <a
                  href={baseAppLink ?? "#"}
                  rel="noreferrer"
                  className="mt-3 block w-full rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-center text-sm font-bold text-white shadow-[0_2px_0_#102A7A] hover:bg-[#153ED9]"
                >
                  Open in Base App
                </a>
              ) : (
                <div className="mt-3 flex flex-col items-center">
                  <div className="rounded-[12px] bg-white p-3 dark:bg-white">
                    {baseAppLink && (
                      <QRCodeSVG value={baseAppLink} size={176} includeMargin={false} />
                    )}
                  </div>
                  <p className="mt-2 text-[11px] text-[#57524A] dark:text-[#BFB8AC]">
                    Scan with your phone to open in Base App
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => baseAppLink && void handleCopy(baseAppLink, "baseapp")}
                className="mt-2 w-full rounded-[10px] border border-[#DDD5C7] bg-[#FCFBF8] px-3 py-1.5 text-xs font-semibold text-[#161513] hover:bg-[#EFE9DC] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#F4EFE6]"
              >
                {copied === "baseapp" ? "Copied Base App link" : "Copy Base App link"}
              </button>

              {/* Direct link — always available for manual/non-Base use */}
              <div className="mt-3 border-t border-[#B6E2CA] pt-3 dark:border-[#157347]/40">
                <p className="text-[11px] font-medium text-[#57524A] dark:text-[#BFB8AC]">Or copy the direct link</p>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    readOnly
                    value={directLink ?? ""}
                    className="min-w-0 flex-1 truncate rounded-[10px] border border-[#DDD5C7] bg-[#FCFBF8] px-2 py-1.5 font-mono text-xs text-[#161513] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#F4EFE6]"
                  />
                  <button
                    type="button"
                    onClick={() => directLink && void handleCopy(directLink, "direct")}
                    className="shrink-0 rounded-[10px] bg-[#161513] px-3 py-1.5 text-xs font-semibold text-[#FCFBF8] dark:bg-[#F4EFE6] dark:text-[#161513]"
                  >
                    {copied === "direct" ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>

              {expiresAt && (
                <p className="mt-3 text-center font-mono text-[11px] text-[#57524A] dark:text-[#BFB8AC]">
                  Expires in {formatCountdown(expiresAt - now)}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {atWalletCap && (
        <p className="mt-3 text-xs text-[#7C756B]">
          You&apos;ve linked the maximum of 2 wallets.
        </p>
      )}
    </section>
  );
}
