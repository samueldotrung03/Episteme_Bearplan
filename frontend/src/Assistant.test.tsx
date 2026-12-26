import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { Assistant } from "./Assistant";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const status = { available: true, read_only: true, prompt_version: "readonly-v1", models: [{ name: "qwen3:4b", digest: "fixture", details: {} }] };
const summary = { tool: "get_time_summary", arguments: {}, data: { active_microseconds: 60000001, session_count: 1, timezone: "America/Los_Angeles",
  completion: { completed: 1, total: 3 }, days: [{ date: "2026-11-01", active_microseconds: 60000001 }], days_truncated: false } };
const reply = { answer: "A model reply.", model: "qwen3:4b", elapsed_seconds: 1.2, rounds: 2, read_only: true, sources: [summary] };

test("rail and chat pane sit under the page head; no context line", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json(status));
  const view = render(<Assistant visible projectId="project" date="2026-10-26" />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  const rail = screen.getByRole("complementary", { name: "Chats" });
  expect(within(rail).getByRole("button", { name: "New chat" })).toBeVisible();
  expect(within(rail).queryByRole("searchbox")).not.toBeInTheDocument();
  expect(within(rail).getByText("your chats will appear here")).toBeVisible();
  const column = view.container.querySelector(".ask-main") as HTMLElement;
  expect(screen.getByRole("heading", { level: 2, name: "Assistant" })).toBeVisible();
  expect(column).not.toContainElement(rail);
  expect(within(column).getByRole("button", { name: "What should I focus on today?" })).toBeEnabled();
  expect(within(column).getByRole("textbox", { name: "Question" })).toHaveAttribute("placeholder", "Ask about your work…");
  expect(within(column).getByRole("combobox", { name: "Local model" })).toHaveValue("qwen3:4b");
  expect(screen.queryByText(/^Context:/)).not.toBeInTheDocument();
});

test("does not contact Ollama when hidden; shows actionable unavailable state and retries", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json({ error: { code: "ollama_unavailable", message: "Open Ollama, then refresh models." } }, 503)).mockResolvedValue(json(status));
  const view = render(<Assistant visible={false} projectId={null} />);
  expect(fetcher).not.toHaveBeenCalled();
  view.rerender(<Assistant visible projectId={null} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Open Ollama");
  expect(screen.getByRole("button", { name: "Ask" })).toBeDisabled();
  expect(screen.getByText("Local model isn’t running")).toBeVisible();
  expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "#settings");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("option", { name: "qwen3:4b" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("keyboard submission carries context and renders exact source values independently of model wording", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValue(json(reply));
  const user = userEvent.setup();
  render(<Assistant visible projectId="project" date="2026-10-26" />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "How much saved time?");
  screen.getByRole("button", { name: "Ask" }).focus();
  await user.keyboard("{Enter}");
  expect(await screen.findByText("A model reply.")).toBeVisible();
  expect(within(screen.getByRole("complementary", { name: "Chats" })).getByRole("button", { name: "How much saved time?" })).toHaveAttribute("aria-current", "true");
  expect(screen.getByRole("heading", { level: 2, name: "How much saved time?" })).toBeVisible();
  expect(screen.queryByText("All-time saved active time: 1 min 0.000001 s")).not.toBeVisible();
  await user.click(screen.getByText("Sources used · 1"));
  expect(screen.getByText("All-time saved active time: 1 min 0.000001 s")).toBeVisible();
  expect(screen.getByText("Current leaf completion: 1 of 3")).toBeVisible();
  const body = JSON.parse((fetcher.mock.calls[1][1] as RequestInit).body as string);
  expect(body.context).toEqual({ project_id: "project", date: "2026-10-26" });
  expect(body.prompt).toBe("How much saved time?");
});

test("Study suggestion exposes bounded date and counts without an Apply control", async () => {
  const prompt = "What's due in Study and how does it fit into today's plan?";
  const study = { tool: "get_study_due_summary", arguments: {}, data: {
    today: "2026-11-01", timezone: "System local (PDT)", as_of: "2026-11-01T01:45:00.000000-07:00",
    due_now: 2, due_later_today: 1, next_due_today: "2026-11-01T01:15:00.000000-08:00",
  }};
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValue(json({
    ...reply, answer: "Study: 2 cards due now; 1 more due later today.", rounds: 0, sources: [study], proposals: [],
  }));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  const suggestion = screen.getByRole("button", { name: "Study reviews and today's plan" });
  suggestion.focus();
  expect(suggestion).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(await screen.findByText("Study: 2 cards due now; 1 more due later today.")).toBeVisible();
  await user.click(screen.getByText("Sources used · 1"));
  expect(screen.getByText("Study review queue")).toBeVisible();
  expect(screen.getByText("2 due now · 1 more due later today")).toBeVisible();
  expect(screen.getByText("Next later review: 01:15 (UTC-08:00)")).toBeVisible();
  expect(screen.getByText("2026-11-01 · System local (PDT)")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Mark complete" })).not.toBeInTheDocument();
  expect(JSON.parse((fetcher.mock.calls[1][1] as RequestInit).body as string).prompt).toBe(prompt);
});

test("cancel aborts inference and ignores late reply while preserving question", async () => {
  let resolve!: (value: Response) => void;
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "Today's plan?");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  expect(screen.queryByRole("button", { name: "Ask" })).not.toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Question" })).toHaveAttribute("placeholder", "Answering… press Esc to stop");
  expect(screen.getByRole("combobox", { name: "Local model" })).toBeDisabled();
  const signal = (fetcher.mock.calls[1][1] as RequestInit).signal;
  await user.click(screen.getByRole("button", { name: "Stop answering" }));
  expect(signal?.aborted).toBe(true);
  await act(async () => resolve(json(reply)));
  expect(screen.queryByText("A model reply.")).not.toBeInTheDocument();
  expect(screen.getByRole("textbox")).toHaveValue("Today's plan?");
  expect(screen.getByRole("button", { name: "Ask" })).toBeEnabled();
  expect(screen.getByText("your chats will appear here")).toBeVisible();
});

test("navigation cancels outstanding request and discards old results on reentry", async () => {
  let resolve!: (value: Response) => void;
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status))
    .mockImplementationOnce(() => new Promise((done) => { resolve = done; })).mockResolvedValue(json(status));
  const user = userEvent.setup();
  const view = render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox"), "Question");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  view.rerender(<Assistant visible={false} projectId={null} />);
  expect((fetcher.mock.calls[1][1] as RequestInit).signal?.aborted).toBe(true);
  view.rerender(<Assistant visible projectId="next" />);
  await act(async () => resolve(json(reply)));
  expect(screen.queryByText("A model reply.")).not.toBeInTheDocument();
  expect(screen.getByRole("textbox")).toHaveValue("Question");
});

test("failed answer retains input and supports explicit retry; no sources are invented", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status))
    .mockResolvedValueOnce(json({ error: { message: "Choose a tools-capable model." } }, 422))
    .mockResolvedValueOnce(json({ ...reply, sources: [], answer: "Use Plan to edit tasks." }));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox"), "Change this task");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Choose a tools-capable model");
  expect(screen.getByRole("textbox")).toHaveValue("Change this task");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  expect(await screen.findByText("No saved records were read for this reply.")).toBeVisible();
});

test("task sources render plain untrusted text, preserve dates and explain truncation/history", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json({ ...reply, sources: [{
    tool: "get_week_plan", arguments: {}, data: { historical: true, start_date: "2026-10-19", end_date: "2026-10-25", timezone: "America/Los_Angeles",
      unique_leaf_total: 1, completed_leaf_total: 0, truncated: true, items: [{ task_id: "task", title: "<script>bad()</script>", project_name: "Math", deadline: "2026-11-20", planned_date: "2026-10-20", completed: false }] },
  }] }));
  const user = userEvent.setup();
  const view = render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox"), "Past plan");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  await user.click(await screen.findByText("1 record used"));
  expect(await screen.findByText("<script>bad()</script>")).toBeVisible();
  expect(view.container.querySelector("script")).toBeNull();
  expect(screen.getByText(/Frozen history/)).toBeVisible();
  expect(screen.getByText(/Due 2026-11-20/)).toBeVisible();
  expect(screen.getByText(/More records exist/)).toBeVisible();
});

const proposal = { kind: "complete_task", arguments: { task_id: "t1", complete: true }, summary: 'Mark "Essay" complete', undoable: true,
  expected: { tasks: { t1: 3 }, session_id: null, session_revision: null }, preview: {} };
const proposing = { ...reply, sources: [], proposals: [proposal] };

async function ask(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "Complete Essay");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  return await screen.findByRole("article", { name: 'Proposed change: Mark "Essay" complete' });
}

