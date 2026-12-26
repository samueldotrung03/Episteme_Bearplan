import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { AssistantGoalCard, AssistantGoalRow } from "./api";
import { AssistantPlanCard, PLAN_READY, type PlanCardState } from "./AssistantPlanCard";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const dayName = (day: string, weekday: "long" | "short") =>
  new Intl.DateTimeFormat(undefined, { weekday, month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

// Fixed days, away from this computer's own date: the card must use the day it is given.
const today = "2026-03-10";
const tomorrow = "2026-03-11";
const yesterday = "2026-03-09";
const row = (index: number, summary: string, day: string, extra: Partial<AssistantGoalRow> = {}): AssistantGoalRow =>
  ({ index, summary, day, suggested: false, no_estimate: false, late: false, moved_from: null, project_name: "Biology", ...extra });
const card: AssistantGoalCard = {
  id: "card 1", kind: "goal_card", title: "Plan for this week", undoable: true,
  rows: [
    row(0, "Plan Lab", tomorrow, { no_estimate: true }),
    row(1, "Plan Essay", today, { late: true, overdue: true, moved_from: yesterday }),
    row(2, "Create Outline", tomorrow, { suggested: true, project_name: "History" }),
  ],
  notes: { late: ["Essay was due yesterday"], did_not_fit: ["Reading"], left: ["Lecture has a fixed time"], google: true, undo: "Undo reverses all of it." },
};

type Sent = { url: string; body: { rows: number[]; operation_id: string; undo_operation_id?: string } };
const saved = ({ body }: Sent) => json({ operation_id: body.operation_id, kind: "change_list", summary: "Saved", applied_at: "x", undoable: true, replayed: false });
const undone = () => json({ operation_id: "u", action_operation_id: "a", undone_at: "y", summary: "Undid", replayed: false });
const refuse = (code: number, message: string) => () => json({ error: { code: "x", message } }, code);

function show(shown: AssistantGoalCard = card, ...answers: ((sent: Sent) => Response | Promise<Response>)[]) {
  const sent: Sent[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    sent.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return answers[sent.length - 1](sent.at(-1)!);
  });
  const changed = vi.fn();
  function Page() {
    const [state, setState] = useState<PlanCardState>(PLAN_READY);
    return <AssistantPlanCard card={shown} today={today} state={state} update={setState} onChanged={changed} />;
  }
  render(<Page />);
  return { user: userEvent.setup(), sent, changed };
}
const applyButton = () => screen.getByRole("button", { name: /^Apply/ });
const box = (name: string) => screen.getByRole("checkbox", { name });

test("rows sit under day headings in date order, with today marked and every row ticked", () => {
  show();
  expect(screen.getByRole("heading", { level: 3, name: "Plan for this week" })).toBeVisible();
  const first = `Today · ${dayName(today, "long")}`;
  const second = dayName(tomorrow, "long");
  expect(screen.getAllByRole("group").map((group) => within(group).getByRole("heading", { level: 4 }).textContent)).toEqual([first, second]);
  expect(within(screen.getByRole("group", { name: first })).getAllByRole("checkbox")).toEqual([box("Plan Essay")]);
  expect(within(screen.getByRole("group", { name: second })).getAllByRole("checkbox")).toEqual([box("Plan Lab"), box("Create Outline")]);
  for (const item of screen.getAllByRole("checkbox")) expect(item).toBeChecked();
});

test("no day is marked as today when the service's day is unknown", () => {
  const now = new Date();
  const clock = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
  render(<AssistantPlanCard card={{ ...card, rows: [row(0, "Plan Lab", clock)] }} state={PLAN_READY} update={() => {}} />);
  expect(screen.getByRole("heading", { level: 4, name: dayName(clock, "long") })).toBeVisible();
  expect(screen.queryByText(/Today/)).not.toBeInTheDocument();
});

test("a passed deadline and a day after the deadline read differently", () => {
  show({ ...card, rows: [row(0, "Both", today, { late: true, overdue: true }), row(1, "Passed", today, { overdue: true }), row(2, "After", today, { late: true })] });
  expect(box("Both")).toHaveAccessibleDescription("Biology Already late");
  expect(box("Passed")).toHaveAccessibleDescription("Biology Already late");
  expect(box("After")).toHaveAccessibleDescription("Biology After its deadline");
});

test("the count shows only while a row is unticked", async () => {
  const { user } = show();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  await user.click(box("Plan Lab"));
  expect(screen.getByRole("status")).toHaveTextContent("2 of 3 selected");
  await user.click(box("Plan Lab"));
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

test("sentences about the week's budget have their own list", () => {
  show({ ...card, notes: { ...card.notes, over_budget: ["Biology is 2 h over."] } });
  expect(screen.getByRole("list", { name: "Over the weekly budget" })).toHaveTextContent("Biology is 2 h over.");
});

test("a row names its project and its marks", () => {
  show();
  expect(box("Plan Lab")).toHaveAccessibleDescription("Biology No estimate, counted as 30 min");
  expect(box("Plan Essay")).toHaveAccessibleDescription(`Biology Already late Moved from ${dayName(yesterday, "short")}`);
  expect(box("Create Outline")).toHaveAccessibleDescription("History Suggested");
});

test("notes are short lists; empty ones and the Google line are left out", () => {
  show();
  expect(screen.getByRole("list", { name: "Already late" })).toHaveTextContent("Essay was due yesterday");
  expect(screen.getByRole("list", { name: "Did not fit" })).toHaveTextContent("Reading");
  expect(screen.getByRole("list", { name: "Left as it is" })).toHaveTextContent("Lecture has a fixed time");
  expect(screen.getByText("New tasks are also sent to Google.")).toBeVisible();
  expect(screen.getByText("Undo reverses all of it.")).toBeVisible();
});

test("a plan without notes shows none", () => {
  show({ ...card, notes: { late: [], did_not_fit: [], left: [], google: false } });
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  expect(screen.queryByText(/Google/)).not.toBeInTheDocument();
});

test("tasks cut off by the row limit are listed last, with what to do about them", () => {
  show({ ...card, notes: { ...card.notes, more: ["Read chapter 4", "Email Ana"] } });
  const list = screen.getByRole("list", { name: "Not shown" });
  expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Read chapter 4", "Email Ana"]);
  expect(screen.getByText("2 more. Apply this plan, then ask again.")).toBeVisible();
  expect(screen.getAllByRole("list").at(-1)).toBe(list);
});

test("nothing is said about cut-off tasks when there are none", () => {
  show({ ...card, notes: { ...card.notes, more: [] } });
  expect(screen.queryByText("Not shown")).not.toBeInTheDocument();
});

test("titles and notes are plain text, inside the classes that wrap long words", () => {
  const long = `<b>${"x".repeat(200)}</b>`;
  show({ ...card, title: long, rows: [row(0, long, today)], notes: { left: [long], more: [long], undo: long } });
  expect(screen.getByRole("heading", { level: 3, name: long })).toBeVisible();
  expect(screen.getByRole("article").querySelector("b")).toBeNull();
  expect(box(long).closest("label")!.querySelector(".ask-plan-text")).toHaveTextContent(long);
  for (const name of ["Left as it is", "Not shown"]) {
    const list = screen.getByRole("list", { name });
    expect(list).toHaveTextContent(long);
    expect(list.closest(".ask-plan-note")).not.toBeNull();
  }
});

test("Apply counts and sends only the ticked rows, then Undo reverses them", async () => {
  const { user, sent, changed } = show(card, saved, undone);
  expect(applyButton()).toHaveTextContent("Apply 3 changes");
  await user.click(box("Plan Lab"));
  expect(applyButton()).toHaveTextContent("Apply 2 changes");
  expect(screen.getByRole("status")).toHaveTextContent("2 of 3 selected");
  await user.click(applyButton());
  const undo = await screen.findByRole("button", { name: "Undo" });
  expect(sent[0].url).toBe("/api/assistant/cards/card%201/apply");
  expect(sent[0].body).toEqual({ rows: [1, 2], operation_id: expect.any(String) });
  expect(screen.getByRole("status")).toHaveTextContent("2 changes saved together.");
  expect(changed).toHaveBeenCalledTimes(1);
  for (const item of screen.getAllByRole("checkbox")) expect(item).toBeDisabled();
  await waitFor(() => expect(undo).toHaveFocus());
  await user.click(undo);
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Undone. The earlier saved state was restored."));
  expect(sent[1].url).toBe(`/api/assistant/actions/${sent[0].body.operation_id}/undo`);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveFocus();
});

test("Apply is off with no row ticked", async () => {
  const { user, sent } = show();
  for (const item of screen.getAllByRole("checkbox")) await user.click(item);
  expect(applyButton()).toBeDisabled();
  await user.click(box("Create Outline"));
  expect(applyButton()).toBeEnabled();
  expect(applyButton()).toHaveTextContent("Apply 1 change");
  expect(sent).toHaveLength(0);
});

test("Apply is off while it is saving", async () => {
  let finish = (_response: Response) => {};
  const { user, sent } = show(card, () => new Promise<Response>((resolve) => { finish = resolve; }));
  await user.click(applyButton());
  expect(screen.getByRole("button", { name: "Applying…" })).toBeDisabled();
  finish(saved(sent[0]));
  expect(await screen.findByRole("button", { name: "Undo" })).toBeEnabled();
});

test("after a lost reply the rows stay locked and the retry repeats the same request", async () => {
  const { user, sent, changed } = show(card, () => Promise.reject(new TypeError("lost")), saved);
  await user.click(box("Plan Essay"));
  await user.click(applyButton());
  expect(await screen.findByRole("alert")).toHaveTextContent("never applied twice");
  expect(screen.getByRole("status")).toHaveTextContent("Save result unverified");
  expect(changed).not.toHaveBeenCalled();
  for (const item of screen.getAllByRole("checkbox")) expect(item).toBeDisabled();
  await waitFor(() => expect(applyButton()).toHaveFocus());
  await user.click(applyButton());
  await screen.findByRole("button", { name: "Undo" });
  expect(sent[1].body).toEqual(sent[0].body);
  expect(changed).toHaveBeenCalledTimes(1);
});

test.each([[409, "Your plan changed. Ask again."], [422, "This plan is no longer open. Ask again; nothing was changed."]])("a %i shows the server's message and closes the plan", async (code, message) => {
  const { user, changed } = show(card, refuse(code, message));
  await user.click(applyButton());
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  for (const item of screen.getAllByRole("checkbox")) expect(item).toBeDisabled();
  expect(changed).not.toHaveBeenCalled();
});

test("a refusal about one row keeps the plan open, and the rest saves with a new request", async () => {
  const message = "“Read the brief” already exists in Biology. Untick it, then save the rows you still want; nothing was changed.";
  const { user, sent, changed } = show(card, () => json({ error: { code: "assistant_action_conflict", field: "row", message } }, 409), saved);
  await user.click(applyButton());
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(changed).not.toHaveBeenCalled();
  const boxes = screen.getAllByRole("checkbox");
  for (const item of boxes) expect(item).toBeEnabled();
  await user.click(boxes[0]);
  await user.click(applyButton());
  await screen.findByRole("button", { name: "Undo" });
  const body = (at: number) => sent[at].body as { rows: number[]; operation_id: string };
  expect(body(1).rows).toHaveLength(body(0).rows.length - 1);
  expect(body(1).operation_id).not.toBe(body(0).operation_id);
});

test("a refusal about one row after a lost first try opens the rows again", async () => {
  const row = () => json({ error: { code: "assistant_action_conflict", field: "row", message: "“A” already exists in Biology." } }, 409);
  const { user, sent } = show(card, () => Promise.reject(new TypeError("lost")), row, saved);
  await user.click(applyButton());
  await waitFor(() => expect(applyButton()).toHaveFocus());
  await user.click(applyButton());
  expect(await screen.findByRole("alert")).toHaveTextContent("already exists in Biology");
  const boxes = screen.getAllByRole("checkbox");
  for (const item of boxes) expect(item).toBeEnabled();
  await user.click(boxes[0]);
  await user.click(applyButton());
  await screen.findByRole("button", { name: "Undo" });
  expect(sent[2].body.operation_id).not.toBe(sent[0].body.operation_id);
});

test("a failed Undo can be tried again with the same request", async () => {
  const { user, sent } = show(card, saved, () => Promise.reject(new TypeError("lost")), undone);
  await user.click(applyButton());
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("Undo result unverified");
  await user.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Undone."));
  expect(sent[2].body).toEqual(sent[1].body);
});
