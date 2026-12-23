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
