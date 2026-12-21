import type { Metadata } from "next";
import { OnchainStudioClient } from "@/components/studio/OnchainStudioClient";

const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://app.dustswap.wtf").replace(/\/+$/, "");

export const metadata: Metadata = {
  title: "Onchain Studio — Deploy Live Onchain Mini-Apps | DustSwap",
  description:
    "Deploy interactive onchain Guestbooks, 100% Onchain SVG Edition NFTs, Personal Tip Jars, ERC-20 Tokens, and Community Polls across 7 chains with shareable X cards.",
  openGraph: {
    title: "DustSwap Onchain Studio — 5 Interactive Smart Contract Modules",
    description:
      "Ship real onchain Guestbooks, SVG NFT Editions, Tip Jars, ERC-20 Tokens, and Polls on Base, Arc, Optimism, Arbitrum, BSC, Ethereum, and Robinhood.",
    url: `${siteUrl}/studio`,
    images: [
      {
        url: `${siteUrl}/api/og/studio.png?module=edition&theme=cobalt&title=DustSwap+Onchain+Studio&subtitle=Ship+real+interactive+onchain+apps+in+1+tap&chain=Base&s1l=MODULES&s1v=5+Live+Apps`,
        width: 1200,
        height: 630,
        alt: "DustSwap Onchain Studio",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "DustSwap Onchain Studio — Deploy Real Onchain Mini-Apps",
    description:
      "Launch an interactive Guestbook, 100% Onchain SVG Edition, Tip Jar, ERC-20 Token, or Poll in 1 tap.",
    images: [
      `${siteUrl}/api/og/studio.png?module=edition&theme=cobalt&title=DustSwap+Onchain+Studio&subtitle=Ship+real+interactive+onchain+apps+in+1+tap&chain=Base&s1l=MODULES&s1v=5+Live+Apps`,
    ],
  },
};

export default function StudioPage() {
  return <OnchainStudioClient />;
}
