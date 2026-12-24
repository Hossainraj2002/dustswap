import { NextRequest, NextResponse } from "next/server";
import { validateCustomDomain, validateSlug } from "@/lib/studio/miniAppTypes";
import {
  countActiveCustomDomains,
  createCfCustomHostname,
  deleteCfCustomHostname,
  getCloudflareSaasConfig,
  getMiniAppByCustomDomain,
  getMiniAppBySlug,
  getStudioCloudflareEnv,
  MiniAppStoreError,
  pollCfCustomHostname,
  updateMiniAppCustomDomain,
  verifyMiniAppWalletAuth,
} from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const slug = (request.nextUrl.searchParams.get("slug") || "").trim().toLowerCase();
  const slugCheck = validateSlug(slug);
  if (!slugCheck.ok) {
    return NextResponse.json({ success: false, error: slugCheck.error }, { status: 400 });
  }

  try {
    const [app, saasCfg, usedSlots] = await Promise.all([
      getMiniAppBySlug(slugCheck.slug),
      getCloudflareSaasConfig(),
      countActiveCustomDomains().catch(() => 0),
    ]);
    if (!app) {
      return NextResponse.json({ success: false, error: "Web app not found." }, { status: 404 });
    }

    if (app.cfHostnameId && saasCfg.configured) {
      const polled = await pollCfCustomHostname(app.cfHostnameId);
      const updated = await updateMiniAppCustomDomain({
        slug: app.slug,
        ownerAddress: app.ownerAddress,
        customDomain: app.customDomain,
        cfHostnameId: app.cfHostnameId,
        status: polled.status,
        verification: polled.verification,
      });
      return NextResponse.json({
        success: true,
        app: updated,
        cnameTarget: saasCfg.cnameTarget,
        byodConfigured: saasCfg.configured,
        customDomainsUsed: usedSlots,
        maxFreeCustomDomains: saasCfg.maxFreeSlots,
      });
    }

    return NextResponse.json({
      success: true,
      app,
      cnameTarget: saasCfg.cnameTarget,
      byodConfigured: saasCfg.configured,
      customDomainsUsed: usedSlots,
      maxFreeCustomDomains: saasCfg.maxFreeSlots,
    });
  } catch (err) {
    if (err instanceof MiniAppStoreError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: "Failed to check custom domain status." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const slugCheck = validateSlug(String(body.slug || ""));
    if (!slugCheck.ok) {
      return NextResponse.json({ success: false, error: slugCheck.error }, { status: 400 });
    }
    const cfEnv = await getStudioCloudflareEnv();
    const domainCheck = validateCustomDomain(String(body.customDomain || ""), cfEnv);
    if (!domainCheck.ok) {
      return NextResponse.json({ success: false, error: domainCheck.error }, { status: 400 });
    }

    const ownerAddress = await verifyMiniAppWalletAuth({
      action: "connect_domain",
      ownerAddress: String(body.ownerAddress || ""),
      slug: slugCheck.slug,
      issuedAt: Number(body.issuedAt || 0),
      signature: String(body.signature || ""),
      detail: domainCheck.domain,
    });

    const app = await getMiniAppBySlug(slugCheck.slug);
    if (!app) {
      return NextResponse.json(
        { success: false, error: "Save your web app first before attaching a custom domain." },
        { status: 404 },
      );
    }
    if (app.ownerAddress.toLowerCase() !== ownerAddress.toLowerCase()) {
      return NextResponse.json({ success: false, error: "You do not own this web app." }, { status: 403 });
    }

    const saasCheck = await getCloudflareSaasConfig();
    if (saasCheck.byodRequiresPro && !app.exclusiveBuilderUnlocked) {
      return NextResponse.json(
        {
          success: false,
          error: "Custom domains require Studio Pro on this app. Unlock Pro in Step 3 to connect your own domain.",
        },
        { status: 402 },
      );
    }

    const existingOnDomain = await getMiniAppByCustomDomain(domainCheck.domain);
    if (existingOnDomain && existingOnDomain.slug.toLowerCase() !== app.slug.toLowerCase()) {
      return NextResponse.json(
        { success: false, error: `${domainCheck.domain} is already linked to another web app.` },
        { status: 409 },
      );
    }

    // If replacing a previous custom hostname on the same app, free the old Cloudflare SaaS slot first
    if (app.cfHostnameId && app.customDomain !== domainCheck.domain) {
      await deleteCfCustomHostname(app.cfHostnameId);
    }

    const created = await createCfCustomHostname(domainCheck.domain);
    const updated = await updateMiniAppCustomDomain({
      slug: app.slug,
      ownerAddress,
      customDomain: domainCheck.domain,
      cfHostnameId: created.cfHostnameId,
      status: created.status,
      verification: created.verification,
    });

    const [saasCfg, usedSlots] = await Promise.all([
      getCloudflareSaasConfig(),
      countActiveCustomDomains().catch(() => 0),
    ]);

    return NextResponse.json({
      success: true,
      app: updated,
      cnameTarget: saasCfg.cnameTarget,
      customDomainsUsed: usedSlots,
      maxFreeCustomDomains: saasCfg.maxFreeSlots,
    });
  } catch (err) {
    if (err instanceof MiniAppStoreError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: "Failed to register custom domain." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const slugCheck = validateSlug(String(body.slug || ""));
    if (!slugCheck.ok) {
      return NextResponse.json({ success: false, error: slugCheck.error }, { status: 400 });
    }

    const ownerAddress = await verifyMiniAppWalletAuth({
      action: "remove_domain",
      ownerAddress: String(body.ownerAddress || ""),
      slug: slugCheck.slug,
      issuedAt: Number(body.issuedAt || 0),
      signature: String(body.signature || ""),
    });

    const app = await getMiniAppBySlug(slugCheck.slug);
    if (!app) {
      return NextResponse.json({ success: false, error: "Web app not found." }, { status: 404 });
    }
    if (app.ownerAddress.toLowerCase() !== ownerAddress.toLowerCase()) {
      return NextResponse.json({ success: false, error: "You do not own this web app." }, { status: 403 });
    }

    if (app.cfHostnameId) {
      await deleteCfCustomHostname(app.cfHostnameId);
    }

    const updated = await updateMiniAppCustomDomain({
      slug: app.slug,
      ownerAddress,
      customDomain: null,
      cfHostnameId: null,
      status: "none",
      verification: {},
    });

    return NextResponse.json({ success: true, app: updated });
  } catch (err) {
    if (err instanceof MiniAppStoreError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: "Failed to disconnect custom domain." }, { status: 500 });
  }
}
