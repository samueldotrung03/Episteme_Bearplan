import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { ForestCollection } from "./Forest";
import { NO_DATA_RECORDED } from "./EmptyState";
import type { ForestTree } from "./api";

const tree = (over: Partial<ForestTree> = {}): ForestTree => ({
  id: "tree-1", species: "pine", stage: "mature", progress: 1, outcome: "mature",
  session_id: "session-1", task_title: "Reading at session start", project_name: "Original seminar", parent_title: "Original chapter",
  started_at: "2026-10-20T16:00:00.000000Z", finished_at: "2026-10-20T16:01:00.000000Z", duration_minutes: 1, active_seconds: 60,
  ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("the forest shows saved mature and unfinished outcomes with historical session context", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ trees: [tree(), tree({ id: "tree-2", session_id: "session-2", stage: "seedling", progress: 0.25, outcome: "unfinished", active_seconds: 15, task_title: "Stopped reading" })] }));
  const user = userEvent.setup();
  render(<ForestCollection visible lastSessionId="session-2" />);
  const forest = screen.getByRole("region", { name: "Forest collection" });
  const mature = await within(forest).findByRole("button", { name: "Reading at session start, Pine mature" });
  const unfinished = within(forest).getByRole("button", { name: "Stopped reading, Pine seedling" });
  expect(within(forest).queryByRole("list", { name: "Saved trees" })).not.toBeInTheDocument();
  expect(within(forest).queryByText("Mature Pine")).not.toBeInTheDocument();
  expect(within(forest).queryByText(/confirmed active time/)).not.toBeInTheDocument();
  await user.click(mature);
  const dialog = within(forest).getByRole("dialog", { name: "Reading at session start" });
  expect(within(dialog).getByText("Mature Pine")).toBeVisible();
  expect(within(dialog).getByText("Original seminar / Original chapter")).toBeVisible();
  expect(within(dialog).getByText(/1 min confirmed active time/)).toBeVisible();
  expect(within(dialog).getByText(/1 minute countdown/)).toBeVisible();
  expect(dialog.querySelector("time")).not.toBeNull();
  await user.click(unfinished);
  const next = within(forest).getByRole("dialog", { name: "Stopped reading" });
  expect(within(next).getByText("Unfinished Pine")).toBeVisible();
  expect(within(next).getByText(/0 min confirmed active time/)).toBeVisible();
  expect(within(forest).queryByText("Mature Pine")).not.toBeInTheDocument();
  expect(within(forest).getAllByRole("dialog")).toHaveLength(1);
  expect(fetcher).toHaveBeenCalledWith("/api/forest", expect.objectContaining({ signal: expect.any(AbortSignal) }));
});

test("an empty forest explains new-session eligibility and unfinished trees", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ trees: [] }));
  render(<ForestCollection visible lastSessionId={null} />);
  expect(await screen.findByText(NO_DATA_RECORDED)).toBeVisible();
  expect(screen.getByText("Finish a focus session to grow your first tree.")).toBeVisible();
  expect(screen.getByText(/Trees begin with new countdowns/)).toHaveTextContent("earlier sessions stay unchanged");
});

test("forest failures preserve the saved collection and offer a working retry", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json({ trees: [tree()] }))
    .mockResolvedValueOnce(json({ error: { message: "Forest storage is unavailable." } }, 503))
    .mockResolvedValueOnce(json({ trees: [tree(), tree({ id: "tree-2", task_title: "New saved work" })] }));
  const user = userEvent.setup();
  render(<ForestCollection visible lastSessionId="session-1" />);
  await screen.findByRole("button", { name: "Reading at session start, Pine mature" });
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(await screen.findByRole("alert")).toHaveTextContent("Forest storage is unavailable");
  expect(screen.getByRole("button", { name: "Reading at session start, Pine mature" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("button", { name: "New saved work, Pine mature" })).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

test("forest loads on Track visibility and refreshes when another session is finalized", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ trees: [] }));
  const { rerender } = render(<ForestCollection visible={false} lastSessionId={null} />);
  expect(fetcher).not.toHaveBeenCalled();
  rerender(<ForestCollection visible lastSessionId={null} />);
  await screen.findByText(NO_DATA_RECORDED);
  fetcher.mockResolvedValue(json({ trees: [tree()] }));
  rerender(<ForestCollection visible lastSessionId="session-1" />);
  expect(await screen.findByRole("button", { name: "Reading at session start, Pine mature" })).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test("a superseded forest response cannot replace newer session results", async () => {
  let resolveOld!: (value: Response) => void;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveOld = resolve; }))
    .mockResolvedValue(json({ trees: [tree({ task_title: "Newest saved work" })] }));
  const { rerender } = render(<ForestCollection visible lastSessionId={null} />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading forest");
  rerender(<ForestCollection visible lastSessionId="session-1" />);
  await screen.findByRole("button", { name: "Newest saved work, Pine mature" });
  await act(async () => resolveOld(json({ trees: [] })));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("button", { name: "Newest saved work, Pine mature" })).toBeVisible();
  expect(screen.queryByText(NO_DATA_RECORDED)).not.toBeInTheDocument();
});