test("proposals save nothing until Apply; a failed apply retries with the same key, then Undo refreshes", async () => {
  const applied = { operation_id: "op", kind: "complete_task", summary: 'Mark "Essay" complete', applied_at: "x", undoable: true, replayed: false };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(proposing))
    .mockRejectedValueOnce(new TypeError("network")).mockImplementationOnce((_url, init) => Promise.resolve(json({ ...applied, operation_id: JSON.parse(init?.body as string).operation_id }))).mockResolvedValueOnce(json({ operation_id: "u", action_operation_id: "op", undone_at: "y", summary: "Undid", replayed: false }));
  const changed = vi.fn();
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} onChanged={changed} />);
  const card = await ask(user);
  expect(card).toHaveTextContent("Not applied yet. Marks this task complete");
  expect(fetcher).toHaveBeenCalledTimes(2);
  await user.click(screen.getByRole("button", { name: "Mark complete" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("never applied twice");
  expect(changed).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(screen.getByText(/Save result unverified/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Mark complete" }));
  expect(await screen.findByText("Task completed. Any matching active countdown was closed and confirmed time saved.")).toBeVisible();
  const first = JSON.parse((fetcher.mock.calls[2][1] as RequestInit).body as string);
  const second = JSON.parse((fetcher.mock.calls[3][1] as RequestInit).body as string);
  expect(second.operation_id).toBe(first.operation_id);
  expect(second.proposal.expected).toEqual({ tasks: { t1: 3 }, session_id: null, session_revision: null });
  expect(changed).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Undo" }));
  expect(await screen.findByText(/Undone/)).toBeVisible();
  expect(fetcher.mock.calls[4][0]).toBe(`/api/assistant/actions/${first.operation_id}/undo`);
  expect(changed).toHaveBeenCalledTimes(2);
});

test("stale proposal conflict stays visible; dismiss sends nothing", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(proposing))
    .mockResolvedValueOnce(json({ error: { code: "assistant_action_conflict", message: '"Essay" changed after this proposal was prepared.' } }, 409));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await ask(user);
  await user.click(screen.getByRole("button", { name: "Mark complete" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("changed after this proposal");
  expect(screen.queryByText("A model reply.")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByText("Cancelled. Nothing was changed.")).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

test("gate questions keep the request pending; a choice continues it without retyping, then Start over clears it", async () => {
  const pending = { intent: "complete_task", slots: { task: "Reading" }, round: 1 };
  const clarify = { ...reply, sources: [], kind: "clarify", answer: "Several tasks match “Reading”. Which one do you mean?",
    route: { intent: "complete_task", agents: ["router", "action_library", "gate"] },
    clarification: { questions: ["Several tasks match “Reading”. Which one do you mean?"], pending,
      choices: { task_id: [{ value: "a", label: "Reading — Writing (incomplete)" }, { value: "b", label: "Reading — History (incomplete)" }] } } };
  const ready = { ...proposing, kind: "proposal", clarification: null, route: { intent: "complete_task", agents: ["action_library", "gate"] } };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(clarify))
    .mockResolvedValueOnce(json(ready)).mockResolvedValueOnce(json(clarify));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "Complete Reading");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  expect(await screen.findByRole("heading", { name: "Details needed" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Mark complete" })).not.toBeInTheDocument();
  expect(screen.getByText(/A change is waiting for details/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Reading — History (incomplete)" }));
  expect(await screen.findByRole("button", { name: "Mark complete" })).toBeVisible();
  const choiceBody = JSON.parse((fetcher.mock.calls[2][1] as RequestInit).body as string);
  expect(choiceBody).toMatchObject({ prompt: "", pending, choice: { slot: "task_id", value: "b" } });
  expect(screen.queryByText(/A change is waiting for details/)).not.toBeInTheDocument();

  await user.type(screen.getByRole("textbox", { name: "Question" }), "Complete Reading");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  await screen.findByRole("heading", { name: "Details needed" });
  await user.click(screen.getByRole("button", { name: "Start over" }));
  expect(screen.queryByText(/A change is waiting for details/)).not.toBeInTheDocument();
  expect(JSON.parse((fetcher.mock.calls[3][1] as RequestInit).body as string).pending).toBeUndefined();
});

test("a week carryover card lists each task's same-weekday date and unchanged deadline, and sends the review token", async () => {
  const carry = { kind: "carry_over_week", arguments: { week_start: "2026-10-12", selections: [{ task_id: "t1", planned_date: "2026-10-20" }] },
    summary: "Carry 1 unfinished task from the week of Mon 2026-10-12 to the same weekday next week", undoable: true,
    expected: { tasks: {}, session_id: null, session_revision: null, preview_token: "tok" },
    preview: { items: [{ task_id: "t1", title: "Proof", project_name: "Seminar", parent_title: "Assignment", planned_date: "2026-10-20", deadline: "2026-10-30" }] } };
  const applied = { operation_id: "op", kind: "carry_over_week", summary: carry.summary, applied_at: "x", undoable: true, replayed: false };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status))
    .mockResolvedValueOnce(json({ ...reply, sources: [], proposals: [carry] })).mockImplementationOnce((_url, init) => Promise.resolve(json({ ...applied, operation_id: JSON.parse(init?.body as string).operation_id })));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "Move last week's unfinished to next week");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  const card = within(await screen.findByRole("article", { name: `Proposed change: ${carry.summary}` }));
  const list = within(card.getByRole("list", { name: "Tasks to carry over" }));
  expect(list.getByText("Proof")).toBeVisible();
  expect(list.getByText("Seminar / Assignment")).toBeVisible();
  expect(list.getByText(/Tue, Oct 20.*due Fri, Oct 30 \(unchanged\)/)).toBeVisible();
  await user.click(card.getByRole("button", { name: "Apply" }));
  expect(await card.findByText("Applied.")).toBeVisible();
  expect(JSON.parse((fetcher.mock.calls[2][1] as RequestInit).body as string).proposal.expected.preview_token).toBe("tok");
});

test("Enter asks from the composer and Shift+Enter adds a line", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValue(json(reply));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  const box = screen.getByRole("textbox", { name: "Question" });
  await user.type(box, "First line{Shift>}{Enter}{/Shift}second");
  expect(box).toHaveValue("First line\nsecond");
  expect(fetcher).toHaveBeenCalledTimes(1);
  await user.type(box, "{Enter}");
  expect(await screen.findByText("A model reply.")).toBeVisible();
  expect(JSON.parse((fetcher.mock.calls[1][1] as RequestInit).body as string).prompt).toBe("First line\nsecond");
  expect(screen.getByRole("textbox", { name: "Question" })).toHaveValue("");
});

test("a suggestion asks immediately and keeps any typed draft", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValue(json(reply));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "draft");
  await user.click(screen.getByRole("button", { name: "What's due this week?" }));
  expect(await screen.findByText("A model reply.")).toBeVisible();
  expect(JSON.parse((fetcher.mock.calls[1][1] as RequestInit).body as string).prompt).toBe("What's due this week?");
  expect(screen.getByRole("textbox", { name: "Question" })).toHaveValue("draft");
  expect(screen.queryByRole("button", { name: "What should I focus on today?" })).not.toBeInTheDocument();
});

test("chats stay in the rail for this page; switching back keeps an applied card applied", async () => {
  const applied = { operation_id: "op", kind: "complete_task", summary: 'Mark "Essay" complete', applied_at: "x", undoable: true, replayed: false };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(proposing))
    .mockImplementationOnce((_url, init) => Promise.resolve(json({ ...applied, operation_id: JSON.parse(init?.body as string).operation_id }))).mockResolvedValueOnce(json({ ...reply, answer: "Second answer." }));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await ask(user);
  await user.click(screen.getByRole("button", { name: "Mark complete" }));
  expect(await screen.findByText("Task completed. Any matching active countdown was closed and confirmed time saved.")).toBeVisible();
  const rail = within(screen.getByRole("complementary", { name: "Chats" }));
  await user.click(rail.getByRole("button", { name: "New chat" }));
  expect(screen.queryByText("Task completed. Any matching active countdown was closed and confirmed time saved.")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "What do you want to know?" })).toBeVisible();
  await user.type(screen.getByRole("textbox", { name: "Question" }), "Another question");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  expect(await screen.findByText("Second answer.")).toBeVisible();
  expect(rail.getByRole("heading", { name: "Today" })).toBeVisible();
  const rows = rail.getAllByRole("button").filter((button) => button.classList.contains("ask-chat-row"));
  expect(rows.map((row) => row.textContent)).toEqual(["Another question", "Complete Essay"]);
  await user.click(rail.getByRole("button", { name: "Complete Essay" }));
  expect(screen.getByText("Task completed. Any matching active countdown was closed and confirmed time saved.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Mark complete" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Undo" })).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(4);
});

test("search filters chats by title and messages; Escape clears it", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValue(json({ ...reply, answer: "Read the primary source first." }));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "Seminar prep");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  await screen.findByText("Read the primary source first.");
  const rail = within(screen.getByRole("complementary", { name: "Chats" }));
  const search = rail.getByRole("searchbox", { name: "Search chats" });
  await user.type(search, "primary");
  expect(rail.getByRole("heading", { name: "1 result" })).toBeVisible();
  expect(rail.getByText(/Read the primary source first\./)).toBeVisible();
  await user.clear(search);
  await user.type(search, "biology");
  expect(rail.getByText("No chats match “biology”. Search looks at chat titles and messages in this window.")).toBeVisible();
  await user.keyboard("{Escape}");
  expect(search).toHaveValue("");
  expect(rail.getByRole("heading", { name: "Today" })).toBeVisible();
});

test("Show chats toggles the rail and Escape closes it back to the toggle", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json(status));
  const user = userEvent.setup();
  const view = render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  const toggle = screen.getByRole("button", { name: "Show chats" });
  expect(toggle).toHaveAttribute("aria-controls", "assistant-chats");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  await user.click(toggle);
  const section = view.container.querySelector(".ask-screen") as HTMLElement;
  expect(section).toHaveClass("is-rail-open");
  expect(screen.getByRole("button", { name: "Hide chats" })).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("button", { name: "New chat" })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(section).not.toHaveClass("is-rail-open");
});

