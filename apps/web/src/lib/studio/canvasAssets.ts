import { STUDIO_THEMES, type StudioThemeKey } from "@/lib/studio/config";

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function getMonogram(appName: string): string {
  const words = appName
    .trim()
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "DS";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    let last = lines[maxLines - 1];
    while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    if (words.join(" ").length > lines.join(" ").length) {
      lines[maxLines - 1] = `${last.replace(/[.,;:\s]+$/, "")}…`;
    }
  }
  return lines;
}

/**
 * Generates a crisp 1024x1024 Base.dev / Farcaster compliant App Icon PNG directly in the browser.
 * Zero Railway CPU, zero server image rendering cost!
 */
export async function renderStudioIconPngBlob(opts: {
  appName: string;
  tagline?: string;
  theme: StudioThemeKey;
  accentColor?: string;
}): Promise<Blob> {
  const palette = STUDIO_THEMES[opts.theme] || STUDIO_THEMES.cobalt;
  const accent = /^#[0-9a-fA-F]{6}$/.test(opts.accentColor || "") ? opts.accentColor! : palette.accent;
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable in this browser.");

  // Base paper/obsidian backdrop
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle architectural grid lines
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.45;
  for (let i = 128; i < 1024; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 1024);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(1024, i);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Inner editorial frame card
  drawRoundedRect(ctx, 96, 96, 832, 832, 168);
  ctx.fillStyle = palette.card;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  // Accent emblem tile
  drawRoundedRect(ctx, 212, 192, 600, 500, 112);
  ctx.fillStyle = accent;
  ctx.fill();

  // Subtle inner hairline
  drawRoundedRect(ctx, 232, 212, 560, 460, 94);
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Editorial Monogram
  const monogram = getMonogram(opts.appName || "Onchain App");
  ctx.fillStyle = "#FCFBF8";
  ctx.font = "700 280px Georgia, 'Times New Roman', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(monogram, 512, 456);

  // Bottom app label pill
  const footerLabel = (opts.appName || "ONCHAIN APP").trim().slice(0, 20).toUpperCase();
  ctx.fillStyle = palette.ink;
  ctx.font = "700 44px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(footerLabel, 512, 792);

  // Tiny accent dot
  ctx.beginPath();
  ctx.arc(512, 856, 10, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed to encode 1024x1024 icon PNG."));
    }, "image/png");
  });
}

/**
 * Generates a crisp 1200x630 Hero / OG / Feed Embed PNG directly in the browser.
 */
export async function renderStudioHeroPngBlob(opts: {
  appName: string;
  subtitle: string;
  domainLabel: string;
  categoryLabel: string;
  builderCode?: string | null;
  theme: StudioThemeKey;
  accentColor?: string;
}): Promise<Blob> {
  const palette = STUDIO_THEMES[opts.theme] || STUDIO_THEMES.cobalt;
  const accent = /^#[0-9a-fA-F]{6}$/.test(opts.accentColor || "") ? opts.accentColor! : palette.accent;
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable in this browser.");

  // Warm paper / obsidian background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, 1200, 630);

  // Subtle dot grid
  ctx.fillStyle = palette.border;
  for (let x = 48; x < 1200; x += 48) {
    for (let y = 48; y < 630; y += 48) {
      ctx.beginPath();
      ctx.arc(x, y, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Main editorial surface
  drawRoundedRect(ctx, 48, 44, 1104, 542, 34);
  ctx.fillStyle = palette.card;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  // Top accent hairline bar
  drawRoundedRect(ctx, 48, 44, 1104, 12, 6);
  ctx.fillStyle = accent;
  ctx.fill();

  // Category pill
  const pillText = `${opts.categoryLabel || "ONCHAIN APP"} · BUILT ON BASE`.toUpperCase();
  ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  const pillW = Math.min(480, ctx.measureText(pillText).width + 44);
  drawRoundedRect(ctx, 96, 98, pillW, 42, 21);
  ctx.fillStyle = palette.soft;
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(pillText, 118, 120);

  // Right emblem badge
  drawRoundedRect(ctx, 886, 122, 210, 210, 44);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.fillStyle = "#FCFBF8";
  ctx.font = "700 96px Georgia, 'Times New Roman', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(getMonogram(opts.appName || "App"), 991, 232);

  // Title (Editorial serif)
  ctx.fillStyle = palette.ink;
  ctx.font = "700 66px Georgia, 'Times New Roman', serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const titleLines = wrapTextLines(ctx, opts.appName || "My Base Web App", 740, 2);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, 96, 174 + idx * 76);
  });

  // Subtitle
  const subStartY = 174 + titleLines.length * 76 + 18;
  ctx.fillStyle = palette.muted;
  ctx.font = "500 28px system-ui, -apple-system, 'Segoe UI', sans-serif";
  const subLines = wrapTextLines(
    ctx,
    opts.subtitle || "Live onchain web app built on Base.",
    740,
    2,
  );
  subLines.forEach((line, idx) => {
    ctx.fillText(line, 96, subStartY + idx * 38);
  });

  // Footer divider
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(96, 488);
  ctx.lineTo(1104, 488);
  ctx.stroke();

  // Footer domain + builder badge
  ctx.fillStyle = palette.ink;
  ctx.font = "700 24px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText((opts.domainLabel || "app.dustswap.wtf").slice(0, 44), 96, 536);

  const rightFooter = "BUILT ON BASE · LIVE ONCHAIN";
  ctx.fillStyle = accent;
  ctx.textAlign = "right";
  ctx.fillText(rightFooter, 1104, 536);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed to encode 1200x630 hero PNG."));
    }, "image/png");
  });
}

/**
 * Center-crops & resizes any user-selected image file in the browser to exact dimensions
 * (e.g. 1024x1024 icon or 1200x630 hero) and compresses under 350 KB before R2 upload.
 */
export async function resizeImageFileToPngOrJpegBlob(
  file: File,
  targetWidth: number,
  targetHeight: number,
  maxBytes = 340_000,
): Promise<{ blob: Blob; contentType: "image/png" | "image/jpeg" | "image/webp" }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read selected image file."));
      el.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable.");

    // Cover crop
    const srcRatio = img.width / img.height;
    const dstRatio = targetWidth / targetHeight;
    let sx = 0;
    let sy = 0;
    let sw = img.width;
    let sh = img.height;
    if (srcRatio > dstRatio) {
      sw = img.height * dstRatio;
      sx = (img.width - sw) / 2;
    } else {
      sh = img.width / dstRatio;
      sy = (img.height - sh) / 2;
    }

    ctx.fillStyle = "#F4EFE6";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);

    const pngBlob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
    if (pngBlob && pngBlob.size <= maxBytes) {
      return { blob: pngBlob, contentType: "image/png" };
    }
    const webpBlob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.88));
    if (webpBlob && webpBlob.size <= maxBytes) {
      return { blob: webpBlob, contentType: "image/webp" };
    }
    const jpgBlob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (jpgBlob && jpgBlob.size <= maxBytes) {
      return { blob: jpgBlob, contentType: "image/jpeg" };
    }
    const jpgSmall = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.68));
    if (!jpgSmall) throw new Error("Failed to compress image.");
    return { blob: jpgSmall, contentType: "image/jpeg" };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
