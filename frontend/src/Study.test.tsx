import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import * as api from "./api";
import { Study } from "./Study";

// All Study service calls are mocks. This suite is UI evidence, not API/storage evidence.
const card: api.StudyCard = {
  id: "synthetic-card", front: "What is retrieval practice?", back: "Recalling from memory, not rereading.",
  revision: 1, archived: false, due_at: "2026-12-18T17:00:00Z", created_at: "2026-12-18T17:00:00Z", updated_at: "2026-12-18T17:00:00Z",
};
const queue = (cards: api.StudyCard[] = [card]): api.StudyQueue => ({cards: cards.map(({id, front, revision, due_at}) => ({id, front, revision, due_at})), total_due: cards.length, as_of: "2026-12-18T17:00:01Z"});
const receipt = {card: {...card, revision: 2, due_at: "2026-12-19T17:00:00Z"}, review: {id: "synthetic-review", card_id: card.id, rating: "good" as const, reviewed_at: "2026-12-18T17:00:00Z", previous_due_at: card.due_at, next_due_at: "2026-12-19T17:00:00Z", predicted_recall: null}};

beforeEach(() => {
  sessionStorage.removeItem("bearplans.study.pending.v1");
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(api, "getStudyQueue").mockResolvedValue(queue());
  vi.spyOn(api, "listStudyCards").mockResolvedValue([card]);
  vi.spyOn(api, "revealStudyAnswer").mockResolvedValue({card_id: card.id, revision: 1, back: card.back});
  vi.spyOn(api, "createStudyCard").mockResolvedValue(card);
  vi.spyOn(api, "updateStudyCard").mockResolvedValue({...card, revision: 2});
  vi.spyOn(api, "reviewStudyCard").mockResolvedValue(receipt);
});
async function openCards() {
  await userEvent.click(screen.getByRole("radio", {name: "Cards"}));
  await screen.findByRole("heading", {name: "Saved cards"});
  await screen.findByText("1 card");
}
async function fill() {
  await userEvent.type(screen.getByLabelText("Question", {exact: false}), "  Explain spacing  ");
  await userEvent.type(screen.getByLabelText("Answer", {exact: false}), "  Separate practice across time.  ");
}

test("keeps answers out of the initial review and requests one only on explicit reveal", async () => {
  render(<Study visible />);
  expect(await screen.findByText(card.front)).toBeVisible();
  expect(api.listStudyCards).not.toHaveBeenCalled();
  expect(api.revealStudyAnswer).not.toHaveBeenCalled();
  expect(screen.queryByText(card.back)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name: /Good/})).not.toBeInTheDocument();
  const reveal = screen.getByRole("button", {name: "Reveal answer"}); reveal.focus();
  await userEvent.keyboard("{Enter}");
  expect(api.revealStudyAnswer).toHaveBeenCalledWith(card.id, 1);
  expect(await screen.findByText(card.back)).toBeVisible();
  expect(screen.getByRole("heading", {name: "Answer"})).toHaveFocus();
});

test("rates only a revealed card, shows the real receipt and moves focus to the next prompt", async () => {
  const second = {...card, id: "second", front: "What is spacing?"};
  vi.mocked(api.getStudyQueue).mockResolvedValueOnce(queue()).mockResolvedValueOnce(queue([second]));
  render(<Study visible />);
  await userEvent.click(await screen.findByRole("button", {name: "Reveal answer"}));
  await userEvent.click(await screen.findByRole("button", {name: /Good: I recalled it/}));
  expect(api.reviewStudyCard).toHaveBeenCalledWith(card.id, expect.objectContaining({expected_revision: 1, rating: "good", operation_id: expect.any(String)}));
  expect(await screen.findByText(/Review saved. Next review:/)).toBeVisible();
  expect(await screen.findByRole("heading", {name: second.front})).toHaveFocus();
  expect(screen.queryByText(card.back)).not.toBeInTheDocument();
});