test("Escape stops an answer in progress and returns the question to the composer", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockImplementationOnce(() => new Promise(() => undefined));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "Long one");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  expect(screen.getByText("Long one")).toBeVisible();
  await user.keyboard("{Escape}");
  expect((fetcher.mock.calls[1][1] as RequestInit).signal?.aborted).toBe(true);
  expect(screen.getByRole("textbox", { name: "Question" })).toHaveValue("Long one");
  expect(screen.queryByRole("button", { name: "Stop answering" })).not.toBeInTheDocument();
});

async function askFor(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "I just finish, end it");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  await screen.findByRole("article", { name: 'Proposed change: Did you finish "Essay"?' });
}

async function askedChat(user: ReturnType<typeof userEvent.setup>, question = "Seminar prep") {
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), question);
  await user.click(screen.getByRole("button", { name: "Ask" }));
  await screen.findByText("A model reply.");
  return screen.getByRole("complementary", { name: "Chats" });
}

test("renaming from the rail updates the row and the open chat heading", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValue(json(reply));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  const rail = within(await askedChat(user, "How much saved time?"));
  await user.click(rail.getByRole("button", { name: "Rename chat How much saved time?" }));
  const field = rail.getByRole("textbox", { name: "Name for chat How much saved time?" });
  expect(field).toHaveFocus();
  await user.clear(field);
  await user.type(field, "  Weekly review  ");
  await user.keyboard("{Enter}");
  expect(rail.getByRole("button", { name: "Weekly review" })).toBeVisible();
  expect(screen.getByRole("heading", { level: 2, name: "Weekly review" })).toBeVisible();
  expect(rail.getByRole("button", { name: "Rename chat Weekly review" })).toBeVisible();
  expect(screen.getByText("A model reply.")).toBeVisible();
});

test("Escape cancels a rename; a blank name restores the automatic title", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValue(json(reply));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  const rail = within(await askedChat(user, "Seminar prep"));
  await user.click(rail.getByRole("button", { name: "Rename chat Seminar prep" }));
  const field = rail.getByRole("textbox", { name: "Name for chat Seminar prep" });
  await user.clear(field);
  await user.type(field, "Temporary name");
  await user.keyboard("{Escape}");
  expect(rail.getByRole("button", { name: "Seminar prep" })).toBeVisible();
  expect(screen.getByRole("heading", { level: 2, name: "Seminar prep" })).toBeVisible();
  expect(rail.queryByRole("textbox", { name: /Name for chat/ })).not.toBeInTheDocument();

  await user.click(rail.getByRole("button", { name: "Rename chat Seminar prep" }));
  const again = rail.getByRole("textbox", { name: "Name for chat Seminar prep" });
  await user.clear(again);
  await user.type(again, "   ");
  await user.keyboard("{Enter}");
  expect(rail.getByRole("button", { name: "Seminar prep" })).toBeVisible();
  expect(screen.getByRole("heading", { level: 2, name: "Seminar prep" })).toBeVisible();
});

test("search matches a custom chat name", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValue(json(reply));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  const rail = within(await askedChat(user, "Seminar prep"));
  await user.click(rail.getByRole("button", { name: "Rename chat Seminar prep" }));
  await user.clear(rail.getByRole("textbox", { name: "Name for chat Seminar prep" }));
  await user.type(rail.getByRole("textbox", { name: "Name for chat Seminar prep" }), "Biology notes{Enter}");
  const search = rail.getByRole("searchbox", { name: "Search chats" });
  await user.type(search, "biology");
  expect(rail.getByRole("heading", { name: "1 result" })).toBeVisible();
  expect(rail.getByRole("button", { name: "Biology notes" })).toBeVisible();
  await user.clear(search);
  await user.type(search, "Seminar prep");
  expect(rail.getByRole("heading", { name: "1 result" })).toBeVisible();
  expect(rail.getByRole("button", { name: /^Biology notes/ })).toBeVisible();
  expect(rail.getByText("Seminar prep")).toBeVisible();
});

test("renaming leaves messages and an applied proposal card unchanged", async () => {
  const applied = { operation_id: "op", kind: "complete_task", summary: 'Mark "Essay" complete', applied_at: "x", undoable: true, replayed: false };
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(proposing)).mockImplementationOnce((_url, init) => Promise.resolve(json({ ...applied, operation_id: JSON.parse(init?.body as string).operation_id })));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await ask(user);
  await user.click(screen.getByRole("button", { name: "Mark complete" }));
  expect(await screen.findByText("Task completed. Any matching active countdown was closed and confirmed time saved.")).toBeVisible();
  const rail = within(screen.getByRole("complementary", { name: "Chats" }));
  await user.click(rail.getByRole("button", { name: "Rename chat Complete Essay" }));
  await user.clear(rail.getByRole("textbox", { name: "Name for chat Complete Essay" }));
  await user.type(rail.getByRole("textbox", { name: "Name for chat Complete Essay" }), "Essay wrap-up{Enter}");
  expect(screen.getByRole("heading", { level: 2, name: "Essay wrap-up" })).toBeVisible();
  expect(screen.queryByText("A model reply.")).toBeNull();
  expect(screen.getByText("Task completed. Any matching active countdown was closed and confirmed time saved.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Undo" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Mark complete" })).not.toBeInTheDocument();
});

test("the open chat heading can rename; blur saves and names are capped at 80 characters", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValue(json(reply));
  const user = userEvent.setup();
  const view = render(<Assistant visible projectId={null} />);
  await askedChat(user, "Seminar prep");
  const head = within(view.container.querySelector(".ask-chat-head") as HTMLElement);
  await user.click(head.getByRole("button", { name: "Rename chat Seminar prep" }));
  const field = head.getByRole("textbox", { name: "Name for chat Seminar prep" });
  const long = "N".repeat(90);
  await user.clear(field);
  await user.type(field, long);
  expect(field).toHaveValue("N".repeat(80));
  await user.click(screen.getByRole("textbox", { name: "Question" }));
  expect(screen.getByRole("heading", { level: 2, name: "N".repeat(80) })).toBeVisible();
  expect(within(screen.getByRole("complementary", { name: "Chats" })).getByRole("button", { name: "N".repeat(80) })).toBeVisible();
});

test.each([
  ["start_timer", "Start now"], ["finish_timer", "Stop & save"], ["pause_timer", "Pause now"], ["resume_timer", "Resume now"],
])("%s offers its typed approval and Cancel remains a keyboard no-op", async (kind, label) => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json({ ...proposing, proposals: [{ ...proposal, kind }] }));
  const changed = vi.fn(); const pending = vi.fn();
  const user = userEvent.setup(); render(<Assistant visible projectId={null} onChanged={changed} onPendingChanged={pending} />);
  await ask(user);
  expect(screen.getByRole("button", { name: label })).toBeEnabled();
  const cancel = screen.getByRole("button", { name: "Cancel" }); cancel.focus(); await user.keyboard("{Enter}");
  const notice = screen.getByText("Cancelled. Nothing was changed."); expect(notice).toHaveFocus();
  expect(fetcher).toHaveBeenCalledTimes(2); expect(changed).not.toHaveBeenCalled(); expect(pending).not.toHaveBeenCalled();
});

const session = { tasks: {}, session_id: "s1", session_revision: 2 };
const stopping = { kind: "finish_timer", arguments: {}, summary: 'Stop and save the countdown for "Essay"', undoable: false, expected: session, preview: {} };
const finishing = { ...reply, sources: [], proposals: [{ ...stopping, alternative: { ...proposal, expected: { ...session, tasks: { t1: 3 } }, preview: { task: { title: "Essay" } } } }] };

test.each([
  ["Mark complete", "complete_task", /^Task completed\./],
  ["Stop & save", "finish_timer", /^Stopped\. .*the task stays incomplete/],
])("saying a task is finished offers both; %s saves only that", async (label, kind, saved) => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(finishing))
    .mockImplementationOnce((_url, init) => Promise.resolve(json({ operation_id: JSON.parse(init?.body as string).operation_id, kind, summary: "x", applied_at: "x", undoable: kind === "complete_task", replayed: false })));
  const pending = vi.fn(); const user = userEvent.setup();
  render(<Assistant visible projectId={null} onPendingChanged={pending} />); await askFor(user);
  expect(screen.getByRole("button", { name: "Stop & save" })).toBeEnabled(); expect(screen.getByRole("button", { name: "Mark complete" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: label }));
  expect(await screen.findByText(saved)).toBeVisible();
  const sent = JSON.parse((fetcher.mock.calls[2][1] as RequestInit).body as string).proposal;
  expect(sent.kind).toBe(kind); expect(sent).not.toHaveProperty("alternative");
  expect(pending.mock.calls[0][1].kind).toBe(kind);
  for (const name of ["Stop & save", "Mark complete", "Cancel"]) expect(screen.queryByRole("button", { name })).toBeNull();
});

test("an unverified choice can only retry itself, and a refused one can be changed", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(finishing))
    .mockRejectedValueOnce(new TypeError("lost response"))
    .mockResolvedValueOnce(json({ error: { code: "conflict", message: "The timer changed." } }, 409));
  const user = userEvent.setup(); render(<Assistant visible projectId={null} />); await askFor(user);
  await user.click(screen.getByRole("button", { name: "Mark complete" })); await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: "Stop & save" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Mark complete" })); await screen.findByText(/The timer changed/);
  const [first, second] = [2, 3].map((index) => JSON.parse((fetcher.mock.calls[index][1] as RequestInit).body as string));
  expect(second).toEqual(first);
});

