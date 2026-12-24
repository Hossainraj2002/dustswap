import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { TenantMiniAppShell } from "@/components/studio/TenantMiniAppShell";
import {
  buildFcMiniAppEmbed,
  getDisplayAppsBaseDomain,
  resolvePublicAssetUrl,
  validateHexColor,
} from "@/lib/studio/miniAppTypes";
import { getStudioCloudflareEnv, resolveMiniAppByHost } from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

type RouteParams = { host: string };

async function resolveTenantForRoute(rawParam: string) {
  const decoded = decodeURIComponent(rawParam || "").trim();
  const resolved = await resolveMiniAppByHost(decoded);
  if (!resolved) return null;

  let assetOrigin = resolved.canonicalOrigin;
  let pageUrl = resolved.canonicalOrigin;
  try {
    const hdrs = await headers();
    const tenantHost = hdrs.get("x-dustswap-tenant-host");
    if (tenantHost) {
      assetOrigin = `https://${tenantHost}`;
      pageUrl = `https://${tenantHost}`;
    } else if (resolved.matchedBy === "slug") {
      const reqHost = hdrs.get("x-forwarded-host") || hdrs.get("host");
      const proto = reqHost?.startsWith("localhost") || reqHost?.startsWith("127.0.0.1") ? "http" : "https";
      if (reqHost) {
        assetOrigin = `${proto}://${reqHost}`;
        pageUrl = `${proto}://${reqHost}/m/${encodeURIComponent(resolved.app.slug)}`;
      }
    }
  } catch {
    // Keep canonicalOrigin
  }
  return { ...resolved, activeOrigin: assetOrigin, pageUrl };
}

export async function generateViewport({
  params,
}: {
  params: Promise<RouteParams>;
}): Promise<Viewport> {
  const { host } = await params;
  const resolved = await resolveTenantForRoute(host);
  const themeColor = resolved
    ? validateHexColor(resolved.app.accentColor, "#1B4BFF")
    : "#1B4BFF";
  return {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    themeColor,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const { host } = await params;
  const resolved = await resolveTenantForRoute(host);

  if (!resolved) {
    return {
      title: "App Not Found | DustSwap Onchain Studio",
      description: "This link is unclaimed. Publish your own Base web app free in DustSwap Onchain Studio.",
      robots: { index: false, follow: false },
    };
  }

  const { app, activeOrigin, pageUrl } = resolved;
  const fallbackIcon = `${activeOrigin}/studio-api/icon/${encodeURIComponent(app.slug)}`;
  const iconUrl = resolvePublicAssetUrl(app.iconUrl, activeOrigin) || fallbackIcon;
  const heroUrl = resolvePublicAssetUrl(app.heroImageUrl, activeOrigin) || `${activeOrigin}/og.png`;
  const fullDesc =
    app.description || app.subtitle || `${app.appName} — live onchain web app on Base.`;

  const otherMeta: Record<string, string> = {};
  if (app.baseAppId) {
    otherMeta["base:app_id"] = app.baseAppId;
  }
  // Only emit optional Farcaster embed tags when the creator explicitly configured Farcaster
  if (app.fcAccountAssociation) {
    const embedJson = buildFcMiniAppEmbed(app, pageUrl);
    otherMeta["fc:miniapp"] = embedJson;
    otherMeta["fc:frame"] = embedJson;
  }

  return {
    applicationName: app.appName,
    title: app.tagline ? `${app.appName} — ${app.tagline}` : app.appName,
    description: fullDesc,
    alternates: { canonical: pageUrl },
    manifest: resolved.matchedBy === "slug" ? `/manifest.json?slug=${encodeURIComponent(app.slug)}` : "/manifest.json",
    icons: { icon: iconUrl, apple: iconUrl },
    robots: app.noindex ? { index: false, follow: false } : undefined,
    openGraph: {
      title: app.appName,
      description: fullDesc,
      url: pageUrl,
      siteName: app.appName,
      images: [{ url: heroUrl, width: 1200, height: 630, alt: app.appName }],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: app.appName,
      description: fullDesc,
      images: [heroUrl],
    },
    other: otherMeta,
  };
}

export default async function TenantMiniAppPage({
  params,
}: {
  params: Promise<RouteParams>;
}) {
  const { host } = await params;
  const resolved = await resolveTenantForRoute(host);

  if (!resolved) {
    const cleanHost = decodeURIComponent(host || "");
    const cfEnv = await getStudioCloudflareEnv();
    const baseDomain = getDisplayAppsBaseDomain(cfEnv);
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--ds-bg-app)] px-4 py-16 text-[var(--ds-text-primary)]">
        <div className="w-full max-w-[480px] rounded-[26px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-7 text-center shadow-[var(--ds-shadow-card)]">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-accent)]">
            DustSwap Onchain Studio
          </div>
          <h1 className="editorial-heading mt-2 text-[30px] font-semibold text-[var(--ds-text-primary)]">
            This App Link Is Unclaimed
          </h1>
          <p className="mt-2.5 text-[14px] leading-relaxed text-[var(--ds-text-secondary)]">
            No published web app is mapped to{" "}
            <span className="font-mono font-semibold text-[var(--ds-text-primary)]">
              {cleanHost || `*.${baseDomain}`}
            </span>{" "}
            yet. Launch your own Base web app free in DustSwap Studio.
          </p>
          <a
            href="https://app.dustswap.wtf/studio?tab=publish"
            className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-[14px] bg-[var(--ds-accent)] px-6 py-2.5 text-[13.5px] font-semibold text-white shadow-[0_2px_0_var(--ds-indigo-deep)] transition-transform hover:-translate-y-[1px]"
          >
            Launch Your Web App Free →
          </a>
        </div>
      </div>
    );
  }

  const publicApp = {
    ...resolved.app,
    builderCode: resolved.app.exclusiveBuilderUnlocked ? resolved.app.builderCode : null,
    builderUnlockTxHash: null,
    cfHostnameId: null,
    customDomainVerification: {},
  };

  return <TenantMiniAppShell app={publicApp} canonicalOrigin={resolved.activeOrigin} />;
}
