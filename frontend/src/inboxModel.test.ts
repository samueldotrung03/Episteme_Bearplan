import { expect, test } from "vitest";
import type { Task } from "./api";
import { dayLabel, formOf, linkableTasks, restoreDraft, shorten, suggestParts, suggestTitle } from "./inboxModel";

test("suggests parts from lines, then semicolons, then commas", () => {
  expect(suggestParts("Finish Q3, ask about lab, save coding idea")).toEqual(["Finish Q3", "ask about lab", "save coding idea"]);
  expect(suggestParts("Milk, eggs, and bread")).toEqual(["Milk", "eggs", "bread"]);
  expect(suggestParts("Read ch. 1, 2; email Ana; ")).toEqual(["Read ch. 1, 2", "email Ana"]);
  expect(suggestParts("One, two\n\n  Three; four  ")).toEqual(["One, two", "Three; four"]);
});

test("one thought stays whole beside an empty part", () => {
  expect(suggestParts(" Call the 1,200-seat hall ")).toEqual(["Call the 1,200-seat hall", ""]);
});

test("past twenty parts the last one keeps the rest, so no text is lost", () => {
  const words = Array.from({ length: 23 }, (_, index) => `t${index + 1}`);
  const parts = suggestParts(words.join("\n"));
  expect(parts).toHaveLength(20);
  expect(parts[19]).toBe("t20\nt21\nt22\nt23");
});

test("a title is one line, cut at the limit by characters", () => {
  expect(suggestTitle("  Two\n lines ")).toEqual({ title: "Two lines", cut: false });
  const long = suggestTitle("🌲".repeat(201));
  expect([...long.title]).toHaveLength(200);
  expect(long.cut).toBe(true);
});

test("restoring text never replaces a different draft", () => {
  expect(restoreDraft("", "old")).toBe("old");
  expect(restoreDraft("old ", "old")).toBe("old ");
  expect(restoreDraft("new", "old")).toBe("new\nold");
  expect(restoreDraft("new\nold", "old")).toBe("new\nold");
});

test("only unfinished leaf tasks can be linked", () => {
  const task = (id: string, over: Partial<Task>) => ({ id, completed: false, subtask_count: 0, ...over }) as Task;
  expect(linkableTasks([task("a", {}), task("b", { completed: true }), task("c", { subtask_count: 2 })]).map(({ id }) => id)).toEqual(["a"]);
});

test("a decision turns back into the form values that made it", () => {
  const base = { operation_id: "x", expected_revision: 1 };
  expect(formOf({ ...base, action: "create", title: "T" })).toEqual({ kind: "create", draft: { title: "T", day: "", due: "", estimate: "" } });
  expect(formOf({ ...base, action: "park" })).toBeNull();
});

test("labels are short", () => {
  expect(dayLabel("2030-01-04")).toBe("Fri, Jan 4");
  expect(dayLabel("2030-01-04", false)).toBe("Jan 4");
  expect(shorten("abcdef", 4)).toBe("abc…");
});

test("suggested parts never outgrow the original text", () => {
  const text = Array.from({ length: 1000 }, () => "a").join(";");
  const parts = suggestParts(text);
  expect(parts).toHaveLength(20);
  expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(2000);
});
