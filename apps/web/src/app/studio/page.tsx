import type { Metadata } from "next";
import { OnchainStudioClient } from "@/components/studio/OnchainStudioClient";

const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://app.dustswap.wtf").replace(/\/+$/, "");

export const metadata: Metadata = {
  title: "Onchain Studio — Build & Publish Web Apps on Base | DustSwap",
  description:
    "Deploy interactive onchain Guestbooks, 100% Onchain SVG Edition NFTs, Personal Tip Jars, ERC-20 Tokens, and Community Polls across 7 chains, or publish a Base-ready web app.",
  openGraph: {
    title: "DustSwap Onchain Studio — Build Live Web Apps on Base",
    description:
      "Ship real onchain Guestbooks, SVG NFT Editions, Tip Jars, ERC-20 Tokens, Polls, and Base.dev-verified web apps across 7 chains.",
    url: `${siteUrl}/studio`,
    images: [
      {
        url: `${siteUrl}/api/og/studio.png?module=edition&theme=cobalt&title=DustSwap+Onchain+Studio&subtitle=Ship+live+onchain+web+apps+in+one+click&chain=Base&s1l=MODULES&s1v=5+Live+Apps`,
        width: 1200,
        height: 630,
        alt: "DustSwap Onchain Studio",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "DustSwap Onchain Studio — Build Live Web Apps on Base",
    description:
      "Launch an interactive Guestbook, 100% Onchain SVG Edition, Tip Jar, ERC-20 Token, Poll, or Base.dev web app in one click.",
    images: [
      `${siteUrl}/api/og/studio.png?module=edition&theme=cobalt&title=DustSwap+Onchain+Studio&subtitle=Ship+live+onchain+web+apps+in+one+click&chain=Base&s1l=MODULES&s1v=5+Live+Apps`,
    ],
  },
};

export default function StudioPage() {
  return <OnchainStudioClient />;
}
