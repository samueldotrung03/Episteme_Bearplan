import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "./api";
import * as api from "./api";
import { ExtensionPairing } from "./ExtensionPairing";

const paired = { paired: true, token_hint: "wxyz", paired_at: "2026-12-07T15:04:00Z" };
const revealed = { token: "shown-once-token-value", token_hint: "alue", paired_at: "2026-12-07T16:00:00Z" };

function setClipboard(writeText: (value: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
}

test("pairs from an empty state, shows the token once, and does not store it", async () => {
  const user = userEvent.setup();
  const writeText = vi.fn().mockResolvedValue(undefined);
  setClipboard(writeText);
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(api, "getExtensionPairing").mockResolvedValue({ paired: false, token_hint: null, paired_at: null });
  const pair = vi.spyOn(api, "pairExtension").mockResolvedValue(revealed);
  render(<ExtensionPairing visible />);
  expect(await screen.findByRole("heading", { name: "Not paired" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Pair extension" }));
  expect(await screen.findByText("Open the BearPlans extension and paste this token. It is shown only once.")).toBeVisible();
  expect(screen.getByText(revealed.token)).toBeVisible();
  expect(pair).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Copy token" }));
  expect(writeText).toHaveBeenCalledWith(revealed.token);
  expect(JSON.stringify(localStorage)).not.toContain(revealed.token);
  expect(JSON.stringify(sessionStorage)).not.toContain(revealed.token);
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByText(revealed.token)).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Paired" })).toBeVisible();
  expect(screen.getByText(/Token ending in alue/)).toBeVisible();
});

test("replace and unpair wait for confirmation", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "getExtensionPairing").mockResolvedValue(paired);
  const pair = vi.spyOn(api, "pairExtension").mockResolvedValue(revealed);
  const unpair = vi.spyOn(api, "unpairExtension").mockResolvedValue();
  render(<ExtensionPairing visible />);
  expect(await screen.findByRole("heading", { name: "Paired" })).toBeVisible();
  expect(screen.getByText(/Token ending in wxyz/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Replace token" }));
  const replace = screen.getByRole("dialog", { name: "Replace the extension token?" });
  await user.click(within(replace).getByRole("button", { name: "Cancel" }));
  expect(pair).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Replace token" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Replace token" }));
  expect(await screen.findByText(revealed.token)).toBeVisible();
  expect(pair).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole("button", { name: "Unpair extension…" }));
  const dialog = screen.getByRole("dialog", { name: "Unpair the extension?" });
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(unpair).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Unpair extension…" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Unpair" }));
  expect(await screen.findByRole("heading", { name: "Not paired" })).toBeVisible();
  expect(screen.queryByText(revealed.token)).not.toBeInTheDocument();
  expect(unpair).toHaveBeenCalledTimes(1);
});

test("a failed pairing read can be retried and a failed pair keeps the unpaired state", async () => {
  const user = userEvent.setup();
  const read = vi.spyOn(api, "getExtensionPairing")
    .mockRejectedValueOnce(new ApiError("Could not read the extension pairing."))
    .mockResolvedValueOnce({ paired: false, token_hint: null, paired_at: null });
  render(<ExtensionPairing visible />);
  await user.click(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("heading", { name: "Not paired" })).toBeVisible();
  expect(read).toHaveBeenCalledTimes(2);
  vi.spyOn(api, "pairExtension").mockRejectedValue(new ApiError("Could not create a pairing token."));
  await user.click(screen.getByRole("button", { name: "Pair extension" }));
  expect(await screen.findByText("Could not create a pairing token.")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Not paired" })).toBeVisible();
  expect(screen.queryByText("shown-once-token-value")).not.toBeInTheDocument();
});

test("clipboard failure leaves the token visible so it can be selected", async () => {
  const user = userEvent.setup();
  setClipboard(vi.fn().mockRejectedValue(new Error("denied")));
  vi.spyOn(api, "getExtensionPairing").mockResolvedValue({ paired: false, token_hint: null, paired_at: null });
  vi.spyOn(api, "pairExtension").mockResolvedValue(revealed);
  render(<ExtensionPairing visible />);
  await user.click(await screen.findByRole("button", { name: "Pair extension" }));
  await user.click(await screen.findByRole("button", { name: "Copy token" }));
  expect(await screen.findByText(/Select the token and copy it/)).toBeVisible();
  expect(screen.getByText(revealed.token)).toBeVisible();
});
