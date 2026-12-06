"use client";

import { useEffect, useRef, useState } from "react";
import { type WalletListEntry } from "@privy-io/react-auth";
import { useAccount } from "wagmi";
import { useWalletConnection } from "@/hooks/useWalletConnection";

type WalletConnectButtonProps = {
  className?: string;
  connectLabel?: string;
  connectedLabel?: string;
  description?: string;
  fullWidth?: boolean;
  showDisconnect?: boolean;
  walletList?: WalletListEntry[];
};

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function shortAddress(address: string) {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

const DEFAULT_BUTTON_CLASS_NAME =
  "inline-flex min-h-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-2 rounded-full border border-[#161513] bg-[#161513] px-4 py-2 text-[13px] font-semibold text-[#FCFBF8] shadow-[0_1px_0_rgba(22,21,19,0.2)] transition-all duration-150 hover:border-[#1B4BFF] hover:bg-[#1B4BFF] hover:text-white dark:border-[#F4EFE6] dark:bg-[#F4EFE6] dark:text-[#161513] dark:hover:border-[#4F7BFF] dark:hover:bg-[#4F7BFF] dark:hover:text-white";
const CUSTOM_BUTTON_BASE_CLASS_NAME =
  "inline-flex min-h-[42px] shrink-0 whitespace-nowrap items-center justify-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-all duration-150";

export function WalletConnectButton({
  className,
  connectLabel = "Connect wallet",
  connectedLabel,
  description,
  fullWidth = false,
  showDisconnect = false,
  walletList,
}: WalletConnectButtonProps) {
  const { address, isConnected } = useAccount();
  const { disconnectWallet, openWalletModal } = useWalletConnection();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!isConnected) {
      setMenuOpen(false);
    }
  }, [isConnected]);

  const label =
    isConnected && address
      ? connectedLabel ?? shortAddress(address)
      : connectLabel;

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => {
          if (!isConnected) {
            void openWalletModal(description, walletList);
            return;
          }

          if (showDisconnect) {
            setMenuOpen((current) => !current);
          }
        }}
        className={cx(
          className ? CUSTOM_BUTTON_BASE_CLASS_NAME : DEFAULT_BUTTON_CLASS_NAME,
          fullWidth && "w-full",
          className
        )}
        aria-expanded={showDisconnect ? menuOpen : undefined}
        aria-haspopup={showDisconnect ? "menu" : undefined}
      >
        <span
          className={cx(
            "h-2 w-2 rounded-full",
            isConnected ? "bg-[#34D399]" : "bg-[#8EA9FF]"
          )}
          aria-hidden="true"
        />
        <span className="font-mono text-[12.5px] tracking-tight">{label}</span>
      </button>

      {showDisconnect && isConnected && address && menuOpen ? (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+0.5rem)] z-[80] min-w-[224px] rounded-2xl border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-2 shadow-[var(--ds-shadow-soft)]"
        >
          <div className="rounded-xl border border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--ds-text-muted)]">
              Connected
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-[var(--ds-text-primary)]">
              {shortAddress(address)}
            </p>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              void disconnectWallet();
            }}
            className="mt-2 flex w-full items-center justify-center rounded-xl border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-2 text-sm font-semibold text-[var(--ds-text-primary)] transition-colors hover:border-[#B42318]/40 hover:bg-[#FBE8E8] hover:text-[#B42318] dark:hover:bg-red-500/15 dark:hover:text-red-300"
          >
            Disconnect
          </button>
        </div>
      ) : null}
    </div>
  );
}