test("a refused choice offers both again with a new request", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(finishing))
    .mockImplementation(() => Promise.resolve(json({ error: { code: "conflict", message: "The timer changed." } }, 409)));
  const user = userEvent.setup(); render(<Assistant visible projectId={null} />); await askFor(user);
  await user.click(screen.getByRole("button", { name: "Mark complete" })); await screen.findByRole("alert");
  await user.click(screen.getByRole("button", { name: "Stop & save" })); await screen.findByRole("alert");
  const [first, second] = [2, 3].map((index) => JSON.parse((fetcher.mock.calls[index][1] as RequestInit).body as string));
  expect(second.proposal.kind).toBe("finish_timer"); expect(second.operation_id).not.toBe(first.operation_id);
});

test.each([0, 500, 408])("unknown save (%s) preserves identity and disables misleading cancellation", async code => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(proposing));
  if (code) fetcher.mockResolvedValueOnce(json({ error: { code: "server_error", message: "Response unavailable" } }, code));
  else fetcher.mockRejectedValueOnce(new TypeError("lost response"));
  const pending = vi.fn(); const changed = vi.fn(); const user = userEvent.setup();
  render(<Assistant visible projectId={null} onChanged={changed} onPendingChanged={pending} />); await ask(user);
  await user.click(screen.getByRole("button", { name: "Mark complete" })); await screen.findByRole("alert");
  const request = JSON.parse((fetcher.mock.calls[2][1] as RequestInit).body as string);
  expect(pending).toHaveBeenCalledExactlyOnceWith(request.operation_id, proposal);
  expect(changed).not.toHaveBeenCalled(); expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(screen.getByText(/Save result unverified/)).toBeVisible();
});

test("an unrelated server receipt never announces success or animates", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(proposing))
    .mockResolvedValueOnce(json({ operation_id: "someone-else", kind: "complete_task", undoable: true }));
  const changed = vi.fn(); const user = userEvent.setup(); render(<Assistant visible projectId={null} onChanged={changed} />); await ask(user);
  await user.click(screen.getByRole("button", { name: "Mark complete" }));
  await screen.findByRole("alert"); expect(changed).not.toHaveBeenCalled();
  expect(screen.queryByText(/^Task completed\./)).toBeNull(); expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
});

test.each([
  [742, 781, 41],
  [634, 673, 0],
])("completion focus at y=%s scrolls the transcript only when needed", async (top, bottom, expectedScroll) => {
  const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    if (this.matches(".ask-proposal-meta[role=status]")) return new DOMRect(456, top, 474, bottom - top);
    if (this.matches(".ask-transcript")) return new DOMRect(376, 200, 780, 548);
    return new DOMRect(400, 640, 550, 100);
  });
  const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(proposing))
    .mockImplementationOnce((_url, init) => Promise.resolve(json({ kind: "complete_task", summary: proposal.summary, applied_at: "x", undoable: true, replayed: false, operation_id: JSON.parse(init?.body as string).operation_id })));
  try {
    const user = userEvent.setup(); render(<Assistant visible projectId={null} />); const card = await ask(user);
    await user.click(within(card).getByRole("button", { name: "Mark complete" }));
    const receipt = await within(card).findByRole("status"); expect(receipt).toHaveFocus();
    expect(receipt.closest(".ask-transcript")).toHaveProperty("scrollTop", expectedScroll);
    expect(scroll).not.toHaveBeenCalled(); // The transcript scrolls, never the page.
    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally { bounds.mockRestore(); scroll.mockRestore(); }
});

test("a delayed completion does not steal focus or scroll once the user moves to the composer", async () => {
  let finish: (() => void) | undefined;
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json(proposing))
    .mockImplementationOnce((_url, init) => new Promise(resolve => {
      finish = () => resolve(json({ kind: "complete_task", summary: proposal.summary, applied_at: "x", undoable: true, replayed: false, operation_id: JSON.parse(init?.body as string).operation_id }));
    }));
  const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  try {
    const user = userEvent.setup(); render(<Assistant visible projectId={null} />); const card = await ask(user);
    await user.click(within(card).getByRole("button", { name: "Mark complete" }));
    const question = screen.getByRole("textbox", { name: "Question" }); question.focus();
    await act(async () => finish?.());
    expect(await within(card).findByRole("status")).toHaveTextContent("Task completed.");
    expect(question).toHaveFocus(); expect(scroll).not.toHaveBeenCalled();
  } finally { scroll.mockRestore(); }
});

