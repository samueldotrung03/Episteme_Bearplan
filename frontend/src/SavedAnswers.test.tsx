import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError, type SavedAnswer } from "./api";
import * as api from "./api";
import { SavedAnswers } from "./SavedAnswers";

const older: SavedAnswer = { id: "old", question: "Older question", answer: "Older answer", created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z" };
const newer: SavedAnswer = { id: "new", question: "Newer question", answer: "Newer answer", created_at: "2026-12-07T12:00:00Z", updated_at: "2026-12-07T12:00:00Z" };

test("lists saved answers newest first and describes the empty list", async () => {
  vi.spyOn(api, "listAnswers").mockResolvedValue([older]);
  const { rerender } = render(<SavedAnswers visible />);
  expect(await screen.findByRole("heading", { name: "Older question" })).toBeVisible();
  expect(screen.getByText("Older answer")).toBeVisible();
  vi.mocked(api.listAnswers).mockResolvedValue([]);
  rerender(<SavedAnswers visible={false} />);
  rerender(<SavedAnswers visible />);
  expect(await screen.findByText(/No saved answers yet/)).toBeVisible();
});

test("shows answers newest first when the service returns an older order", async () => {
  vi.spyOn(api, "listAnswers").mockResolvedValue([older, newer]);
  render(<SavedAnswers visible />);
  const headings = await screen.findAllByRole("heading", { level: 4 });
  expect(headings.map((heading) => heading.textContent)).toEqual(["Newer question", "Older question"]);
});

test("adds, edits and deletes a saved answer after confirmation", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "listAnswers").mockResolvedValue([]);
  const create = vi.spyOn(api, "createAnswer").mockResolvedValue({
    id: "a1", question: "Why this team?", answer: "Hard problems.", created_at: "2026-12-07T20:00:00Z", updated_at: "2026-12-07T20:00:00Z",
  });
  const update = vi.spyOn(api, "updateAnswer").mockResolvedValue({
    id: "a1", question: "Why this team?", answer: "Hard problems. carefully.", created_at: "2026-12-07T20:00:00Z", updated_at: "2026-12-07T21:00:00Z",
  });
  const remove = vi.spyOn(api, "deleteAnswer").mockResolvedValue();
  render(<SavedAnswers visible />);
  expect(await screen.findByText(/No saved answers yet/)).toBeVisible();
  await user.type(screen.getByLabelText("Question"), "Why this team?");
  await user.type(screen.getByLabelText("Answer"), "Hard problems.");
  await user.click(screen.getByRole("button", { name: "Save answer" }));
  expect(await screen.findByRole("heading", { name: "Why this team?" })).toBeVisible();
  expect(create).toHaveBeenCalledWith("Why this team?", "Hard problems.");

  await user.click(screen.getByRole("button", { name: "Edit Why this team?" }));
  const card = screen.getByRole("listitem");
  await user.type(within(card).getByLabelText("Answer"), " carefully.");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("Hard problems. carefully.")).toBeVisible();
  expect(update).toHaveBeenCalledWith("a1", { question: "Why this team?", answer: "Hard problems. carefully." });

  await user.click(screen.getByRole("button", { name: "Delete Why this team?" }));
  const dialog = screen.getByRole("dialog", { name: "Delete this saved answer?" });
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(remove).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Why this team?" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Delete Why this team?" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete answer" }));
  expect(await screen.findByText(/No saved answers yet/)).toBeVisible();
  expect(remove).toHaveBeenCalledWith("a1");
});

test("empty answers and a missing answer are explained without losing the typed text", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "listAnswers").mockResolvedValue([newer]);
  vi.spyOn(api, "createAnswer").mockRejectedValue(new ApiError("Question: too long.", "question", 422, "invalid_input"));
  vi.spyOn(api, "updateAnswer").mockRejectedValue(new ApiError("No saved answer with that id.", "id", 404, "answer_not_found"));
  render(<SavedAnswers visible />);
  await screen.findByRole("heading", { name: "Newer question" });
  await user.click(screen.getByRole("button", { name: "Save answer" }));
  expect(screen.getByText("Enter a question.")).toBeVisible();
  expect(screen.getByText("Enter an answer.")).toBeVisible();
  await user.type(screen.getByLabelText("Question"), "Why?");
  await user.type(screen.getByLabelText("Answer"), "Because.");
  await user.click(screen.getByRole("button", { name: "Save answer" }));
  expect(await screen.findAllByText("Question: too long.")).toHaveLength(2);
  expect(screen.getByLabelText("Question")).toHaveValue("Why?");

  await user.click(screen.getByRole("button", { name: "Edit Newer question" }));
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText(/no longer saved/)).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Newer question" })).not.toBeInTheDocument();
});

test("a failed answer load can be retried", async () => {
  const user = userEvent.setup();
  const list = vi.spyOn(api, "listAnswers")
    .mockRejectedValueOnce(new ApiError("Could not load saved answers."))
    .mockResolvedValueOnce([]);
  render(<SavedAnswers visible />);
  expect(await screen.findByRole("button", { name: "Retry" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText(/No saved answers yet/)).toBeVisible();
  expect(list).toHaveBeenCalledTimes(2);
});