test("saved trees share one isometric plot in oldest-first slots", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ trees: [
    tree({ id: "later", started_at: "2026-10-27T08:10:00.000000Z", stage: "seedling", progress: 0.3, outcome: "unfinished", task_title: "Map the west bed" }),
    tree({ id: "earlier", started_at: "2026-10-12T14:00:00.000000Z", task_title: "Transcribe interviews" }),
  ] }));
  render(<ForestCollection visible lastSessionId="session-1" />);
  const scene = await screen.findByRole("group", { name: "Isometric forest" });
  const art = scene.querySelectorAll(".tree-art");
  expect(art).toHaveLength(2);
  expect(art[0]).toHaveAttribute("data-slot", "0");
  expect(art[0]).toHaveAttribute("data-x", "0");
  expect(art[0]).toHaveAttribute("data-z", "0");
  expect(art[0]).toHaveAttribute("data-y", "3");
  expect(art[1]).toHaveAttribute("data-slot", "1");
  expect(art[1]).toHaveAttribute("data-x", "1");
  expect(art[1]).toHaveAttribute("data-y", "1");
  expect(scene.querySelector(".forest-top-top")).not.toBeNull();
  expect(scene.querySelector(".forest-soil-side")).not.toBeNull();
  expect(screen.queryByRole("list", { name: "Saved trees" })).not.toBeInTheDocument();
  expect(art[0]).toHaveAccessibleName("Transcribe interviews, Pine mature");
  expect(art[1]).toHaveAccessibleName("Map the west bed, Pine seedling");
  expect(art[0]).toHaveAttribute("role", "button");
});

