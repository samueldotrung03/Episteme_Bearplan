import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import * as api from "./api";
import { Mail, MailNote, mailStatusLine } from "./Mail";

const box = (mailbox: api.Mailbox, over: Partial<api.MailboxState> = {}): api.MailboxState => ({
  mailbox, connected: false, address: null, needs_sign_in: false, sign_in_attempt_id: null, sign_in_error: null, last_success_at: null, error: null, ...over,
});
const on = { connected: true, address: "student@berkeley.edu", last_success_at: "2026-12-23T16:04:00Z" };
const state = (over: Partial<api.MailState> = {}, berkeley: Partial<api.MailboxState> = {}): api.MailState =>
  ({ setup: "configured", checking: false, mailboxes: [box("personal"), box("berkeley", berkeley)], ...over });
const show = () => { const onSetup = vi.fn(); render(<Mail visible headingRef={null} refreshKey={0} onSetup={onSetup} />); return onSetup; };

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(window, "open").mockReturnValue(null);
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
});

test("without a sign-in file it only offers to add one", async () => {
  vi.spyOn(api, "getMail").mockResolvedValue(state({ setup: "missing" }));
  const onSetup = show();
  await userEvent.click(await screen.findByRole("button", { name: "Add sign-in file" }));
  expect(onSetup).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: /^Connect/ })).toBeNull();
});

test("connecting opens Google, keeps a link and can be cancelled", async () => {
  const pending = state({}, { sign_in_attempt_id: "a1" });
  vi.spyOn(api, "getMail").mockResolvedValueOnce(state()).mockResolvedValue(pending);
  vi.spyOn(api, "connectMail").mockResolvedValue({ url: "https://accounts.google.com/x", attempt_id: "a1" });
  const cancel = vi.spyOn(api, "cancelMailSignIn").mockResolvedValue(state());
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Connect Berkeley" }));
  expect(api.connectMail).toHaveBeenCalledWith("berkeley");
  expect(await screen.findByRole("link", { name: "Open sign-in" })).toHaveAttribute("href", "https://accounts.google.com/x");
  await userEvent.click(screen.getByRole("button", { name: "Cancel Berkeley sign-in" }));
  expect(cancel).toHaveBeenCalledWith("berkeley", "a1");
  expect(await screen.findByRole("button", { name: "Connect Berkeley" })).toBeEnabled();
});

test("an ended sign-in is said plainly and signs in again", async () => {
  vi.spyOn(api, "getMail").mockResolvedValue(state({}, { ...on, needs_sign_in: true, error: "Google ended this sign-in." }));
  show();
  expect(await screen.findByRole("alert")).toHaveTextContent("Berkeley: Google ended this sign-in.");
  expect(screen.getByRole("button", { name: "Sign in again to Berkeley" })).toBeEnabled();
});

test("disconnecting keeps suggestions unless the box is ticked", async () => {
  vi.spyOn(api, "getMail").mockResolvedValue(state({}, on));
  const leave = vi.spyOn(api, "disconnectMail").mockResolvedValue({ ...state(), revoked: true });
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Disconnect Berkeley" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("checkbox")).not.toBeChecked();
  await userEvent.click(within(dialog).getByRole("checkbox"));
  await userEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
  expect(leave).toHaveBeenCalledWith("berkeley", true);
  expect(await screen.findByText("Berkeley is disconnected.")).toBeVisible();
});

test("the Inbox line stays away until a mailbox is connected", async () => {
  const read = vi.spyOn(api, "getMail").mockResolvedValue(state());
  const { container } = render(<MailNote visible onChecked={vi.fn()} />);
  await waitFor(() => expect(read).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

test("the Inbox line refreshes the list when a check ends", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    vi.spyOn(api, "getMail").mockResolvedValueOnce(state({ checking: true }, on)).mockResolvedValue(state({}, on));
    const onChecked = vi.fn();
    render(<MailNote visible onChecked={onChecked} />);
    expect(await screen.findByText("Checking your email…")).toBeVisible();
    expect(onChecked).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2100);
    expect(await screen.findByText(/^Email checked/)).toBeVisible();
    expect(onChecked).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

test("the connections row says what matters most", () => {
  expect(mailStatusLine(null, "")).toBe("Checking…");
  expect(mailStatusLine(state({ setup: "missing" }), "")).toBe("Not set up");
  expect(mailStatusLine(state(), "")).toBe("Not connected");
  expect(mailStatusLine(state({}, { ...on, needs_sign_in: true, error: "x" }), "")).toBe("Sign in again");
  expect(mailStatusLine(state({}, { ...on, error: "x" }), "")).toBe("Needs attention");
  expect(mailStatusLine(state({}, on), "")).toMatch(/^Berkeley · checked /);
});
