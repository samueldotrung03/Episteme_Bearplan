import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { ForestCollection } from "./Forest";
import type { ForestTree } from "./api";

const tree = (over: Partial<ForestTree> = {}): ForestTree => ({
  id: "tree-1", species: "pine", stage: "mature", progress: 1, outcome: "mature",
  session_id: "session-1", task_title: "Reading at session start", project_name: "Original seminar", parent_title: "Original chapter",
  started_at: "2026-10-20T16:00:00.000000Z", finished_at: "2026-10-20T16:01:00.000000Z", duration_minutes: 1, active_seconds: 60,
  ...over,
});
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

test("pointer down outside the tree popup closes it and pointer down inside does not", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ trees: [
    tree(),
    tree({ id: "tree-2", session_id: "session-2", task_title: "Map the west bed", stage: "seedling", progress: 0.2, outcome: "unfinished" }),
  ] }));
  const user = userEvent.setup();
  render(<ForestCollection visible lastSessionId="session-1" />);
  await user.click(await screen.findByRole("button", { name: "Reading at session start, Pine mature" }));
  const dialog = screen.getByRole("dialog", { name: "Reading at session start" });
  fireEvent.pointerDown(within(dialog).getByRole("heading", { name: "Reading at session start" }));
  expect(screen.getByRole("dialog", { name: "Reading at session start" })).toBeVisible();
  const title = within(dialog).getByRole("heading", { name: "Reading at session start" });
  if (title.firstChild) fireEvent.pointerDown(title.firstChild);
  expect(screen.getByRole("dialog")).toBeVisible();
  fireEvent.pointerDown(dialog);
  expect(screen.getByRole("dialog")).toBeVisible();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Reading at session start, Pine mature" }));
  expect(screen.getByRole("dialog", { name: "Reading at session start" })).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Reading at session start, Pine mature" }));
  await user.click(screen.getByRole("button", { name: "Map the west bed, Pine seedling" }));
  expect(within(screen.getByRole("dialog")).getByText("Unfinished Pine")).toBeVisible();

  const openTree = screen.getByRole("button", { name: "Map the west bed, Pine seedling" });
  await user.click(openTree);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
