export type TreeStage = "seedling" | "sapling" | "mature";
export type TreeVariant = "narrow" | "balanced" | "broad";

const VARIANTS = ["narrow", "balanced", "broad"] as const;

/** FNV-1a 32-bit over the code units of the id. Unsigned modulo 3. */
export function variantForTreeId(id: string): TreeVariant {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return VARIANTS[(hash >>> 0) % 3];
}
