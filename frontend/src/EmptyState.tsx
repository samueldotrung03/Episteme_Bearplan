export const NO_DATA_RECORDED = "No data recorded";

/** Shared empty copy for recorded-data panels. Loading and error stay in the caller. */
export function EmptyState({ hint, className }: { hint: string; className?: string }) {
  return <div className={["empty-state", className].filter(Boolean).join(" ")}>
    <p className="empty-state-title">{NO_DATA_RECORDED}</p>
    <p className="empty-state-hint">{hint}</p>
  </div>;
}
