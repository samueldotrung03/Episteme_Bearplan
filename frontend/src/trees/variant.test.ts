import { variantForTreeId } from "./variant";

const vectors: [string, "narrow" | "balanced" | "broad"][] = [
  ["3f1c0b2e-7a64-4d11-9c2e-6b8a1d0e4f77", "broad"],
  ["shop-pine", "balanced"],
  ["shop-birch", "narrow"],
  ["shop-oak", "balanced"],
  ["shop-cherry", "narrow"],
  ["tree-1", "broad"],
  ["tree-2", "balanced"],
  ["birch", "broad"],
  ["oak", "broad"],
  ["cherry", "balanced"],
  ["pine-1", "broad"],
  ["new-tree", "balanced"],
  ["550e8400-e29b-41d4-a716-446655440000", "narrow"],
  ["", "balanced"],
];

test.each(vectors)("variantForTreeId(%j) is %s", (id, variant) => {
  expect(variantForTreeId(id)).toBe(variant);
});
