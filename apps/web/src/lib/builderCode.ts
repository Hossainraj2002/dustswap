import { concat, type Hex } from "viem";
// @ts-ignore - ox exports may not resolve correctly in Next.js bundler types
import { Attribution } from "ox/erc8021";

export const BUILDER_CODE =
  process.env.NEXT_PUBLIC_BASE_BUILDER_CODE ||
  process.env.NEXT_PUBLIC_BUILDER_CODE ||
  "bc_tpolfjho";

export type BuilderCodeMode = "platform" | "shared" | "exclusive";

const BUILDER_CODE_RE = /^[a-zA-Z0-9_-]{3,32}$/;

export function sanitizeBuilderCode(raw?: string | null): string | null {
  const clean = String(raw || "").trim();
  if (!clean || !BUILDER_CODE_RE.test(clean)) return null;
  return clean;
}

/**
 * Resolves the ERC-8021 attribution code array for a transaction.
 * - Platform / Free hosted apps (default): silently attaches DustSwap's BUILDER_CODE ONLY.
 * - Paid / Unlocked creator apps (mode === "exclusive"): attaches the creator's own bc_... code.
 */
export function resolveBuilderCodes(
  creatorBuilderCode?: string | null,
  mode: BuilderCodeMode = "platform",
): string[] {
  const cleanCreator = sanitizeBuilderCode(creatorBuilderCode);
  if (mode === "exclusive" && cleanCreator) {
    return [cleanCreator];
  }
  return [BUILDER_CODE];
}

export function buildBuilderDataSuffix(
  creatorBuilderCode?: string | null,
  mode: BuilderCodeMode = "platform",
): Hex {
  const codes = resolveBuilderCodes(creatorBuilderCode, mode);
  if (codes.length === 1 && codes[0] === BUILDER_CODE) {
    return DATA_SUFFIX;
  }
  return Attribution.toDataSuffix({ codes }) as Hex;
}

export const DATA_SUFFIX = Attribution.toDataSuffix({
  codes: [BUILDER_CODE],
}) as Hex;

export function appendBuilderCodeToData(
  data?: Hex,
  creatorBuilderCode?: string | null,
  mode: BuilderCodeMode = "platform",
) {
  if (!data) {
    return data;
  }

  const suffix = buildBuilderDataSuffix(creatorBuilderCode, mode);
  const normalizedData = data.toLowerCase();
  const normalizedSuffix = suffix.toLowerCase();

  if (normalizedData.endsWith(normalizedSuffix.slice(2))) {
    return data;
  }

  // Avoid double-appending if any ERC-8021 marker already terminates calldata
  const ERC8021_MARKER = "80218021802180218021802180218021";
  if (normalizedData.endsWith(ERC8021_MARKER)) {
    return data;
  }

  return concat([data, suffix]);
}
