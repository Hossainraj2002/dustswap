import { NextResponse } from "next/server";
import { proxyDustSweepRequest } from "../../proxy";

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ address: string }> },
) {
  const { address } = await context.params;
  if (!EVM_ADDRESS_RE.test(address)) {
    return NextResponse.json({ error: "Invalid wallet address" }, { status: 400 });
  }

  const incomingUrl = new URL(request.url);
  const chainId = incomingUrl.searchParams.get("chainId");
  const query =
    chainId && /^\d+$/.test(chainId)
      ? `?chainId=${encodeURIComponent(chainId)}`
      : "";

  return proxyDustSweepRequest(
    request,
    `/api/dustsweep/tokens/${address.toLowerCase()}${query}`,
  );
}
