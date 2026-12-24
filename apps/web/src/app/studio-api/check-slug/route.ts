import { NextRequest, NextResponse } from "next/server";
import {
  getDisplayAppsBaseDomain,
  isStudioAppsDomainConfigured,
  validateSlug,
} from "@/lib/studio/miniAppTypes";
import { getMiniAppBySlug, getStudioCloudflareEnv, MiniAppStoreError } from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rawSlug = request.nextUrl.searchParams.get("slug") || "";
  const owner = (request.nextUrl.searchParams.get("owner") || "").trim().toLowerCase();
  const currentSlug = (request.nextUrl.searchParams.get("currentSlug") || "").trim().toLowerCase();
  const cfEnv = await getStudioCloudflareEnv();
  const baseDomain = getDisplayAppsBaseDomain(cfEnv);
  const configured = isStudioAppsDomainConfigured(cfEnv);

  const check = validateSlug(rawSlug);
  const cleanPreviewSlug = rawSlug.trim().toLowerCase() || "your-app";
  if (!check.ok) {
    return NextResponse.json(
      {
        success: true,
        available: false,
        valid: false,
        slug: rawSlug.trim().toLowerCase(),
        previewHost: configured ? `${cleanPreviewSlug}.${baseDomain}` : `app.dustswap.wtf/m/${cleanPreviewSlug}`,
        appsDomainConfigured: configured,
        error: check.error,
      },
      { status: 200 },
    );
  }

  try {
    const existing = await getMiniAppBySlug(check.slug);
    const ownedByCaller = Boolean(
      existing && owner && existing.ownerAddress.toLowerCase() === owner,
    );
    const editingSameApp = Boolean(ownedByCaller && currentSlug && currentSlug === check.slug);
    const available = !existing || editingSameApp;
    const error = !existing
      ? null
      : editingSameApp
        ? null
        : ownedByCaller
          ? `"${check.slug}" is already used by another of your apps.`
          : `"${check.slug}" is already claimed.`;
    return NextResponse.json({
      success: true,
      valid: true,
      available,
      ownedByCaller,
      slug: check.slug,
      previewHost: configured ? `${check.slug}.${baseDomain}` : `app.dustswap.wtf/m/${check.slug}`,
      appsDomainConfigured: configured,
      error,
    });
  } catch (err) {
    if (err instanceof MiniAppStoreError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: "Unable to check subdomain availability." }, { status: 500 });
  }
}
