import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Newsreader } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  display: "swap",
  weight: ["400", "500", "600", "700"],
  variable: "--font-editorial",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  display: "swap",
  weight: ["500", "600", "700"],
  variable: "--font-mono",
});

const siteUrl = "https://dustswap.wtf";
const siteTitle = "DustSwap | A better daily DeFi experience on Base";
const siteDescription =
  "DustSwap combines dust sweeping, swapping, progression, rewards, and daily engagement into one Base-first product built for active onchain users.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: "DustSwap",
  title: siteTitle,
  description: siteDescription,
  keywords: ["DustSwap", "DustSweep", "Base", "DeFi", "Swap", "Bridge", "Quests"],
  authors: [{ name: "DustSwap Team" }],
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    url: siteUrl,
    siteName: "DustSwap",
    images: [
      {
        url: "/marketing/og-home.png",
        alt: "DustSwap marketing homepage",
        width: 1200,
        height: 630,
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/marketing/og-home.png"],
  },
  icons: {
    icon: "/brand/logo.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#F4EFE6",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${newsreader.variable} ${jetbrainsMono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
