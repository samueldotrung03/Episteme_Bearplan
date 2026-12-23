import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { AssistantQuiz } from "./AssistantQuiz";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const queue = (...fronts: string[]) => ({ cards: fronts.map((front) => ({ id: front, front, due_at: "2026-12-22T08:00:00Z", revision: 1 })), total_due: fronts.length, as_of: "2026-12-22T09:00:00Z" });
const saved = { card: {}, review: { next_due_at: "2026-12-24T09:00:00Z" } };

test("reveals, rates and moves to the next card", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(queue("Osmosis?", "DNA?")))
    .mockResolvedValueOnce(json({ card_id: "Osmosis?", revision: 1, back: "Water moves" }))
    .mockResolvedValueOnce(json(saved)).mockResolvedValueOnce(json(queue("DNA?")));
  const user = userEvent.setup();
  render(<AssistantQuiz />);
  expect(await screen.findByRole("heading", { name: "Osmosis?" })).toBeVisible();
  expect(screen.queryByText("Water moves")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Good/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Reveal answer" }));
  expect(await screen.findByText("Water moves")).toBeVisible();
  await user.click(screen.getByRole("button", { name: /^Good/ }));
  expect(await screen.findByRole("heading", { name: "DNA?" })).toHaveFocus();
  expect(screen.queryByText("Water moves")).not.toBeInTheDocument();
  const body = JSON.parse((fetcher.mock.calls[2][1] as RequestInit).body as string);
  expect(body).toMatchObject({ rating: "good", expected_revision: 1 });
});

test("an unconfirmed rating can only be repeated with the same ID", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(queue("Osmosis?")))
    .mockResolvedValueOnce(json({ card_id: "Osmosis?", revision: 1, back: "Water moves" }))
    .mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(json(saved)).mockResolvedValueOnce(json(queue()));
  const user = userEvent.setup();
  render(<AssistantQuiz />);
  await user.click(await screen.findByRole("button", { name: "Reveal answer" }));
  await user.click(await screen.findByRole("button", { name: /^Hard/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("never saved twice");
  expect(screen.getByRole("button", { name: /^Easy/ })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: /^Hard/ }));
  expect(await screen.findByRole("heading", { name: "All caught up for now" })).toBeVisible();
  const ids = [2, 3].map((call) => JSON.parse((fetcher.mock.calls[call][1] as RequestInit).body as string).operation_id);
  expect(ids[0]).toBe(ids[1]);
});

test("a card changed elsewhere is dropped and the due cards can be loaded again", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(queue("Osmosis?")))
    .mockResolvedValueOnce(json({ error: { message: "This card changed." } }, 409)).mockResolvedValueOnce(json(queue("New text?")));
  const user = userEvent.setup();
  render(<AssistantQuiz />);
  await user.click(await screen.findByRole("button", { name: "Reveal answer" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This card changed.");
  await user.click(screen.getByRole("button", { name: "Load due cards" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "New text?" })).toBeVisible());
});
