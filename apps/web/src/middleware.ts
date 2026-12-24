import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  MAINTENANCE_BYPASS_COOKIE_NAME,
  maintenanceBypassConfigured,
  verifyMaintenanceBypassToken,
} from "@/lib/maintenanceBypassToken";
import {
  getStudioAppsBaseDomain,
  isMainDustswapHost,
  normalizeHost,
} from "@/lib/studio/miniAppTypes";

const PUBLIC_FILE = /\.[^/]+$/;

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const rawHost =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.hostname;
  const host = normalizeHost(rawHost);

  // Direct preview route `/m/<slug>` on main/localhost host still receives tenant metadata isolation
  if (pathname.startsWith("/m/")) {
    const reqHeaders = new Headers(request.headers);
    reqHeaders.set("x-dustswap-tenant", "1");
    return NextResponse.next({ request: { headers: reqHeaders } });
  }

  // Multi-tenant routing for dedicated second domain (*.<STUDIO_APPS_DOMAIN>) and BYOD custom hostnames
  if (host && !isMainDustswapHost(host)) {
    const studioBaseDomain = getStudioAppsBaseDomain();
    if (studioBaseDomain && host === studioBaseDomain) {
      return NextResponse.redirect("https://app.dustswap.wtf/studio?tab=publish", 302);
    }

    const reqHeaders = new Headers(request.headers);
    reqHeaders.set("x-dustswap-tenant", "1");
    reqHeaders.set("x-dustswap-tenant-host", host);

    if (
      pathname.startsWith("/_next/") ||
      pathname.startsWith("/api/") ||
      pathname.startsWith("/studio-api/") ||
      pathname.startsWith("/.well-known/") ||
      PUBLIC_FILE.test(pathname) ||
      pathname === "/favicon.ico" ||
      pathname === "/robots.txt" ||
      pathname === "/sitemap.xml"
    ) {
      return NextResponse.next({ request: { headers: reqHeaders } });
    }

    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = `/m/${encodeURIComponent(host)}`;
    return NextResponse.rewrite(rewriteUrl, { request: { headers: reqHeaders } });
  }

  if (process.env.MAINTENANCE_MODE !== "1") {
    return NextResponse.next();
  }

  if (
    pathname === "/maintenance" ||
    pathname.startsWith("/_next/") ||
    PUBLIC_FILE.test(pathname) ||
    pathname === "/favicon.ico" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml"
  ) {
    return NextResponse.next();
  }

  const secret = process.env.MAINTENANCE_BYPASS_SECRET;
  if (maintenanceBypassConfigured(secret)) {
    const cookieToken = request.cookies.get(MAINTENANCE_BYPASS_COOKIE_NAME)?.value;
    const verified = await verifyMaintenanceBypassToken(cookieToken, secret);
    if (verified.ok) {
      return NextResponse.next();
    }
  }

  const url = request.nextUrl.clone();
  url.pathname = "/maintenance";
  url.search = "";

  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|studio-api|_next|\\.well-known|.*\\..*).*)"],
};