describe("the last task mentioned", () => {
  const applying = (kind: string, extra: object = {}) => (_url: unknown, init?: RequestInit) => Promise.resolve(json({
    operation_id: JSON.parse(init?.body as string).operation_id, kind, summary: "Saved", applied_at: "x", undoable: true, replayed: false, ...extra }));
  const say = async (user: ReturnType<typeof userEvent.setup>, text: string, answer: string) => {
    await user.type(screen.getByRole("textbox", { name: "Question" }), text);
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText(answer);
  };
  const open = async (...replies: (object | ((url: unknown, init?: RequestInit) => Promise<Response>))[]) => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status));
    for (const item of replies) {
      if (typeof item === "function") fetcher.mockImplementationOnce(item as typeof fetch);
      else fetcher.mockResolvedValueOnce(json({ ...reply, sources: [], ...item }));
    }
    render(<Assistant visible projectId={null} />);
    await screen.findByRole("option", { name: "qwen3:4b" });
    return { user: userEvent.setup(), recent: (call: number) => JSON.parse((fetcher.mock.calls[call][1] as RequestInit).body as string).recent };
  };

  test("a new chat starts with none, each reply replaces it, and it stays out of browser storage", async () => {
    const stored = vi.spyOn(Storage.prototype, "setItem");
    const { user, recent } = await open({ answer: "One.", recent: ["t1"] }, { answer: "Two.", recent: ["t2", "t3"] }, { answer: "Three.", recent: [] }, { answer: "Four." });
    for (const [text, answer] of [["a", "One."], ["b", "Two."], ["c", "Three."], ["d", "Four."]]) await say(user, text, answer);
    expect([1, 2, 3, 4].map(recent)).toEqual([[], ["t1"], ["t2", "t3"], []]);
    expect(stored).not.toHaveBeenCalled();
  });

  test("each chat keeps its own", async () => {
    const { user, recent } = await open({ answer: "One.", recent: ["t1"] }, { answer: "Two.", recent: ["t2"] }, { answer: "Three.", recent: ["t1"] });
    await say(user, "First chat", "One.");
    const rail = within(screen.getByRole("complementary", { name: "Chats" }));
    await user.click(rail.getByRole("button", { name: "New chat" }));
    await say(user, "Second chat", "Two.");
    await user.click(rail.getByRole("button", { name: "First chat" }));
    await say(user, "again", "Three.");
    expect([1, 2, 3].map(recent)).toEqual([[], [], ["t1"]]);
  });

  test("Apply remembers the changed task, or the created one", async () => {
    const created = { ...proposal, kind: "create_task", arguments: { title: "Quiz" }, summary: 'Create task "Quiz"' };
    const { user, recent } = await open({ answer: "Card.", proposals: [proposal], recent: [] }, applying("complete_task"),
      { answer: "Made.", proposals: [created], recent: [] }, applying("create_task", { task: { id: "new" } }), { answer: "Done.", recent: ["new"] });
    await user.type(screen.getByRole("textbox", { name: "Question" }), "a");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await user.click(await screen.findByRole("button", { name: "Mark complete" }));
    await screen.findByRole("button", { name: "Undo" });
    await say(user, "b", "Made.");
    expect(recent(3)).toEqual(["t1"]);
    const card = within(screen.getByRole("article", { name: 'Proposed change: Create task "Quiz"' }));
    await user.click(card.getAllByRole("button")[1]);
    await card.findByRole("button", { name: "Undo" });
    await say(user, "c", "Done.");
    expect(recent(5)).toEqual(["new"]);
  });

  test("a countdown control leaves it unchanged", async () => {
    const pause = { ...proposal, kind: "pause_timer", arguments: {}, summary: "Pause", undoable: false };
    const { user, recent } = await open({ answer: "Card.", proposals: [pause], recent: ["t9"] }, applying("pause_timer", { undoable: false }), { answer: "Next.", recent: [] });
    await user.type(screen.getByRole("textbox", { name: "Question" }), "pause");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    const card = within(await screen.findByRole("article", { name: "Proposed change: Pause" }));
    await user.click(card.getAllByRole("button")[1]);
    await card.findByRole("status");
    await say(user, "b", "Next.");
    expect(recent(3)).toEqual(["t9"]);
  });

  test("Start over clears it", async () => {
    const clarification = { questions: ["Which date?"], choices: null, pending: { intent: "assign_task_date", slots: {}, round: 1 } };
    const { user, recent } = await open({ kind: "clarify", answer: "Which date?", clarification, recent: ["t1"] }, { answer: "Next.", recent: [] });
    await say(user, "move it", "Which date?");
    await user.click(screen.getByRole("button", { name: "Start over" }));
    await say(user, "b", "Next.");
    expect(recent(2)).toEqual([]);
  });

  describe("an Apply that finishes late", () => {
    const created = { ...proposal, kind: "create_task", arguments: { title: "Quiz" }, summary: 'Create task "Quiz"' };
    const clarification = { questions: ["Which date?"], choices: null, pending: { intent: "assign_task_date", slots: {}, round: 1 } };
    const slow = (kind: string, extra: object = {}) => {
      let finish = () => {};
      const response = (_url: unknown, init?: RequestInit) => new Promise<Response>((resolve) => {
        finish = () => void applying(kind, extra)(_url, init).then(resolve);
      });
      return { response, finish: () => act(async () => finish()) };
    };
    const press = async (user: ReturnType<typeof userEvent.setup>, summary: string) => {
      const card = within(await screen.findByRole("article", { name: `Proposed change: ${summary}` }));
      await user.click(card.getAllByRole("button")[1]);
      return card;
    };

    test.each([["a changed task", proposal, {}], ["a created task", created, { task: { id: "new" } }]])("%s does not replace a later question's", async (_name, item, extra) => {
      const saving = slow(item.kind, extra);
      const { user, recent } = await open({ answer: "Card.", proposals: [item], recent: [] }, saving.response, { answer: "Later.", recent: ["t2"] }, { answer: "Next.", recent: [] });
      await user.type(screen.getByRole("textbox", { name: "Question" }), "a");
      await user.click(screen.getByRole("button", { name: "Ask" }));
      const card = await press(user, item.summary);
      await say(user, "b", "Later.");
      await saving.finish();
      await card.findByRole("button", { name: "Undo" });
      await say(user, "c", "Next.");
      expect(recent(4)).toEqual(["t2"]);
    });

    test.each([["names nothing", ["t0"], ["t1"]], ["names a task", ["t2"], ["t2"]], ["names something unknown", [], []]])(
      "during a question whose reply %s", async (_name, about, expected) => {
        const saving = slow("complete_task");
        let answer = () => {};
        const asked = () => new Promise<Response>((resolve) => { answer = () => resolve(json({ ...reply, sources: [], answer: "Later.", recent: about })); });
        const { user, recent } = await open({ answer: "Card.", proposals: [proposal], recent: ["t0"] }, saving.response, asked, { answer: "Next.", recent: [] });
        await user.type(screen.getByRole("textbox", { name: "Question" }), "a");
        await user.click(screen.getByRole("button", { name: "Ask" }));
        const card = await press(user, proposal.summary);
        await user.type(screen.getByRole("textbox", { name: "Question" }), "b");
        await user.click(screen.getByRole("button", { name: "Ask" }));
        await saving.finish();
        await card.findByRole("button", { name: "Undo" });
        await act(async () => answer());
        await screen.findByText("Later.");
        await say(user, "c", "Next.");
        expect(recent(3)).toEqual(["t0"]);
        expect(recent(4)).toEqual(expected);
      });

    const pause = { ...proposal, kind: "pause_timer", arguments: {}, summary: "Pause", undoable: false };
    const refused = () => Promise.resolve(json({ error: { code: "action_conflict", message: "It changed." } }, 409));
    test.each([["a failed Apply", created, refused], ["a countdown control", pause, applying("pause_timer", { undoable: false })]])(
      "is still remembered after %s", async (_name, item, response) => {
        const saving = slow("complete_task");
        const { user, recent } = await open({ answer: "Cards.", proposals: [proposal, item], recent: [] }, saving.response, response, { answer: "Next.", recent: [] });
        await user.type(screen.getByRole("textbox", { name: "Question" }), "a");
        await user.click(screen.getByRole("button", { name: "Ask" }));
        const card = await press(user, proposal.summary);
        const other = await press(user, item.summary);
        await other.findByRole(item === pause ? "status" : "alert");
        await saving.finish();
        await card.findByRole("button", { name: "Undo" });
        await say(user, "b", "Next.");
        expect(recent(4)).toEqual(["t1"]);
      });

    test("does not come back after Start over", async () => {
      const saving = slow("complete_task");
      const { user, recent } = await open({ answer: "Card.", proposals: [proposal], recent: ["t1"], clarification }, saving.response, { answer: "Next.", recent: [] });
      await user.type(screen.getByRole("textbox", { name: "Question" }), "a");
      await user.click(screen.getByRole("button", { name: "Ask" }));
      const card = await press(user, proposal.summary);
      await user.click(screen.getByRole("button", { name: "Start over" }));
      await saving.finish();
      await card.findByRole("button", { name: "Undo" });
      await say(user, "b", "Next.");
      expect(recent(3)).toEqual([]);
    });

    test("is remembered when nothing happened in between", async () => {
      const saving = slow("create_task", { task: { id: "new" } });
      const { user, recent } = await open({ answer: "Card.", proposals: [created], recent: [] }, saving.response, { answer: "Next.", recent: [] });
      await user.type(screen.getByRole("textbox", { name: "Question" }), "a");
      await user.click(screen.getByRole("button", { name: "Ask" }));
      const card = await press(user, created.summary);
      await saving.finish();
      await card.findByRole("button", { name: "Undo" });
      await say(user, "b", "Next.");
      expect(recent(3)).toEqual(["new"]);
    });
  });
});

test("sources start closed, count each record once and end with the model", async () => {
  const day = (items: unknown[]) => ({ tool: "get_day_plan", arguments: {}, data: { today: "2026-11-01", timezone: "UTC", items } });
  const item = (task_id: string, title: string) => ({ task_id, title, project_name: "Seminar", completed: false, deadline: null });
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json({ ...reply,
    sources: [day([item("a", "Draft proof"), item("b", "Read notes")]), day([item("a", "Draft proof")]), summary] }));
  const user = userEvent.setup(); render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "Plan?{Enter}");
  const label = await screen.findByText("2 records used");
  expect(screen.getByText("Read notes")).not.toBeVisible();
  expect(screen.getByText(/^qwen3:4b · 1.2 s/)).not.toBeVisible();
  await user.click(label);
  expect(screen.getByText("Read notes")).toBeVisible();
  expect(screen.getByText(/^qwen3:4b · 1.2 s/)).toBeVisible();
});

test("a timer change still says it cannot be undone", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status))
    .mockResolvedValueOnce(json({ ...proposing, proposals: [{ ...proposal, kind: "pause_timer", undoable: false }] }));
  const user = userEvent.setup(); render(<Assistant visible projectId={null} />);
  expect(await ask(user)).toHaveTextContent("Not applied yet. Keeps this countdown available to resume. The task stays incomplete. Timer changes cannot be undone here; use Track afterward.");
});

test("a change with nothing to add says only that it is not applied; search appears after the first chat", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status))
    .mockResolvedValueOnce(json({ ...proposing, proposals: [{ ...proposal, kind: "update_task" }] }));
  const user = userEvent.setup(); render(<Assistant visible projectId={null} />);
  expect(screen.queryByRole("searchbox", { name: "Search chats" })).not.toBeInTheDocument();
  const card = await ask(user);
  expect(within(card).getByText("Not applied yet")).toBeVisible();
  expect(screen.getByRole("searchbox", { name: "Search chats" })).toBeVisible();
});

test("stopping the first question keeps the search field that explains an empty list", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockImplementationOnce(() => new Promise(() => {}));
  const user = userEvent.setup(); render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "Plan?{Enter}");
  await user.type(screen.getByRole("searchbox", { name: "Search chats" }), "essay");
  await user.click(screen.getByRole("button", { name: "Stop answering" }));
  expect(screen.getByRole("searchbox", { name: "Search chats" })).toHaveValue("essay");
  await user.clear(screen.getByRole("searchbox", { name: "Search chats" }));
  expect(screen.getByText("your chats will appear here")).toBeVisible();
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
});

test.each([
  ["in view", 700, 252],
  ["scrolled out of view", 900, 0],
])("an answer to a question %s moves the transcript by the right amount", async (_where, top, expectedScroll) => {
  let resolve!: (value: Response) => void;
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  const user = userEvent.setup(); render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "Plan?{Enter}");
  const transcript = screen.getByRole("region", { name: "Conversation" });
  transcript.scrollTop = 0;
  const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return this.matches(".ask-transcript") ? new DOMRect(376, 200, 780, 548) : new DOMRect(400, top, 550, 300);
  });
  try {
    await act(async () => resolve(json(reply)));
    expect(screen.getByText("A model reply.")).toBeVisible();
    expect(transcript).toHaveProperty("scrollTop", expectedScroll);
  } finally { bounds.mockRestore(); }
});

