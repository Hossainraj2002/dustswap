import { NextRequest, NextResponse } from "next/server";
import {
  buildFarcasterManifestJson,
  isMainDustswapHost,
  normalizeHost,
} from "@/lib/studio/miniAppTypes";
import { resolveMiniAppByHost } from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

// Exact preserved DustSwap primary manifest (previously served from public/.well-known/farcaster.json)
const DUSTSWAP_MAIN_MANIFEST = {
  accountAssociation: {
    header:
      "eyJmaWQiOjI2NDM0NCwidHlwZSI6ImF1dGgiLCJrZXkiOiIweGQ0YTFENzc3ZTI4ODI0ODdkNDdjOTZiYzIzQTQ3Q2VhQjRmNGYxOEEifQ",
    payload: "eyJkb21haW4iOiJhcHAuZHVzdHN3YXAud3RmIn0",
    signature:
      "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABbGHQYo6BjOBVCP4HytHT_9U5BSGYLoLbCsmlc1zapdwF_WaCTWtxFSCIDAg82kedi53T3BZYBIulanj_YxjrPwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAl8ZgIay2xclZzG8RWZzuWvO8j9R0fus3XxDee9lRlVy8dAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACKeyJ0eXBlIjoid2ViYXV0aG4uZ2V0IiwiY2hhbGxlbmdlIjoiRlY1a180WlVpWUhxeUY2NHRNQVNSQV9OTVV3cVJ5dVJXeko5SmdicVBhNCIsIm9yaWdpbiI6Imh0dHBzOi8va2V5cy5jb2luYmFzZS5jb20iLCJjcm9zc09yaWdpbiI6ZmFsc2V9AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  },
  miniapp: {
    version: "1",
    name: "Dustswap",
    subtitle: "Swap, bridge, and earn",
    description:
      "Swap and bridge aggregator with social quests and rewards for the Base community.",
    tagline: "Made defi fun",
    iconUrl: "https://app.dustswap.wtf/logo.png",
    homeUrl: "https://app.dustswap.wtf",
    screenshotUrls: ["https://app.dustswap.wtf/og.png"],
    heroImageUrl: "https://app.dustswap.wtf/og.png",
    splashImageUrl: "https://app.dustswap.wtf/logo.png",
    splashBackgroundColor: "#030305",
    primaryCategory: "finance",
    noindex: false,
    ogTitle: "Dustswap | Made defi fun",
    ogDescription:
      "Swap and bridge aggregator with social quests and rewards for the Base community.",
    ogImageUrl: "https://app.dustswap.wtf/og.png",
    tags: ["dex", "swap", "aggregator", "defi", "base"],
  },
};

export async function GET(request: NextRequest) {
  const previewSlug = (request.nextUrl.searchParams.get("slug") || "").trim().toLowerCase();
  const rawHost =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.hostname;
  const host = normalizeHost(rawHost);

  // Main DustSwap host serves DustSwap's own manifest (unless explicitly previewing ?slug=...)
  if (!previewSlug && isMainDustswapHost(host)) {
    return NextResponse.json(DUSTSWAP_MAIN_MANIFEST, {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=300, s-maxage=300",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  try {
    const resolved = await resolveMiniAppByHost(previewSlug || host);
    if (!resolved) {
      return NextResponse.json(
        { error: "No published DustSwap Studio app manifest is configured for this domain." },
        { status: 404 },
      );
    }

    const reqProto =
      host === "localhost" || host === "127.0.0.1" || host === "[::1]" ? "http" : "https";
    const reqOrigin = rawHost ? `${reqProto}://${rawHost.trim()}` : request.nextUrl.origin;
    const activeUrl = previewSlug
      ? resolved.matchedBy === "slug" && resolved.canonicalOrigin.includes("/m/")
        ? `${reqOrigin}/m/${encodeURIComponent(resolved.app.slug)}`
        : resolved.canonicalOrigin
      : `https://${host}`;
    const manifest = buildFarcasterManifestJson(resolved.app, activeUrl);

    return NextResponse.json(manifest, {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=15, s-maxage=15, stale-while-revalidate=60",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch {
    return NextResponse.json({ error: "Failed to resolve manifest." }, { status: 500 });
  }
}
