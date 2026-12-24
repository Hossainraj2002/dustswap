import { NextRequest, NextResponse } from "next/server";
import { MAX_ASSET_BYTES, validateSlug } from "@/lib/studio/miniAppTypes";
import {
  getMiniAppBySlug,
  MiniAppStoreError,
  storeMiniAppAsset,
  verifyMiniAppWalletAuth,
} from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

const ALLOWED_KINDS = new Set(["icon", "hero", "splash"]);

function detectImageType(bytes: Uint8Array): { contentType: string; ext: string } | null {
  if (bytes.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { contentType: "image/png", ext: "png" };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: "image/jpeg", ext: "jpg" };
  }
  // WebP: RIFF .... WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { contentType: "image/webp", ext: "webp" };
  }
  return null;
}

async function shortSha256Hex(bytes: Uint8Array): Promise<string> {
  const buf = new Uint8Array(bytes).buffer;
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .slice(0, 6)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function POST(request: NextRequest) {
  try {
    const form = await request.formData();
    const kind = String(form.get("kind") || "").toLowerCase();
    if (!ALLOWED_KINDS.has(kind)) {
      return NextResponse.json({ success: false, error: "Invalid asset kind." }, { status: 400 });
    }

    const slugCheck = validateSlug(String(form.get("slug") || ""));
    if (!slugCheck.ok) {
      return NextResponse.json({ success: false, error: slugCheck.error }, { status: 400 });
    }
    const slug = slugCheck.slug;

    const rawAuthDetail = String(form.get("authDetail") || kind).trim().toLowerCase();
    const authDetail = rawAuthDetail === "bundle" ? "bundle" : kind;

    const ownerAddress = await verifyMiniAppWalletAuth({
      action: "upload_asset",
      ownerAddress: String(form.get("ownerAddress") || ""),
      slug,
      issuedAt: Number(form.get("issuedAt") || 0),
      signature: String(form.get("signature") || ""),
      detail: authDetail,
    });

    const existing = await getMiniAppBySlug(slug);
    if (existing && existing.ownerAddress.toLowerCase() !== ownerAddress.toLowerCase()) {
      return NextResponse.json({ success: false, error: "This subdomain belongs to another wallet." }, { status: 403 });
    }

    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, error: "Missing image file." }, { status: 400 });
    }
    if (file.size <= 0 || file.size > MAX_ASSET_BYTES) {
      return NextResponse.json(
        {
          success: false,
          error: `Image must be under ${Math.round(MAX_ASSET_BYTES / 1024)} KB to keep hosting 100% free.`,
        },
        { status: 413 },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const detected = detectImageType(bytes);
    if (!detected) {
      return NextResponse.json(
        { success: false, error: "Only PNG, JPEG, or WebP images are allowed." },
        { status: 400 },
      );
    }

    const hash = await shortSha256Hex(bytes);
    const key = `apps/${slug}/${kind}-${hash}.${detected.ext}`;
    const stored = await storeMiniAppAsset({
      key,
      bytes,
      contentType: detected.contentType,
    });

    return NextResponse.json({
      success: true,
      url: stored.publicUrl,
      storage: stored.storage,
      bytes: bytes.length,
    });
  } catch (err) {
    if (err instanceof MiniAppStoreError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[studio-api/upload] error:", err);
    return NextResponse.json({ success: false, error: "Failed to upload asset." }, { status: 500 });
  }
}