test("uncertain review retries retain the exact operation, rating and revision; duplicate clicks are blocked", async () => {
  vi.mocked(api.reviewStudyCard).mockRejectedValueOnce(new api.ApiError("Connection lost"));
  vi.mocked(api.getStudyQueue).mockResolvedValueOnce(queue()).mockResolvedValueOnce(queue([]));
  render(<Study visible />);
  await userEvent.click(await screen.findByRole("button", {name: "Reveal answer"}));
  await userEvent.click(await screen.findByRole("button", {name: /Good: I recalled it/}));
  expect(await screen.findByRole("alert")).toHaveTextContent("could not be confirmed");
  expect(screen.getByRole("button", {name: /Easy: I recalled it/})).toBeDisabled();
  expect(screen.getByRole("radio", {name: "Cards"})).toBeDisabled();
  const first = vi.mocked(api.reviewStudyCard).mock.calls[0];
  await userEvent.click(screen.getByRole("button", {name: "Retry same save"}));
  await screen.findByRole("heading", {name: "All caught up for now"});
  expect(vi.mocked(api.reviewStudyCard).mock.calls[1]).toEqual(first);
  expect(api.reviewStudyCard).toHaveBeenCalledTimes(2);
});

test("stale reveal does not show the answer or permit a rating and offers an explicit refresh", async () => {
  vi.mocked(api.revealStudyAnswer).mockRejectedValueOnce(new api.ApiError("Study card changed.", undefined, 409, "study_conflict"));
  render(<Study visible />);
  await userEvent.click(await screen.findByRole("button", {name: "Reveal answer"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("Study card changed.");
  expect(screen.getByRole("button", {name: "Reveal answer"})).toBeDisabled();
  expect(screen.queryByRole("button", {name: /Good/})).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", {name: "Refresh due cards"}));
  expect(await screen.findByRole("button", {name: "Reveal answer"})).toBeEnabled();
});

test("card creation trims text, bounds fields, does not alter tasks and clears a successful draft", async () => {
  render(<Study visible />); await openCards(); await fill();
  expect(screen.getByLabelText("Question", {exact:false})).toHaveAttribute("maxlength", "1000");
  expect(screen.getByLabelText("Answer", {exact:false})).toHaveAttribute("maxlength", "4000");
  await userEvent.click(screen.getByRole("button", {name: "Create card"}));
  expect(api.createStudyCard).toHaveBeenCalledWith({front: "Explain spacing", back: "Separate practice across time.", operation_id: expect.any(String)});
  expect(await screen.findByText("Card created. It is ready to review.")).toBeVisible();
  expect(screen.getByLabelText("Question", {exact:false})).toHaveValue("");
  await waitFor(() => expect(screen.getByLabelText("Question", {exact:false})).toHaveFocus());
  expect(api.reviewStudyCard).not.toHaveBeenCalled();
});

test("uncertain creation preserves the draft and same request across hiding and reopening Study", async () => {
  vi.mocked(api.createStudyCard).mockRejectedValueOnce(new api.ApiError("Unknown receipt", undefined, 503));
  const {rerender} = render(<Study visible />); await openCards(); await fill();
  await userEvent.click(screen.getByRole("button", {name: "Create card"}));
  await screen.findByRole("button", {name: "Retry same save"});
  const first = vi.mocked(api.createStudyCard).mock.calls[0];
  rerender(<Study visible={false} />); rerender(<Study visible />);
  expect(screen.getByLabelText("Question", {exact: false})).toHaveValue("  Explain spacing  ");
  expect(screen.getByLabelText("Question", {exact: false})).toBeDisabled();
  await userEvent.click(screen.getByRole("button", {name: "Retry same save"}));
  await screen.findByText("Card created. It is ready to review.");
  expect(vi.mocked(api.createStudyCard).mock.calls[1]).toEqual(first);
});

test("a conflicting edit preserves text and requires explicit draft replacement before saving again", async () => {
  vi.mocked(api.updateStudyCard).mockRejectedValueOnce(new api.ApiError("Changed", undefined, 409, "study_conflict"));
  render(<Study visible />); await openCards();
  await userEvent.click(screen.getByRole("button", {name: `Edit card: ${card.front}`}));
  const question = screen.getByLabelText("Question", {exact: false});
  await userEvent.clear(question); await userEvent.type(question, "My unsaved draft");
  await userEvent.click(screen.getByRole("button", {name: "Save changes"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was overwritten");
  expect(question).toHaveValue("My unsaved draft");
  expect(screen.getByRole("button", {name: "Save changes"})).toBeDisabled();
  vi.mocked(api.listStudyCards).mockResolvedValueOnce([{...card, front: "New saved question", revision: 2}]);
  await userEvent.click(screen.getByRole("button", {name: "Replace draft with saved card"}));
  await waitFor(() => expect(question).toHaveValue("New saved question"));
  await waitFor(() => expect(question).toHaveFocus());
  expect(screen.getByRole("button", {name: "Save changes"})).toBeEnabled();
});

test("archives reversibly with a revision and exposes archived cards only when asked", async () => {
  const archived = {...card, archived: true, revision: 2};
  vi.mocked(api.updateStudyCard).mockResolvedValueOnce(archived);
  render(<Study visible />); await openCards();
  vi.mocked(api.listStudyCards).mockResolvedValueOnce([archived]);
  await userEvent.click(screen.getByRole("button", {name: `Archive card: ${card.front}`}));
  expect(api.updateStudyCard).toHaveBeenCalledWith(card.id, {expected_revision:1, operation_id: expect.any(String), archived:true});
  await screen.findByText("Card archived. Its review history is kept.");
  await waitFor(() => expect(screen.getByRole("heading", {name:"Saved cards"})).toHaveFocus());
  expect(screen.queryByRole("button", {name: `Restore card: ${card.front}`})).not.toBeInTheDocument();
  await userEvent.click(screen.getByLabelText("Show archived cards"));
  await userEvent.click(screen.getByRole("button", {name: `Restore card: ${card.front}`}));
  expect(api.updateStudyCard).toHaveBeenLastCalledWith(card.id, {expected_revision:2, operation_id: expect.any(String), archived:false});
});

test("loading and service failure do not masquerade as an empty queue, and retry recovers", async () => {
  let reject!: (reason: unknown) => void;
  vi.mocked(api.getStudyQueue).mockReturnValueOnce(new Promise((_resolve, fail) => {reject = fail;}));
  render(<Study visible />);
  expect(screen.getByText("Loading due cards…")).toBeVisible();
  expect(screen.queryByText("All caught up for now")).not.toBeInTheDocument();
  await act(async () => reject(new api.ApiError("Service unavailable")));
  expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable");
  expect(screen.queryByText("All caught up for now")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", {name: "Retry loading due cards"}));
  expect(await screen.findByText(card.front)).toBeVisible();
});

test("saved review remains confirmed even if the subsequent queue refresh fails", async () => {
  vi.mocked(api.getStudyQueue).mockResolvedValueOnce(queue()).mockRejectedValueOnce(new api.ApiError("Refresh unavailable"));
  render(<Study visible />);
  await userEvent.click(await screen.findByRole("button", {name: "Reveal answer"}));
  await userEvent.click(await screen.findByRole("button", {name: /Good: I recalled it/}));
  expect(await screen.findByText(/Review saved. Next review:/)).toBeVisible();
  expect(await screen.findByRole("alert")).toHaveTextContent("Refresh unavailable");
  expect(screen.queryByRole("button", {name: "Retry same save"})).not.toBeInTheDocument();
  expect(api.reviewStudyCard).toHaveBeenCalledTimes(1);
});

test("hidden Study makes no service calls and has no accessible controls", () => {
  render(<Study visible={false} />);
  expect(api.getStudyQueue).not.toHaveBeenCalled();
  expect(api.listStudyCards).not.toHaveBeenCalled();
  expect(screen.queryByRole("region", {name:"Study"})).not.toBeInTheDocument();
});

test("card search and archived filter do not create writes or expose answers as a review", async () => {
  render(<Study visible />); await openCards();
  await userEvent.type(screen.getByRole("searchbox", {name:"Find a card"}), "no such card");
  expect(screen.getByText("No cards match this view.")).toBeVisible();
  expect(within(screen.getByRole("region", {name:"Study"})).queryByText(card.back)).not.toBeInTheDocument();
  expect(api.createStudyCard).not.toHaveBeenCalled();
  expect(api.updateStudyCard).not.toHaveBeenCalled();
});


test("reload recovery retains the exact pending request but never sends it automatically", async () => {
  vi.mocked(api.createStudyCard).mockRejectedValueOnce(new api.ApiError("Unknown receipt"));
  const first = render(<Study visible />); await openCards(); await fill();
  await userEvent.click(screen.getByRole("button", {name: "Create card"}));
  await screen.findByRole("button", {name: "Retry same save"});
  const sent = vi.mocked(api.createStudyCard).mock.calls[0];
  first.unmount(); render(<Study visible />);
  expect(screen.getByRole("alert")).toHaveTextContent("An earlier save");
  expect(api.createStudyCard).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Question", {exact:false})).toHaveValue("Explain spacing");
  await userEvent.click(screen.getByRole("button", {name: "Retry same save"}));
  await screen.findByText("Card created. It is ready to review.");
  expect(vi.mocked(api.createStudyCard).mock.calls[1]).toEqual(sent);
  expect(sessionStorage.getItem("bearplans.study.pending.v1")).toBeNull();
});

test("blocked recovery storage fails closed before sending a save", async () => {
  render(<Study visible />); await openCards(); await fill();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {throw new DOMException("Quota exceeded", "QuotaExceededError");});
  await userEvent.click(screen.getByRole("button", {name: "Create card"}));
  expect(screen.getByRole("alert")).toHaveTextContent("Nothing was sent");
  expect(api.createStudyCard).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Question", {exact:false})).toHaveValue("  Explain spacing  ");
});

test("corrupt recovery never replays an unrecognized request", async () => {
  sessionStorage.setItem("bearplans.study.pending.v1", JSON.stringify({kind:"erase", body:{operation_id:"bad"}}));
  render(<Study visible />);
  await screen.findByText(card.front);
  expect(screen.queryByRole("button", {name:"Retry same save"})).not.toBeInTheDocument();
  expect(api.createStudyCard).not.toHaveBeenCalled();
  expect(api.updateStudyCard).not.toHaveBeenCalled();
  expect(api.reviewStudyCard).not.toHaveBeenCalled();
});


test("opening a saved card cannot silently replace an unsaved new draft", async () => {
  render(<Study visible />); await openCards(); await fill();
  await userEvent.click(screen.getByRole("button", {name: `Edit card: ${card.front}`}));
  expect(screen.getByRole("alert")).toHaveTextContent("unsaved changes");
  expect(screen.getByLabelText("Question", {exact:false})).toHaveValue("  Explain spacing  ");
  await userEvent.click(screen.getByRole("button", {name:"Clear draft"}));
  await userEvent.click(screen.getByRole("button", {name: `Edit card: ${card.front}`}));
  expect(screen.getByLabelText("Question", {exact:false})).toHaveValue(card.front);
});


test("a recovered edit that conflicts keeps its identity so the saved version can be loaded", async () => {
  sessionStorage.setItem("bearplans.study.pending.v1", JSON.stringify({kind:"edit", id:card.id, body:{front:"Recovered draft", back:card.back, expected_revision:1, operation_id:"00000000-0000-4000-8000-000000000010"}}));
  vi.mocked(api.updateStudyCard).mockRejectedValueOnce(new api.ApiError("Changed", undefined, 409, "study_conflict"));
  render(<Study visible />);
  expect(screen.getByRole("heading", {name:"Edit card"})).toBeVisible();
  await userEvent.click(screen.getByRole("button", {name:"Retry same save"}));
  await userEvent.click(await screen.findByRole("button", {name:"Replace draft with saved card"}));
  await waitFor(() => expect(screen.getByLabelText("Question", {exact:false})).toHaveValue(card.front));
  expect(screen.getByRole("button", {name:"Save changes"})).toBeEnabled();
});


test("an in-flight create cannot be submitted twice and its receipt survives unmount", async () => {
  let finish!: (value: api.StudyCard) => void;
  vi.mocked(api.createStudyCard).mockReturnValueOnce(new Promise(resolve => {finish = resolve;}));
  const first = render(<Study visible />); await openCards(); await fill();
  const submit = screen.getByRole("button", {name:"Create card"});
  await userEvent.dblClick(submit);
  expect(api.createStudyCard).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Question", {exact:false})).toBeDisabled();
  first.unmount();
  await act(async () => finish(card));
  expect(sessionStorage.getItem("bearplans.study.pending.v1")).not.toBeNull();
  render(<Study visible />);
  expect(screen.getByRole("button", {name:"Retry same save"})).toBeVisible();
  expect(api.createStudyCard).toHaveBeenCalledTimes(1);
});


test("replay requests reconstruct only the bounded known fields", async () => {
  const operation_id = "00000000-0000-4000-8000-000000000052";
  sessionStorage.setItem("bearplans.study.pending.v1", JSON.stringify({kind:"create", body:{front:"Question", back:"Answer", operation_id, unrelated:"must not be sent"}}));
  render(<Study visible />);
  await userEvent.click(screen.getByRole("button", {name:"Retry same save"}));
  await screen.findByText("Card created. It is ready to review.");
  expect(api.createStudyCard).toHaveBeenCalledExactlyOnceWith({front:"Question", back:"Answer", operation_id});
});

test("oversized local recovery is ignored without any write", async () => {
  sessionStorage.setItem("bearplans.study.pending.v1", " ".repeat(32_001));
  render(<Study visible />);
  await screen.findByText(card.front);
  expect(screen.queryByRole("button", {name:"Retry same save"})).not.toBeInTheDocument();
  expect(api.createStudyCard).not.toHaveBeenCalled();
});

const again = () => act(async () => { window.dispatchEvent(new Event("focus")); });

test("the count under the title follows the view and is singular for one", async () => {
  vi.mocked(api.getStudyQueue).mockResolvedValue(queue([card, {...card, id: "second"}]));
  render(<Study visible />);
  expect(await screen.findByText("2 cards due now")).toBeVisible();
  await openCards();
  expect(screen.queryByText("2 cards due now")).not.toBeInTheDocument();
});

test("an unconfirmed save keeps its note and Retry same save; other times the note is absent", async () => {
  vi.mocked(api.createStudyCard).mockRejectedValueOnce(new api.ApiError("Unknown receipt", undefined, 503));
  render(<Study visible />); await openCards(); await fill();
  expect(screen.queryByText(/keeps the text from an unconfirmed save/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", {name: "Create card"}));
  expect(await screen.findByText(/keeps the text from an unconfirmed save/)).toBeVisible();
  await again();
  expect(api.listStudyCards).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", {name: "Retry same save"}));
  await screen.findByText("Card created. It is ready to review.");
  expect(screen.queryByText(/keeps the text from an unconfirmed save/)).not.toBeInTheDocument();
});

test("window focus refreshes the due cards without a loading message", async () => {
  render(<Study visible />);
  await screen.findByText(card.front);
  vi.mocked(api.getStudyQueue).mockResolvedValueOnce(queue([{...card, id: "second", front: "What is spacing?"}]));
  await again();
  expect(await screen.findByText("What is spacing?")).toBeVisible();
  expect(api.getStudyQueue).toHaveBeenCalledTimes(2);
});

test("window focus does not replace a revealed answer", async () => {
  render(<Study visible />);
  await userEvent.click(await screen.findByRole("button", {name: "Reveal answer"}));
  await screen.findByText(card.back);
  await again();
  expect(api.getStudyQueue).toHaveBeenCalledTimes(1);
  expect(screen.getByText(card.back)).toBeVisible();
});

test("a refresh still on its way cannot hide an answer revealed meanwhile", async () => {
  let finish!: (value: api.StudyQueue) => void;
  render(<Study visible />);
  const reveal = await screen.findByRole("button", {name: "Reveal answer"});
  vi.mocked(api.getStudyQueue).mockReturnValueOnce(new Promise(resolve => {finish = resolve;}));
  await again();
  await userEvent.click(reveal);
  await screen.findByText(card.back);
  await act(async () => finish(queue([])));
  expect(screen.getByText(card.back)).toBeVisible();
});

test("window focus keeps a draft", async () => {
  render(<Study visible />); await openCards(); await fill();
  await again();
  expect(api.listStudyCards).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Question", {exact:false})).toHaveValue("  Explain spacing  ");
});

test("the limit appears at 900 of 1,000 characters", async () => {
  render(<Study visible />); await openCards();
  const question = screen.getByLabelText("Question", {exact:false});
  await userEvent.click(question); await userEvent.paste("a".repeat(899));
  expect(screen.queryByText(/of 1,000 characters/)).not.toBeInTheDocument();
  await userEvent.type(question, "b");
  expect(screen.getByText("900 of 1,000 characters")).toBeVisible();
  expect(question).toHaveAccessibleDescription("900 of 1,000 characters");
});

test("Archive is reachable by keyboard", async () => {
  render(<Study visible />); await openCards();
  screen.getByRole("button", {name: `Edit card: ${card.front}`}).focus();
  await userEvent.tab();
  expect(screen.getByRole("button", {name: `Archive card: ${card.front}`})).toHaveFocus();
});

const conflict = () => new api.ApiError("Changed", undefined, 409, "study_conflict");
const changed = {...card, front: "What is retrieval, revised?", revision: 2};
const recover = (value: object) => sessionStorage.setItem("bearplans.study.pending.v1", JSON.stringify(value));
const operation_id = "00000000-0000-4000-8000-000000000071";

test("an archive conflict offers a refresh that keeps the draft and picks up the new revision", async () => {
  vi.mocked(api.updateStudyCard).mockRejectedValueOnce(conflict());
  render(<Study visible />); await openCards(); await fill();
  await userEvent.click(screen.getByRole("button", {name: `Archive card: ${card.front}`}));
  expect(await screen.findByRole("alert")).toHaveTextContent("changed elsewhere");
  vi.mocked(api.listStudyCards).mockResolvedValueOnce([changed]);
  await userEvent.click(screen.getByRole("button", {name: "Refresh cards"}));
  await userEvent.click(await screen.findByRole("button", {name: `Archive card: ${changed.front}`}));
  expect(api.updateStudyCard).toHaveBeenLastCalledWith(card.id, expect.objectContaining({expected_revision: 2, archived: true}));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Question", {exact:false})).toHaveValue("  Explain spacing  ");
});

test("a restore conflict offers the same refresh, and a failed refresh keeps a way to retry", async () => {
  vi.mocked(api.listStudyCards).mockResolvedValue([card, {...card, id: "old", front: "Old card", archived: true}]);
  vi.mocked(api.updateStudyCard).mockRejectedValueOnce(conflict());
  render(<Study visible />); await openCards();
  await userEvent.click(screen.getByLabelText("Show archived cards"));
  await userEvent.click(screen.getByRole("button", {name: "Restore card: Old card"}));
  vi.mocked(api.listStudyCards).mockRejectedValueOnce(new api.ApiError("Service unavailable"));
  await userEvent.click(await screen.findByRole("button", {name: "Refresh cards"}));
  await userEvent.click(await screen.findByRole("button", {name: "Retry loading cards"}));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

test("a recovered create that is rejected loads the cards and keeps its text", async () => {
  recover({kind: "create", body: {front: "Recovered draft", back: "Answer", operation_id}});
  vi.mocked(api.createStudyCard).mockRejectedValueOnce(new api.ApiError("Use a shorter question.", undefined, 422));
  render(<Study visible />);
  await userEvent.click(screen.getByRole("button", {name: "Retry same save"}));
  expect(await screen.findByRole("heading", {name: card.front})).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Use a shorter question.");
  expect(screen.getByLabelText("Question", {exact:false})).toHaveValue("Recovered draft");
});

test("a recovered archive that conflicts can load the saved cards", async () => {
  recover({kind: "archive", id: card.id, body: {archived: true, expected_revision: 1, operation_id}});
  vi.mocked(api.updateStudyCard).mockRejectedValueOnce(conflict());
  render(<Study visible />);
  await userEvent.click(screen.getByRole("button", {name: "Retry same save"}));
  await userEvent.click(await screen.findByRole("button", {name: "Refresh cards"}));
  expect(await screen.findByRole("heading", {name: card.front})).toBeVisible();
});

test.each([[422, false], [404, true], [409, true]])("a recovered review rejected with %i can still reach the due cards", async (status, asks) => {
  recover({kind: "review", id: card.id, body: {rating: "good", expected_revision: 1, operation_id}});
  vi.mocked(api.reviewStudyCard).mockRejectedValueOnce(new api.ApiError("Rejected", undefined, status));
  render(<Study visible />);
  await userEvent.click(screen.getByRole("button", {name: "Retry same save"}));
  if (asks) await userEvent.click(await screen.findByRole("button", {name: "Refresh due cards"}));
  expect(await screen.findByRole("button", {name: "Reveal answer"})).toBeEnabled();
});

test("Cancel edit after a conflict reloads the saved version", async () => {
  vi.mocked(api.updateStudyCard).mockRejectedValueOnce(conflict());
  render(<Study visible />); await openCards();
  await userEvent.click(screen.getByRole("button", {name: `Edit card: ${card.front}`}));
  await userEvent.type(screen.getByLabelText("Question", {exact:false}), " mine");
  await userEvent.click(screen.getByRole("button", {name: "Save changes"}));
  await screen.findByRole("alert");
  vi.mocked(api.listStudyCards).mockResolvedValueOnce([changed]);
  await userEvent.click(screen.getByRole("button", {name: "Cancel edit"}));
  await userEvent.click(await screen.findByRole("button", {name: `Edit card: ${changed.front}`}));
  await userEvent.type(screen.getByLabelText("Question", {exact:false}), "!");
  await userEvent.click(screen.getByRole("button", {name: "Save changes"}));
  expect(api.updateStudyCard).toHaveBeenLastCalledWith(card.id, expect.objectContaining({expected_revision: 2}));
});

test("a quiet refresh that changes the card never reuses its Reveal button, and focus moves to the new prompt", async () => {
  render(<Study visible />);
  const reveal = await screen.findByRole("button", {name: "Reveal answer"}); reveal.focus();
  await again();
  expect(reveal).toHaveFocus(); // the same card stays put
  vi.mocked(api.getStudyQueue).mockResolvedValueOnce(queue([{...card, id: "second", front: "What is spacing?"}]));
  await again();
  expect(reveal).not.toBeInTheDocument();
  expect(screen.getByRole("heading", {name: "What is spacing?"})).toHaveFocus();
  vi.mocked(api.getStudyQueue).mockResolvedValueOnce(queue([]));
  screen.getByRole("button", {name: "Reveal answer"}).focus();
  await again();
  expect(screen.getByRole("heading", {name: "All caught up for now"})).toHaveFocus();
});

test("a quiet refresh that removes the focused card's button moves focus to the screen heading", async () => {
  render(<Study visible />); await openCards();
  screen.getByRole("button", {name: `Archive card: ${card.front}`}).focus();
  vi.mocked(api.listStudyCards).mockResolvedValueOnce([]);
  await again();
  expect(screen.getByRole("heading", {name: "Study"})).toHaveFocus();
});

test("a later review keeps its exact time, and Cards says where the cards are kept", async () => {
  const due = "2099-01-05T17:30:00Z";
  vi.mocked(api.listStudyCards).mockResolvedValue([{...card, due_at: due}]);
  render(<Study visible />); await openCards();
  expect(screen.getByText(/^Next review/)).toHaveAttribute("title", new Date(due).toLocaleString(undefined, {dateStyle: "medium", timeStyle: "short"}));
  expect(screen.getByText("Manual cards, saved in this app. No AI generation or external account is used.")).toBeVisible();
});
