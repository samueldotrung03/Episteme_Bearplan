import { describe, expect, it } from "vitest";
import { spanStart, visibleDayCount } from "./weekSpan";

describe("week span", () => {
  it("steps 7 / 5 / 3 / 1 days by the planner width", () => {
    expect([0, 1400, 1180, 1179, 860, 859, 560, 559, 300].map(visibleDayCount)).toEqual([7, 7, 7, 5, 5, 3, 3, 1, 1]);
  });
  it("centres the span on the selected day and clamps to the week", () => {
    expect(spanStart(7, 3, null)).toBe(0);
    expect(spanStart(5, 3, null)).toBe(1);
    expect(spanStart(5, 0, null)).toBe(0);
    expect(spanStart(5, 6, null)).toBe(2);
    expect(spanStart(3, 3, null)).toBe(2);
    expect(spanStart(3, 6, null)).toBe(4);
    expect(spanStart(3, -1, null)).toBe(0);
  });
  it("keeps a manual start only while the selected day is inside it", () => {
    expect(spanStart(3, 3, 3)).toBe(3);
    expect(spanStart(3, 1, 3)).toBe(0);
    expect(spanStart(5, 2, 9)).toBe(2);
  });
});
