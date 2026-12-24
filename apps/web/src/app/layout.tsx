import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Inter, JetBrains_Mono, Newsreader } from "next/font/google";
import { extractSubdomainSlug, isMainDustswapHost } from "@/lib/studio/miniAppTypes";
import { getStudioCloudflareEnv } from "@/lib/studio/miniAppStore";
import { Providers } from "./providers";
import { AppShell } from "@/components/AppShell";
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
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
});

const siteUrl = process.env.NEXT_PUBLIC_APP_URL || "https://app.dustswap.wtf";
const siteTitle = "DustSwap | Sweep dust, swap, and earn on Base";
const siteDescription =
  "DustSwap combines one-click DustSweep, swapping, daily check-ins, quests, referrals, and leaderboard progress into one Base-first app.";
const siteOgImage = `${siteUrl}/og.png`;
const siteLogo = `${siteUrl}/logo.png`;
const themeStartupScript = `
(function () {
  try {
    var key = "dustswap-theme";
    var preference = window.localStorage.getItem(key);
    if (preference !== "light" && preference !== "dark" && preference !== "system") {
      preference = "light";
    }
    var systemDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var resolvedTheme = preference === "system" ? (systemDark ? "dark" : "light") : preference;
    var root = document.documentElement;
    root.classList.toggle("dark", resolvedTheme === "dark");
    root.dataset.theme = resolvedTheme;
    root.dataset.themePreference = preference;
    root.style.colorScheme = resolvedTheme;
  } catch (error) {
    document.documentElement.dataset.theme = "light";
    document.documentElement.style.colorScheme = "light";
  }
})();
`;
const baseEmbed = JSON.stringify({
  version: "1",
  imageUrl: siteOgImage,
  button: {
    title: "Open DustSwap",
    action: {
      type: "launch_frame",
      name: "DustSwap",
      url: siteUrl,
      splashImageUrl: siteLogo,
      splashBackgroundColor: "#F4EFE6",
    },
  },
});

export async function generateMetadata(): Promise<Metadata> {
  let isTenant = false;
  try {
    const hdrs = await headers();
    const hostHeader = hdrs.get("x-forwarded-host") || hdrs.get("host");
    isTenant =
      hdrs.get("x-dustswap-tenant") === "1" ||
      (Boolean(hostHeader) && !isMainDustswapHost(hostHeader));
  } catch {
    isTenant = false;
  }

  // On user-hosted Mini App subdomains & BYOD custom domains, NEVER emit DustSwap's
  // base:app_id, fc:miniapp, fc:frame, or talentapp verification tags so child route
  // `/_tenant/[host]` owns 100% of SSR <head> tags cleanly for Base.dev verification.
  if (isTenant) {
    return {
      title: "Onchain Web App",
      description: "Live onchain web app built on Base.",
    };
  }

  return {
    metadataBase: new URL(siteUrl),
    applicationName: "DustSwap",
    title: siteTitle,
    description: siteDescription,
    keywords: ["DustSwap", "DustSweep", "Swap", "Bridge", "Cross-chain", "Base"],
    authors: [{ name: "DustSwap Team" }],
    openGraph: {
      title: siteTitle,
      description: siteDescription,
      url: siteUrl,
      siteName: "DustSwap",
      images: [
        {
          url: "/og.png",
          alt: "DustSwap - Sweep dust and swap on Base",
          width: 1200,
          height: 628,
        },
      ],
      locale: "en_US",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: siteTitle,
      description: siteDescription,
      images: ["/og.png"],
    },
    icons: {
      icon: "/logo.png",
    },
    other: {
      "base:app_id": "6992d2eae0d5d2cf831b5db6",
      "fc:miniapp": baseEmbed,
      "fc:frame": baseEmbed,
      "talentapp:project_verification":
        "e88e47328a568a737d6e72f1e0603703a0b9af09f56f7cd67ce4cce5c4bf0ae1dc639c4aa5a9644a06c5e0c3f93e41637edf05f3bab1db80201c71ebf3afb86a",
    },
    manifest: "/manifest.json",
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F4EFE6" },
    { media: "(prefers-color-scheme: dark)", color: "#12110F" },
  ],
  colorScheme: "light dark",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let initialIsByod = false;
  let initialIsTenant = false;
  try {
    const [hdrs, cfEnv] = await Promise.all([headers(), getStudioCloudflareEnv()]);
    const hostHeader = hdrs.get("x-forwarded-host") || hdrs.get("host");
    initialIsTenant =
      hdrs.get("x-dustswap-tenant") === "1" ||
      (Boolean(hostHeader) && !isMainDustswapHost(hostHeader));
    if (hostHeader) {
      const known =
        isMainDustswapHost(hostHeader) || Boolean(extractSubdomainSlug(hostHeader, cfEnv));
      initialIsByod = !known;
    }
  } catch {
    initialIsByod = false;
    initialIsTenant = false;
  }

  return (
    <html
      lang="en"
      className={`${inter.variable} ${newsreader.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeStartupScript }} />
      </head>
      <body className="min-h-screen bg-[var(--ds-bg-app)] font-sans text-[var(--ds-text-primary)] antialiased">
        <Providers initialIsByod={initialIsByod} initialIsTenant={initialIsTenant}>
          <AppShell initialIsTenant={initialIsTenant}>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