test("saved species keep their own artwork and labels in the forest", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ trees: [
    tree({ id: "birch", species: "birch" }),
    tree({ id: "oak", species: "oak", stage: "sapling", progress: 0.6, outcome: "unfinished" }),
    tree({ id: "cherry", species: "cherry", stage: "seedling", progress: 0.1, outcome: "unfinished" }),
  ] }));
  const user = userEvent.setup();
  render(<ForestCollection visible lastSessionId="session-1" />);
  const birch = await screen.findByRole("button", { name: "Reading at session start, Birch mature" });
  expect(screen.getByRole("button", { name: "Reading at session start, Oak sapling" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Reading at session start, Cherry seedling" })).toBeVisible();
  expect(screen.queryByRole("img", { name: "Birch mature" })).not.toBeInTheDocument();
  expect(screen.queryByText("Mature Birch")).not.toBeInTheDocument();
  await user.click(birch);
  const dialog = screen.getByRole("dialog", { name: "Reading at session start" });
  expect(within(dialog).getByText("Mature Birch")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Reading at session start, Oak sapling" }));
  expect(within(screen.getByRole("dialog")).getByText("Unfinished Oak")).toBeVisible();
  expect(screen.queryByText("Mature Birch")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Reading at session start, Cherry seedling" }));
  expect(within(screen.getByRole("dialog")).getByText("Unfinished Cherry")).toBeVisible();
});

test("a tree opens from the keyboard, closes with Escape or Close, and drops a stale selection", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ trees: [
    tree({ id: "later", started_at: "2026-10-27T08:10:00.000000Z", stage: "seedling", progress: 0.3, outcome: "unfinished", task_title: "Map the west bed" }),
    tree({ id: "earlier", started_at: "2026-10-12T14:00:00.000000Z", task_title: "Transcribe interviews" }),
  ] }));
  const user = userEvent.setup();
  const { rerender } = render(<ForestCollection visible lastSessionId="session-1" />);
  const earlier = await screen.findByRole("button", { name: "Transcribe interviews, Pine mature" });
  earlier.focus();
  await user.keyboard("{Enter}");
  let dialog = screen.getByRole("dialog", { name: "Transcribe interviews" });
  expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();
  expect(within(dialog).getByText("Mature Pine")).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(earlier).toHaveFocus();

  await user.keyboard(" ");
  dialog = screen.getByRole("dialog", { name: "Transcribe interviews" });
  expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();
  await user.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(earlier).toHaveFocus();

  await user.click(screen.getByRole("button", { name: "Map the west bed, Pine seedling" }));
  expect(screen.getByRole("dialog", { name: "Map the west bed" })).toBeVisible();
  rerender(<ForestCollection visible={false} lastSessionId="session-1" />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  rerender(<ForestCollection visible lastSessionId="session-1" />);
  expect(await screen.findByRole("button", { name: "Map the west bed, Pine seedling" })).toBeVisible();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Transcribe interviews, Pine mature" }));
  expect(screen.getByRole("dialog", { name: "Transcribe interviews" })).toBeVisible();
  fetcher.mockResolvedValue(json({ trees: [tree({ id: "later", started_at: "2026-10-27T08:10:00.000000Z", stage: "seedling", progress: 0.3, outcome: "unfinished", task_title: "Map the west bed" })] }));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(await screen.findByRole("button", { name: "Map the west bed, Pine seedling" })).toBeVisible();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.queryByRole("button", { name: "Transcribe interviews, Pine mature" })).not.toBeInTheDocument();
});

test("an include filter packs the matching trees and an empty match keeps the plot and sky", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ trees: [
    tree(),
    tree({ id: "tree-2", session_id: "session-2", task_title: "Other work", project_name: "Inbox" }),
  ] }));
  const { rerender } = render(<ForestCollection visible lastSessionId={null} include={(item) => item.project_name === "Original seminar"} />);
  expect(await screen.findByRole("button", { name: "Reading at session start, Pine mature" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Other work, Pine mature" })).not.toBeInTheDocument();
  rerender(<ForestCollection visible lastSessionId={null} include={() => false} />);
  expect(screen.queryByRole("button", { name: /Pine/ })).not.toBeInTheDocument();
  expect(screen.queryByText(NO_DATA_RECORDED)).not.toBeInTheDocument();
  const sky = document.querySelector(".forest-sky");
  expect(sky).toHaveAttribute("aria-hidden", "true");
  expect(sky?.querySelector(".forest-sun")).not.toBeNull();
  expect(sky?.querySelector(".forest-moon")).not.toBeNull();
  expect(document.querySelector(".forest-scene")).not.toBeNull();
});

test("in the Mac window tree details stay below the bar when their tree scrolls away or under it", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ trees: [tree()] }));
  let treeTop = 300;
  const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 0, 0));
  const treeBounds = vi.spyOn(SVGElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(100, treeTop, 40, 40));
  try {
    const user = userEvent.setup();
    render(<ForestCollection visible lastSessionId="session-1" />);
    await user.click(await screen.findByRole("button", { name: "Reading at session start, Pine mature" }));
    const popup = screen.getByRole("dialog", { name: "Reading at session start" });
    const top = (at: number) => { treeTop = at; act(() => { window.dispatchEvent(new Event("scroll")); }); return popup.style.top; };
    expect(top(300)).toBe("348px"); // Below its tree.
    expect(top(-200)).toBe("8px");
    document.documentElement.dataset.window = "mac";
    expect(top(300)).toBe("348px");
    expect(top(-200)).toBe("60px");
    expect(top(5)).toBe("60px"); // The tree is behind the 52 px bar.
  } finally { delete document.documentElement.dataset.window; bounds.mockRestore(); treeBounds.mockRestore(); }
});
