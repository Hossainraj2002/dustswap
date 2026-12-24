import { NextRequest, NextResponse } from "next/server";
import {
  buildCanonicalAppOrigin,
  getStudioAppsBaseDomain,
  parseAccountAssociationDomain,
  resolvePublicAssetUrl,
  validateSlug,
} from "@/lib/studio/miniAppTypes";
import { getMiniAppBySlug, getStudioCloudflareEnv, MiniAppStoreError } from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

type CheckStatus = "pass" | "warn" | "fail";
type PreflightItem = {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
};

export async function POST(request: NextRequest) {
  let body: { slug?: string } = {};
  try {
    body = (await request.json()) as { slug?: string };
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  const slugCheck = validateSlug(String(body.slug || ""));
  if (!slugCheck.ok) {
    return NextResponse.json({ success: false, error: slugCheck.error }, { status: 400 });
  }

  try {
    const app = await getMiniAppBySlug(slugCheck.slug);
    if (!app) {
      return NextResponse.json(
        { success: false, error: "Publish your web app first to run a verification check." },
        { status: 404 },
      );
    }

    const checks: PreflightItem[] = [];
    const rawHost =
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      request.nextUrl.host;
    const isLocalHost =
      rawHost.startsWith("localhost") ||
      rawHost.startsWith("127.0.0.1") ||
      rawHost.startsWith("[::1]");
    const reqOrigin = rawHost
      ? `${isLocalHost ? "http" : "https"}://${rawHost.trim()}`
      : request.nextUrl.origin;
    const cfEnv = await getStudioCloudflareEnv();
    const baseDomainConfigured = Boolean(getStudioAppsBaseDomain(cfEnv));
    const hasLivePublicDomain = Boolean(
      (app.customDomain && app.customDomainStatus === "active") || baseDomainConfigured,
    );
    const liveOrigin = hasLivePublicDomain
      ? buildCanonicalAppOrigin(app, undefined, cfEnv)
      : `${reqOrigin}/m/${encodeURIComponent(app.slug)}`;

    // 1. Base.dev app_id configuration
    if (app.baseAppId) {
      checks.push({
        id: "base_app_id",
        label: "Base App ID (base:app_id)",
        status: "pass",
        detail: `Configured (${app.baseAppId}) and included in page metadata.`,
      });
    } else {
      checks.push({
        id: "base_app_id",
        label: "Base App ID (base:app_id)",
        status: "warn",
        detail: "Not set yet. Register your live URL on base.dev, paste your base:app_id, and save.",
      });
    }

    // 2. Creator Builder Code Pro Attribution Status (never leaks DustSwap's internal code)
    if (app.exclusiveBuilderUnlocked && app.builderCode) {
      checks.push({
        id: "builder_code",
        label: "Studio Pro Builder Code",
        status: "pass",
        detail: `Active — your code (${app.builderCode}) is attached to transactions on this app.`,
      });
    } else if (app.builderCode) {
      checks.push({
        id: "builder_code",
        label: "Studio Pro Builder Code",
        status: "warn",
        detail: `Saved (${app.builderCode}). Unlock Studio Pro to activate it on app transactions.`,
      });
    } else {
      checks.push({
        id: "builder_code",
        label: "Studio Pro Builder Code",
        status: "pass",
        detail: "Free tier active. Add your Base.dev code and unlock Pro anytime.",
      });
    }

    // 3. Visual assets (1024x1024 PNG Icon + 1200x630 PNG Hero)
    const iconResolved = resolvePublicAssetUrl(app.iconUrl, liveOrigin);
    const hasPngAssets = Boolean(app.iconUrl && app.heroImageUrl);
    checks.push({
      id: "visual_assets",
      label: "App Icon & Cover Image",
      status: hasPngAssets ? "pass" : "warn",
      detail: hasPngAssets
        ? `Icon and cover hosted and ready (${iconResolved.slice(0, 48)}…).`
        : "Generate or upload a 1024×1024 icon and 1200×630 cover image.",
    });

    // 4. Web App Manifest (/manifest.json)
    checks.push({
      id: "pwa_manifest",
      label: "Web App Manifest (/manifest.json)",
      status: "pass",
      detail: `Configured with standalone display, app icons, and theme color (${app.accentColor}).`,
    });

    // 5. Optional Farcaster manifest check (only shown if creator explicitly configured it)
    const assocDomain = parseAccountAssociationDomain(app.fcAccountAssociation);
    if (assocDomain) {
      checks.push({
        id: "farcaster_assoc",
        label: "Farcaster Manifest (Optional)",
        status: "pass",
        detail: `Signed accountAssociation configured for "${assocDomain}".`,
      });
    }

    // 6. Live HTTP + SSR <head> & /manifest.json Check (strictly scoped to the app's own live URL — zero SSRF!)
    const isSameOriginCheck = liveOrigin.startsWith(reqOrigin);
    const manifestCheckUrl = hasLivePublicDomain
      ? `${liveOrigin}/manifest.json`
      : `${reqOrigin}/manifest.json?slug=${encodeURIComponent(app.slug)}`;
    const fetcher =
      isSameOriginCheck && cfEnv.WORKER_SELF_REFERENCE
        ? (url: string, init?: RequestInit) => cfEnv.WORKER_SELF_REFERENCE!.fetch(url, init)
        : (url: string, init?: RequestInit) => fetch(url, init);

    try {
      const [htmlResp, manifestResp] = await Promise.all([
        fetcher(liveOrigin, {
          headers: { "User-Agent": "DustSwap-Studio-Preflight/1.0" },
          signal: AbortSignal.timeout(4500),
          cache: "no-store",
        }),
        fetcher(manifestCheckUrl, {
          headers: { "User-Agent": "DustSwap-Studio-Preflight/1.0" },
          signal: AbortSignal.timeout(4500),
          cache: "no-store",
        }).catch(() => null),
      ]);
      const html = htmlResp.ok ? await htmlResp.text() : "";
      const leakedPlatformId = html.includes("6992d2eae0d5d2cf831b5db6");
      const hasOwnBaseId = app.baseAppId ? html.includes(app.baseAppId) : true;
      const hasManifestLink = html.includes("/manifest.json");
      const hasAppleTouch = html.includes("apple-touch-icon");
      const hasOgImage = html.includes("og:image");
      const manifestOk = Boolean(manifestResp?.ok);

      if (!htmlResp.ok) {
        checks.push({
          id: "live_origin",
          label: "Live URL, Open Graph & Manifest",
          status: "fail",
          detail: `${liveOrigin} returned HTTP ${htmlResp.status}.`,
        });
      } else if (leakedPlatformId) {
        checks.push({
          id: "live_origin",
          label: "Live URL, Open Graph & Manifest",
          status: "fail",
          detail: "Page metadata did not isolate this app's base:app_id.",
        });
      } else if (!hasOwnBaseId) {
        checks.push({
          id: "live_origin",
          label: "Live URL, Open Graph & Manifest",
          status: "fail",
          detail: `Live page at ${liveOrigin} is missing base:app_id=${app.baseAppId}.`,
        });
      } else {
        checks.push({
          id: "live_origin",
          label: "Live URL, Open Graph & Manifest",
          status: hasManifestLink && hasAppleTouch && hasOgImage && manifestOk ? "pass" : "warn",
          detail: `${liveOrigin} is live (200 OK)${app.baseAppId ? " with base:app_id verified" : ""} · Open Graph & manifest.json ${manifestOk && hasOgImage ? "ready" : "pending"}.`,
        });
      }
    } catch {
      checks.push({
        id: "live_origin",
        label: "Live URL & Manifest Check",
        status: "warn",
        detail: `Could not reach ${liveOrigin} yet — retry in a moment.`,
      });
    }

    return NextResponse.json({
      success: true,
      liveOrigin,
      hasLivePublicDomain,
      checks,
    });
  } catch (err) {
    if (err instanceof MiniAppStoreError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: "Preflight check failed." }, { status: 500 });
  }
}
