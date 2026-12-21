import type { Metadata } from "next";
import { WalletShieldClient } from "@/components/revoke/WalletShieldClient";

const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://app.dustswap.wtf").replace(/\/+$/, "");

export const metadata: Metadata = {
  title: "Wallet Shield — 1-Click Approval Revoker | DustSwap",
  description:
    "Audit ERC-20 and Permit2 token approvals across Base, Arc, Optimism, Arbitrum, BSC, Ethereum, and Robinhood. Batch-revoke risky spenders in 1 tap.",
  openGraph: {
    title: "DustSwap Wallet Shield — 1-Click Batch Approval Revoker",
    description:
      "Check your live Wallet Shield Grade and revoke unlimited token approvals across 7 chains in one sweep.",
    url: `${siteUrl}/revoke`,
    images: [
      {
        url: `${siteUrl}/api/og/revoke.png?grade=A%2B&score=98&revoked=5&protectedUsd=2450&chain=Base&before=C`,
        width: 1200,
        height: 630,
        alt: "DustSwap Wallet Shield",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "DustSwap Wallet Shield — 1-Click Approval Revoker",
    description:
      "Audit your Wallet Shield Grade and revoke risky ERC-20 & Permit2 approvals in one sweep.",
    images: [
      `${siteUrl}/api/og/revoke.png?grade=A%2B&score=98&revoked=5&protectedUsd=2450&chain=Base&before=C`,
    ],
  },
};

export default function RevokePage() {
  return <WalletShieldClient />;
}
