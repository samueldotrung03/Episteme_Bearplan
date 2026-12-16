/** How many day columns Plan › Week shows for the planner's own width (each column stays >= ~160px). */
export type SpanCount = 1 | 3 | 5 | 7;

export const SPAN_MIN_WIDTH = { seven: 1180, five: 860, three: 560 } as const;

/** Width 0 means "not measured" (first paint, tests): show the full week. */
export function visibleDayCount(width: number): SpanCount {
  if (!width) return 7;
  if (width >= SPAN_MIN_WIDTH.seven) return 7;
  if (width >= SPAN_MIN_WIDTH.five) return 5;
  if (width >= SPAN_MIN_WIDTH.three) return 3;
  return 1;
}

/**
 * First visible index (0..7-count) for a span of `count` days. A manual start (from the
 * earlier/later buttons) wins while the selected day is still inside it; otherwise the span is
 * centred on the selected day (clamped to the week).
 */
export function spanStart(count: number, selectedIndex: number, manualStart: number | null): number {
  const last = Math.max(0, 7 - count);
  if (count >= 7) return 0;
  const selected = selectedIndex < 0 ? 0 : selectedIndex;
  if (manualStart !== null) {
    const start = Math.min(last, Math.max(0, manualStart));
    if (selected >= start && selected < start + count) return start;
  }
  return Math.min(last, Math.max(0, selected - Math.floor(count / 2)));
}
