import { NextRequest, NextResponse } from "next/server";
import {
  buildPwaManifestJson,
  isMainDustswapHost,
  normalizeHost,
} from "@/lib/studio/miniAppTypes";
import { resolveMiniAppByHost } from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

// Exact preserved DustSwap PWA manifest (previously static public/manifest.json)
const DUSTSWAP_MAIN_PWA_MANIFEST = {
  name: "DustSwap",
  short_name: "DustSwap",
  description: "Sweep your dust tokens into value",
  start_url: "/profile",
  display: "standalone",
  background_color: "#F4EFE6",
  theme_color: "#1B4BFF",
  icons: [
    { src: "/logo.png", sizes: "192x192", type: "image/png" },
    { src: "/logo.png", sizes: "512x512", type: "image/png" },
  ],
};

export async function GET(request: NextRequest) {
  const previewSlug = (request.nextUrl.searchParams.get("slug") || "").trim().toLowerCase();
  const rawHost =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.hostname;
  const host = normalizeHost(rawHost);

  if (!previewSlug && isMainDustswapHost(host)) {
    return new NextResponse(JSON.stringify(DUSTSWAP_MAIN_PWA_MANIFEST, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/manifest+json; charset=utf-8",
        "Cache-Control": "public, max-age=300, s-maxage=300",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  try {
    const resolved = await resolveMiniAppByHost(previewSlug || host);
    if (!resolved) {
      return NextResponse.json(
        { error: "No published web app manifest found for this domain." },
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
    const manifest = buildPwaManifestJson(resolved.app, activeUrl);
    return new NextResponse(JSON.stringify(manifest, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/manifest+json; charset=utf-8",
        "Cache-Control": "public, max-age=15, s-maxage=15, stale-while-revalidate=60",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch {
    return NextResponse.json({ error: "Failed to resolve manifest.json." }, { status: 500 });
  }
}
