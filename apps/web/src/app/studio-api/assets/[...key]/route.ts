import { NextRequest, NextResponse } from "next/server";
import { readMiniAppAsset } from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ key: string[] }> },
) {
  const { key } = await context.params;
  const joined = Array.isArray(key) ? key.join("/") : "";
  const asset = await readMiniAppAsset(joined);
  if (!asset) {
    return new NextResponse("Not Found", { status: 404 });
  }
  const body = new Uint8Array(asset.bytes);
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": asset.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
