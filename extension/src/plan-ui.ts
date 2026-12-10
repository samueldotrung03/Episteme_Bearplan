import type { PageField, PlanField } from "./types";

export type BadgeName = "Profile" | "Saved answer" | "Needs AI" | "Answer yourself" | "Attach manually";

export function badgeFor(field: Pick<PageField, "type">, plan: Pick<PlanField, "source" | "needs_ai" | "note">): BadgeName {
  const note = (plan.note ?? "").toLowerCase();
  if (field.type === "file" || note.includes("attach")) return "Attach manually";
  if (note.includes("yourself")) return "Answer yourself";
  if (plan.needs_ai) return "Needs AI";
  if (plan.source === "profile") return "Profile";
  if (plan.source === "saved_answer") return "Saved answer";
  return "Answer yourself";
}

export function valueToText(value: PlanField["value"]): string {
  if (value == null) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.join(", ");
  return value;
}

/** Checked when BearPlans proposed something the extension can write. */
export function defaultIncluded(field: Pick<PageField, "type">, plan: PlanField): boolean {
  const badge = badgeFor(field, plan);
  if (badge === "Attach manually" || badge === "Answer yourself") return false;
  if (typeof plan.value === "boolean") return plan.value;
  return valueToText(plan.value).trim().length > 0;
}
