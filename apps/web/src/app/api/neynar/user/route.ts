import { NextResponse } from 'next/server';
import { maintenanceBypassHeadersFromRequest } from '@/lib/maintenanceForward';

const DEFAULT_API_URL = "http://localhost:3001";

// Lightweight per-IP throttle to stop enumeration of Farcaster profiles and
// abuse of the (rate-limited, billable) Neynar API key via this proxy.
const NEYNAR_RATE_LIMIT = 60;
const NEYNAR_RATE_WINDOW_MS = 60_000;
const NEYNAR_RATE_MAX_KEYS = 5_000;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const neynarRateCounters = new Map<string, { count: number; expiresAt: number }>();

function getClientIp(request: Request) {
  const cf = request.headers.get('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const real = request.headers.get('x-real-ip')?.trim();
  if (real) return real;
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'unknown';
}

function isRateLimited(ip: string) {
  const now = Date.now();
  if (neynarRateCounters.size > NEYNAR_RATE_MAX_KEYS) {
    for (const [key, entry] of neynarRateCounters) {
      if (entry.expiresAt <= now) {
        neynarRateCounters.delete(key);
      }
    }
    if (neynarRateCounters.size > NEYNAR_RATE_MAX_KEYS) {
      const oldestKey = neynarRateCounters.keys().next().value;
      if (oldestKey !== undefined) {
        neynarRateCounters.delete(oldestKey);
      }
    }
  }
  const existing = neynarRateCounters.get(ip);
  if (!existing || existing.expiresAt <= now) {
    neynarRateCounters.set(ip, { count: 1, expiresAt: now + NEYNAR_RATE_WINDOW_MS });
    return false;
  }
  if (existing.count >= NEYNAR_RATE_LIMIT) {
    return true;
  }
  existing.count += 1;
  return false;
}

// Reject cross-origin browser callers. Same-origin GET fetches omit the Origin
// header, so a present-but-mismatched Origin is the abuse signal.
function isCrossOrigin(request: Request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).host !== request.headers.get('host');
  } catch {
    return true;
  }
}

function getPointsApiUrl(path = "") {
  const baseUrl = (process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL)
    .replace(/\/+$/, "")
    .replace(/\/api(?:\/.*)?$/, "");

  return `${baseUrl}/api/points${path}`;
}

export async function GET(request: Request) {
  if (isCrossOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  if (isRateLimited(getClientIp(request))) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const rawAddress = searchParams.get('address')?.trim();

  if (!rawAddress || !EVM_ADDRESS_RE.test(rawAddress)) {
    return NextResponse.json({ error: 'Valid wallet address is required' }, { status: 400 });
  }
  const address = rawAddress.toLowerCase();

  const apiKey = process.env.NEYNAR_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: 'Neynar API key not configured' }, { status: 500 });
  }

  try {
    const response = await fetch(
      `https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${encodeURIComponent(address)}`,
      {
        headers: {
          accept: 'application/json',
          api_key: apiKey,
        },
      }
    );

    if (!response.ok) {
      return NextResponse.json(
        { error: 'Failed to fetch user profile' },
        { status: response.status === 404 ? 404 : 502 }
      );
    }

    const data = await response.json();
    
    // Make sure we have a valid profile
    const profile = data[address.toLowerCase()]?.[0] || data[address]?.[0];
    
    if (!profile) {
       return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const maintHeaders = await maintenanceBypassHeadersFromRequest(request);
    await fetch(getPointsApiUrl("/profile-cache"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...maintHeaders,
      },
      body: JSON.stringify({
        address,
        fid: String(profile.fid ?? ""),
        username: profile.username ?? null,
        displayName: profile.display_name ?? null,
        pfpUrl: profile.pfp_url ?? null,
      }),
      cache: "no-store",
    }).catch((cacheError) => {
      console.error("Failed to cache Neynar profile:", cacheError);
      return null;
    });

    return NextResponse.json(profile);
  } catch (error) {
    console.error('Neynar API error:', error);
    return NextResponse.json({ error: 'Failed to fetch user profile' }, { status: 500 });
  }
}