test("an Inbox reply's items and Track's picked task go back with the next message; an applied card keeps its item", async () => {
  const focus = { area: "inbox", ids: ["i1", "i2"] }, one = { area: "inbox", ids: ["i1"] };
  const proposal = { kind: "inbox_dismiss", arguments: { item_id: "i1" }, summary: 'Dismiss "Lab note" from the Inbox', undoable: false, preview: {},
    expected: { tasks: {}, session_id: null, session_revision: null, items: { i1: 1 } } };
  const base = { ...reply, sources: [], recent: [] };
  const asked: Record<string, unknown>[] = [];
  const answers = [{ ...base, kind: "answer", answer: "Your Inbox has 2 items.", focus }, { ...base, kind: "proposal", answer: "Ready to apply.", proposals: [proposal], focus: one }, { ...base, kind: "answer", answer: "Fine." }];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/status")) return json(status);
    const body = JSON.parse(String(init?.body));
    if (url.endsWith("/apply")) return json({ operation_id: body.operation_id, kind: "inbox_dismiss", summary: "", applied_at: "", undoable: false, replayed: false, focus: one });
    asked.push(body);
    return json(answers[asked.length - 1]);
  });
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} trackingTaskId="t1" />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  const say = async (text: string) => { await user.type(screen.getByRole("textbox", { name: "Question" }), `${text}{Enter}`); };
  await say("what's in my inbox");
  await screen.findByText("Your Inbox has 2 items.");
  await say("dismiss 1");
  expect(await screen.findByText(/There is no Undo here; change it in Inbox afterward/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(await screen.findByText("Dismissed. You can change this in Inbox.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  await say("reopen it");
  await screen.findByText("Fine.");
  expect(asked[0]).toMatchObject({ tracking: "t1" });
  expect(asked[0]).not.toHaveProperty("focus");
  expect(asked[1]).toMatchObject({ focus });
  expect(asked[2]).toMatchObject({ focus: one });
});

describe("follow-ups, suggestions and lists", () => {
  const none = { tasks: {}, session_id: null, session_revision: null };
  const base = { ...reply, sources: [], recent: [] };
  const plan = { kind: "assign_task_date", arguments: { task_id: "t1", date: "2026-12-25", start_time: "15:00" }, summary: 'Plan "Essay" on Fri 2026-12-25 at 3:00 PM', undoable: true, expected: { ...none, tasks: { t1: 3 } }, preview: {} };
  const draft = { intent: "assign_task_date", slots: { task: "Essay", date: "2026-12-25" }, round: 1 };
  const planned = { ...base, kind: "proposal", answer: "Ready to apply.", proposals: [plan], draft };
  const sunday = { ...planned, answer: "Changed to Sunday.", replaces: true, proposals: [{ ...plan, summary: 'Plan "Essay" on Sun 2026-12-27' }] };
  const rows = [
    { kind: "assign_task_date", arguments: { task_id: "t1", date: "2026-12-25" }, expected: { ...none, tasks: { t1: 3 } }, summary: 'Plan "Essay" on Fri 2026-12-25' },
    { kind: "remove_from_day", arguments: { task_id: "t2", placement_id: "p2" }, expected: { ...none, placements: { p2: 1 } }, summary: 'Take "Lab" off Thu 2026-12-24. The task itself stays' },
    { kind: "create_task", arguments: { title: "Quiz" }, expected: none, summary: 'Create task "Quiz"' },
  ];
  const list = { kind: "change_list", arguments: { changes: rows }, summary: "3 changes", undoable: true, expected: none, preview: {} };
  const listed = { ...base, kind: "proposal", answer: "Three changes are ready.", proposals: [list] };
  type Sent = { url: string; raw: string; body: Record<string, any> };
  type Answer = object | ((sent: Sent) => Response | Promise<Response>);
  const refuse = (code: number) => () => json({ error: { code: "x", message: "It changed." } }, code);
  const saved = (extra: object = {}) => ({ body }: Sent) => json({ operation_id: body.operation_id, kind: body.proposal.kind, summary: "Saved", applied_at: "x", undoable: true, replayed: false, ...extra });
  const savedList = (sent: Sent) => { const kept = sent.body.proposal.arguments.changes as typeof rows;
    return saved({ summary: `${kept.length} changes`, changes: kept.map(({ kind, summary }) => ({ kind, summary, task: { id: summary } })) })(sent); };

  /** Answers every request after the status check in order and keeps what was sent. */
  const open = async (...answers: Answer[]) => {
    const sent: Sent[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).endsWith("/status")) return json(status);
      const raw = String(init?.body);
      sent.push({ url: String(input), raw, body: JSON.parse(raw) });
      const answer = answers[sent.length - 1];
      return typeof answer === "function" ? answer(sent.at(-1)!) : json(answer);
    });
    const changed = vi.fn();
    const user = userEvent.setup();
    render(<Assistant visible projectId={null} onChanged={changed} />);
    await screen.findByRole("option", { name: "qwen3:4b" });
    const say = async (text: string) => { await user.type(screen.getByRole("textbox", { name: "Question" }), `${text}{Enter}`); await screen.findByRole("button", { name: "Ask" }); };
    const card = (summary: string) => within(screen.getByRole("article", { name: `Proposed change: ${summary}` }));
    return { user, sent, changed, say, card };
  };

  test("history holds the last six answered questions, without failed or cancelled ones", async () => {
    const answers: Answer[] = Array.from({ length: 7 }, (_, index) => ({ ...base, answer: `Answer ${index}.` }));
    answers.splice(1, 0, refuse(422), () => new Promise<Response>(() => {}));
    const { user, sent, say } = await open(...answers, { ...base, answer: "Last." });
    await say("q0");
    await say("bad");
    await user.clear(screen.getByRole("textbox", { name: "Question" }));
    await user.type(screen.getByRole("textbox", { name: "Question" }), "stopped{Enter}");
    await user.click(await screen.findByRole("button", { name: "Stop answering" }));
    await user.clear(screen.getByRole("textbox", { name: "Question" }));
    for (let index = 1; index < 7; index += 1) await say(`q${index}`);
    await say("end");
    expect(sent[0].body).not.toHaveProperty("history");
    expect(sent[3].body.history).toEqual([{ question: "q0", answer: "Answer 0." }]);
    expect(sent.at(-1)!.body.history).toEqual([1, 2, 3, 4, 5, 6].map((index) => ({ question: `q${index}`, answer: `Answer ${index}.` })));
  });

  test("history cuts long text by whole characters and names a pressed choice; a new chat has none", async () => {
    const clarify = { ...base, kind: "clarify", answer: "Which one?", draft, clarification: { questions: ["Which one?"], pending: { intent: "complete_task", slots: {}, round: 1 }, choices: { task_id: [{ value: "a", label: "Reading in History" }] } } };
    const { user, sent, say } = await open(clarify, { ...base, answer: "😀".repeat(4001) }, base, base);
    await say("Complete Reading");
    await user.click(screen.getByRole("button", { name: "Reading in History" }));
    await screen.findByRole("button", { name: "Ask" });
    await say("next");
    expect(sent[1].body).not.toHaveProperty("draft");
    expect(sent[2].body.history[1]).toEqual({ question: "Reading in History", answer: "😀".repeat(4000) });
    await user.click(screen.getByRole("button", { name: "New chat" }));
    await say("fresh");
    expect(sent[3].body).not.toHaveProperty("history");
    expect(sent[3].body).not.toHaveProperty("draft");
  });

  test("Start over drops the history", async () => {
    const clarify = { ...base, kind: "clarify", answer: "Which date?", clarification: { questions: ["Which date?"], pending: { intent: "assign_task_date", slots: {}, round: 1 }, choices: null } };
    const { user, sent, say } = await open(clarify, { ...base, answer: "Fresh." }, base);
    await say("move it");
    await user.click(screen.getByRole("button", { name: "Start over" }));
    await say("a");
    await say("b");
    expect(sent[1].body).not.toHaveProperty("history");
    expect(sent[2].body.history).toEqual([{ question: "a", answer: "Fresh." }]);
  });

  test("the draft goes back while the card is open, and the replaced card has no Apply", async () => {
    const { sent, say, card } = await open(planned, sunday);
    await say("plan essay friday 3pm");
    expect(card(plan.summary).getByRole("button", { name: "Apply" })).toBeEnabled();
    await say("actually Sunday");
    expect(sent[1].body.draft).toEqual(draft);
    expect(card(plan.summary).getByRole("status")).toHaveTextContent("Closed by your next message. Nothing was changed.");
    expect(card(plan.summary).queryByRole("button")).not.toBeInTheDocument();
    expect(card('Plan "Essay" on Sun 2026-12-27, starts at 3:00 PM').getByRole("button", { name: "Apply" })).toBeEnabled();
  });

  test.each([["applied", saved(), "Undo"], ["unverified", refuse(500), "Apply"]])("an %s card sends no draft and is never replaced", async (_name, answer, button) => {
    const { user, sent, say, card } = await open(planned, answer, sunday);
    await say("plan essay");
    await user.click(card(plan.summary).getByRole("button", { name: "Apply" }));
    await card(plan.summary).findByText(button === "Undo" ? "Applied." : /Save result unverified/);
    await say("actually Sunday");
    expect(sent[2].body).not.toHaveProperty("draft");
    expect(card(plan.summary).getByRole("button", { name: button })).toBeEnabled();
    expect(screen.queryByText(/Closed by your next message/)).not.toBeInTheDocument();
  });

  test("a dismissed card sends no draft; a refused one still does", async () => {
    const { user, sent, say, card } = await open(planned, refuse(409), { ...planned, proposals: [{ ...plan, summary: "Second" }], replaces: true }, base);
    await say("plan essay");
    await user.click(card(plan.summary).getByRole("button", { name: "Apply" }));
    await screen.findByRole("alert");
    await say("actually Sunday");
    expect(sent[2].body.draft).toEqual(draft);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await say("thanks");
    expect(sent[3].body).not.toHaveProperty("draft");
  });

  test("suggestions send their prompt as a message and go once a newer turn exists", async () => {
    let finish = (_response: Response) => {};
    const { user, sent, say } = await open({ ...base, suggestions: [{ label: "Start Essay", prompt: "Start Essay part 2" }, { label: "Help", prompt: "Help" }] },
      () => new Promise<Response>((resolve) => { finish = resolve; }));
    await say("hm");
    const group = screen.getByRole("group", { name: "Suggested messages" });
    expect(within(group).getAllByRole("button").map((button) => button.textContent)).toEqual(["Start Essay", "Help"]);
    within(group).getByRole("button", { name: "Start Essay" }).focus();
    await user.keyboard("{Enter}");
    expect(sent[1].body.prompt).toBe("Start Essay part 2");
    expect(sent[1].body).not.toHaveProperty("choice");
    expect(screen.getByText("Start Essay part 2")).toBeVisible();
    expect(screen.queryByRole("group", { name: "Suggested messages" })).not.toBeInTheDocument();
    await act(async () => finish(json({ ...base, answer: "Done." })));
    expect(await screen.findByText("Done.")).toBeVisible();
    expect(screen.queryByRole("group", { name: "Suggested messages" })).not.toBeInTheDocument();
  });

  test("a list sends only ticked rows, shows what was saved and has one Undo", async () => {
    const { user, sent, changed, say, card } = await open(listed, savedList, { operation_id: "u", action_operation_id: "op", undone_at: "y", summary: "Undid", replayed: false });
    await say("three things");
    const shown = card("3 changes");
    expect(shown.getByRole("heading", { name: "Review these changes" })).toBeVisible();
    expect(shown.getByText("3 of 3 selected")).toBeVisible();
    for (const box of shown.getAllByRole("checkbox")) { expect(box).toBeChecked(); await user.click(box); }
    expect(shown.getByText("0 of 3 selected")).toBeVisible();
    expect(shown.getByRole("button", { name: "Apply" })).toBeDisabled();
    await user.click(shown.getByRole("checkbox", { name: rows[2].summary }));
    await user.click(shown.getByRole("checkbox", { name: rows[0].summary }));
    await user.click(shown.getByRole("button", { name: "Apply" }));
    const kept = await shown.findByRole("list", { name: "Saved changes" });
    expect(sent[1].body.proposal).toEqual({ ...list, arguments: { changes: [rows[0], rows[2]] } });
    expect(within(kept).getAllByRole("listitem").map((item) => item.textContent)).toEqual([rows[0].summary, rows[2].summary]);
    expect(shown.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(shown.getByRole("heading", { name: "2 changes" })).toBeVisible();
    expect(changed).toHaveBeenCalledTimes(1);
    await user.click(shown.getByRole("button", { name: "Undo" }));
    expect(await shown.findByText(/Undone/)).toBeVisible();
    expect(changed).toHaveBeenCalledTimes(2);
  });

  test("after a lost reply the ticks stay locked and the retry is byte-identical", async () => {
    const { user, sent, say, card } = await open(listed, () => Promise.reject(new TypeError("lost")), savedList);
    await say("three things");
    const shown = card("3 changes");
    await user.click(shown.getByRole("checkbox", { name: rows[1].summary }));
    await user.click(shown.getByRole("button", { name: "Apply" }));
    await shown.findByRole("alert");
    for (const box of shown.getAllByRole("checkbox")) expect(box).toBeDisabled();
    await user.click(shown.getByRole("checkbox", { name: rows[1].summary }));
    expect(shown.getByText("2 of 3 selected")).toBeVisible();
    await user.click(shown.getByRole("button", { name: "Apply" }));
    await shown.findByRole("button", { name: "Undo" });
    expect(sent[2].raw).toBe(sent[1].raw);
  });

  test("a clearly refused list can be cancelled, like other cards", async () => {
    const { user, say, card } = await open(listed, refuse(409));
    await say("three things");
    const shown = card("3 changes");
    await user.click(shown.getByRole("button", { name: "Apply" }));
    expect(await shown.findByRole("alert")).toHaveTextContent("It changed.");
    await user.click(shown.getByRole("button", { name: "Cancel" }));
    expect(shown.getByText("Cancelled. Nothing was changed.")).toBeVisible();
    expect(shown.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  test.each([
    ["remove_from_day", { task_id: "t1", placement_id: "p1" }, "Remove from day", "Removed from that day. The task itself is still saved."],
    ["set_start_time", { task_id: "t1", placement_id: "p1", start_time: "15:00" }, "Set time", "Start time set to 3:00 PM."],
  ])("%s applies, refreshes the screens and offers Undo", async (kind, args, confirm, text) => {
    const { user, sent, changed, say, card } = await open({ ...planned, proposals: [{ ...plan, kind, arguments: args, summary: "Change Essay at 3:00 PM" }] }, saved());
    await say("change it");
    const shown = card("Change Essay at 3:00 PM");
    await user.click(shown.getByRole("button", { name: confirm }));
    expect(await shown.findByText(text)).toBeVisible();
    expect(shown.getByRole("button", { name: "Undo" })).toBeVisible();
    expect(sent[1].body.proposal.arguments).toEqual(args);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test("a reopened task offers to start it", async () => {
    const reopen = { ...proposal, arguments: { task_id: "t1", complete: false }, summary: 'Reopen "Essay"' };
    const { user, sent, say, card } = await open({ ...base, proposals: [reopen] }, saved({ task: { id: "t1", title: "Essay" } }), { ...base, answer: "How long?" });
    await say("reopen essay");
    expect(screen.queryByRole("button", { name: "Start Essay" })).not.toBeInTheDocument();
    await user.click(card('Reopen "Essay"').getByRole("button", { name: "Reopen task" }));
    await user.click(await screen.findByRole("button", { name: "Start Essay" }));
    expect(await screen.findByText("How long?")).toBeVisible();
    expect(sent[2].body.prompt).toBe("Start Essay");
    expect(screen.queryByRole("button", { name: "Start Essay" })).not.toBeInTheDocument();
  });

  test("parts left out of a request stay readable above a timer or completion card", async () => {
    const { say } = await open({ ...base, answer: "Ready to apply.\nNot included: “sing”. I can't do that.", proposals: [proposal], route: { intent: "multiple", agents: [] } });
    await say("complete essay and sing");
    expect(screen.getByText(/Not included: “sing”/)).toBeVisible();
  });

  const tasks = (...titles: string[]) => ({ tool: "list_tasks", arguments: {}, data: { status: "incomplete", level: "all", items: titles.map((title) => ({ task_id: title, title, completed: false })) } });
  test("an empty source is hidden only beside one that has something", async () => {
    const week = { ...tasks("Essay"), tool: "get_week_plan" };
    const { user, say } = await open({ ...base, sources: [tasks(), week, summary] }, { ...base, sources: [tasks()] });
    await say("due");
    await user.click(screen.getByText("1 record used"));
    expect(screen.getByText("Week plan")).toBeVisible();
    expect(screen.getByText("Saved time and completion")).toBeVisible();
    expect(screen.queryByText("Task list")).not.toBeInTheDocument();
    await say("tasks");
    await user.click(screen.getByText("Sources used · 1"));
    expect(screen.getByText("Task list")).toBeVisible();
    expect(screen.getByText("No matching planned work or tasks.")).toBeVisible();
  });
});

test("a finish card lists the open tasks and offers a new project only once it is applied", async () => {
  const finish = { ...proposal, kind: "finish_project", arguments: { project_id: "p1" }, summary: 'Finish "Essay"',
    preview: { items: [{ id: "t1", title: "Outline", parent_title: "Draft" }], countdown: { task_id: "t1", task_title: "Outline" }, completed: 2, total: 3 } };
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json({ ...proposing, proposals: [finish] }))
    .mockImplementationOnce((_url, init) => Promise.resolve(json({ operation_id: JSON.parse(init?.body as string).operation_id, kind: "finish_project", summary: "Finished", applied_at: "x", undoable: true, replayed: false, completed_tasks: 1 })))
    .mockResolvedValueOnce(json({ operation_id: "u", action_operation_id: "op", undone_at: "y", summary: "Undid", replayed: false }));
  const onNewProject = vi.fn();
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} onNewProject={onNewProject} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "finish essay");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  const card = within(await screen.findByRole("article", { name: 'Proposed change: Finish "Essay"' }));
  expect(within(card.getByRole("list", { name: "Tasks to mark done" })).getByRole("listitem")).toHaveTextContent("OutlineSubtask of Draft");
  expect(card.queryByRole("button", { name: "Start a new project" })).not.toBeInTheDocument();
  await user.click(card.getByRole("button", { name: "Finish project" }));
  await user.click(await card.findByRole("button", { name: "Start a new project" }));
  expect(onNewProject).toHaveBeenCalledTimes(1);
  await user.click(card.getByRole("button", { name: "Undo" }));
  expect(await card.findByText(/^Undone\..*The countdown was not restarted\.$/)).toBeVisible();
  expect(card.queryByRole("button", { name: "Start a new project" })).not.toBeInTheDocument();
});

test("a reopen card has no Undo and says what to do instead", async () => {
  const reopen = { ...proposal, kind: "reopen_project", arguments: { project_id: "p1" }, summary: 'Reopen "Essay"', undoable: false };
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json({ ...proposing, proposals: [reopen] }))
    .mockImplementationOnce((_url, init) => Promise.resolve(json({ operation_id: JSON.parse(init?.body as string).operation_id, kind: "reopen_project", summary: "Reopened", applied_at: "x", undoable: false, replayed: false, reopened_tasks: 1 })));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  await user.type(screen.getByRole("textbox", { name: "Question" }), "reopen essay");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  const card = within(await screen.findByRole("article", { name: 'Proposed change: Reopen "Essay"' }));
  expect(card.getByText(/finish the project again instead/)).toBeVisible();
  await user.click(card.getByRole("button", { name: "Reopen project" }));
  expect(await card.findByText("Project reopened. Finish it again if you need to.")).toBeVisible();
  expect(card.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
});

test("a project card hides the usual reply but keeps anything more it says", async () => {
  const usual = 'Ready to apply: Create project "Essay 2". Review it, then choose Apply. Nothing has changed yet.';
  const create = { ...proposal, kind: "create_project", arguments: { name: "Essay 2" }, summary: 'Create project "Essay 2"' };
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json({ ...proposing, answer: usual, proposals: [create] }))
    .mockResolvedValueOnce(json({ ...proposing, answer: `You already have a project called "Essay".\n${usual}\nNot included: “sing”.`, proposals: [create] }));
  const user = userEvent.setup();
  render(<Assistant visible projectId={null} />);
  await screen.findByRole("option", { name: "qwen3:4b" });
  const say = async (text: string) => {
    await user.type(screen.getByRole("textbox", { name: "Question" }), text);
    await user.click(screen.getByRole("button", { name: "Ask" }));
  };
  await say("create a project");
  expect(await screen.findByRole("article", { name: 'Proposed change: Create project "Essay 2"' })).toBeVisible();
  expect(screen.queryByText(/Ready to apply/)).not.toBeInTheDocument();
  await say("create it again and sing");
  expect(await screen.findByText('You already have a project called "Essay".')).toBeVisible();
  expect(screen.getByText(/Not included: “sing”/)).toBeVisible();
  expect(screen.queryByText(/Ready to apply|Review it/)).not.toBeInTheDocument();
});

describe("goals", () => {
  const base = { ...reply, sources: [], recent: [], proposals: [] };
  const goal = { run: "run1", kind: "plan_week" };
  const planCard = (id: string, title: string) => ({ id, kind: "goal_card", title, undoable: true, notes: { late: [], did_not_fit: [], left: [], google: false, undo: "" },
    rows: [{ index: 0, summary: "Plan Essay", day: "2026-12-26", suggested: false, no_estimate: false, late: false, moved_from: null, project_name: "History" }] });
  const asking = { ...base, kind: "answer", goal: { ...goal, asks: "project" }, answer: "Which project?", choices: [{ label: "History", goal_answer: "p1" }, { label: "Biology", goal_answer: "p2" }] };
  const planned = { ...base, kind: "answer", goal, card: planCard("c1", "First plan"), answer: "Ready to review: 1 change. Nothing has changed yet." };

  /** Answers every request after the status check in order and keeps each body. */
  const open = async (...answers: ((body: any) => object)[]) => {
    const sent: any[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).endsWith("/status")) return json(status);
      sent.push(JSON.parse(String(init?.body)));
      return json(answers[sent.length - 1](sent.at(-1)));
    });
    const changed = vi.fn();
    const user = userEvent.setup();
    render(<Assistant visible projectId={null} onChanged={changed} />);
    await screen.findByRole("option", { name: "qwen3:4b" });
    const say = async (text: string) => { await user.type(screen.getByRole("textbox", { name: "Question" }), `${text}{Enter}`); await screen.findByRole("button", { name: "Ask" }); };
    return { user, sent, changed, say };
  };
  const saved = (body: any) => ({ operation_id: body.operation_id, kind: "change_list", summary: "Saved", applied_at: "x", undoable: true, replayed: false });

  test("a goal card reply shows the plan; once applied, the next message no longer carries it", async () => {
    const { user, sent, changed, say } = await open(() => planned, saved, () => base);
    await say("plan my week");
    const card = within(screen.getByRole("article", { name: "Proposed plan: First plan" }));
    expect(card.getByRole("checkbox", { name: "Plan Essay" })).toBeChecked();
    expect(screen.getByText(/Nothing has changed yet/)).toBeVisible();
    expect(screen.queryByText("Sources · none matched")).not.toBeInTheDocument();
    await user.click(card.getByRole("button", { name: "Apply 1 change" }));
    expect(await card.findByRole("button", { name: "Undo" })).toBeVisible();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Nothing has changed yet/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Ready to review/)).not.toBeInTheDocument();
    await say("thanks");
    expect(sent[2]).not.toHaveProperty("goal");
  });

  test("a goal question's choice sends the goal's answer", async () => {
    const { user, sent, say } = await open(
      () => asking,
      () => planned);
    await say("break it down");
    expect(screen.getByText("Which project?")).toBeVisible();
    await user.click(within(screen.getByRole("group", { name: "Answers" })).getByRole("button", { name: "Biology" }));
    expect(await screen.findByRole("article", { name: "Proposed plan: First plan" })).toBeVisible();
    expect(sent[0]).not.toHaveProperty("goal");
    expect(sent[1].goal).toEqual({ run: "run1", answer: "p2" });
    expect(screen.queryByRole("group", { name: "Answers" })).not.toBeInTheDocument();
  });

  test("a typed message after a goal question names the goal without an answer; after another reply it does not", async () => {
    const { sent, say } = await open(() => asking, () => base, () => base);
    await say("break it down");
    await say("the biology one");
    expect(sent[1].prompt).toBe("the biology one");
    expect(sent[1].goal).toEqual({ run: "run1" });
    await say("thanks");
    expect(sent[2]).not.toHaveProperty("goal");
  });

  test("the next message carries the open plan, and a new plan closes it", async () => {
    const { sent, say } = await open(() => planned, () => ({ ...planned, card: planCard("c2", "Second plan") }));
    await say("plan my week");
    await say("leave Friday free");
    expect(sent[1].goal).toEqual({ card: "c1" });
    const first = within(screen.getByRole("article", { name: "Proposed plan: First plan" }));
    expect(first.getByRole("status")).toHaveTextContent("Closed by your next message. Nothing was changed.");
    expect(first.queryByRole("button")).not.toBeInTheDocument();
    expect(within(screen.getByRole("article", { name: "Proposed plan: Second plan" })).getByRole("button", { name: "Apply 1 change" })).toBeEnabled();
  });

  test("the day the page was given is marked as today, not the shown week's first day", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => json(String(input).endsWith("/status") ? status : planned));
    render(<Assistant visible projectId={null} date="2026-12-21" today="2026-12-26" />);
    await screen.findByRole("option", { name: "qwen3:4b" });
    await userEvent.type(screen.getByRole("textbox", { name: "Question" }), "plan my week{Enter}");
    const card = within(await screen.findByRole("article", { name: "Proposed plan: First plan" }));
    expect(card.getByRole("heading", { level: 4 })).toHaveTextContent(/^Today · /);
  });

  test("an applied plan drops the whole ready sentence, also with a period in a project name", async () => {
    const ready = "Ready to review: 1 change for Node.js app.";
    const { user, say } = await open(() => ({ ...planned, goal: { ...goal, ready }, answer: `${ready} Nothing has changed yet. Friday stays free.` }), saved);
    await say("break it down");
    expect(screen.getByText(ready)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Apply 1 change" }));
    await screen.findByRole("button", { name: "Undo" });
    expect(screen.getByText("Friday stays free.")).toBeVisible();
    expect(screen.queryByText(/Ready to review|js app|Nothing has changed yet/)).not.toBeInTheDocument();
  });

  const draft = { intent: "assign_task_date", slots: { task: "Essay" }, round: 1 };
  const change = { ...base, kind: "proposal", answer: "Ready to apply.", draft, proposals: [{ kind: "assign_task_date", arguments: { task_id: "t1", date: "2026-12-25" },
    summary: 'Plan "Essay" on Fri 2026-12-25', undoable: true, expected: { tasks: { t1: 3 }, session_id: null, session_revision: null }, preview: {} }] };
  const changeCard = () => within(screen.getByRole("article", { name: /^Proposed change: Plan "Essay"/ }));

  test("a goal reply that replaces an open change card closes it", async () => {
    const { sent, say } = await open(() => change, () => ({ ...planned, replaces: true }));
    await say("plan essay friday");
    await say("plan my week");
    expect(sent[1].draft).toEqual(draft);
    expect(changeCard().getByRole("status")).toHaveTextContent("Closed by your next message. Nothing was changed.");
    expect(changeCard().queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply 1 change" })).toBeEnabled();
  });

  test("a goal question closes the open change card, and a later plan leaves other cards alone", async () => {
    // The service answers a goal question with replaces: true when a change card was open.
    const { user, sent, say } = await open(() => change, () => ({ ...asking, replaces: true }), () => ({ ...planned, replaces: true }));
    await say("plan essay friday");
    await say("break it down");
    expect(sent[1]).toHaveProperty("draft");
    expect(changeCard().getByRole("status")).toHaveTextContent("Closed by your next message. Nothing was changed.");
    expect(changeCard().queryByRole("button")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Biology" }));
    await screen.findByRole("article", { name: "Proposed plan: First plan" });
    expect(sent[2].goal).toEqual({ run: "run1", answer: "p2" });
  });

  test("after a typed never mind the goal's run is not sent again", async () => {
    const { sent, say } = await open(() => asking, () => ({ ...base, kind: "answer", goal, answer: "OK, cancelled. Nothing was changed." }), () => base);
    await say("break it down");
    await say("never mind");
    expect(sent[1].goal).toEqual({ run: "run1" });
    expect(screen.queryByRole("group", { name: "Answers" })).not.toBeInTheDocument();
    await say("what is due today");
    expect(sent[2]).not.toHaveProperty("goal");
  });
});
