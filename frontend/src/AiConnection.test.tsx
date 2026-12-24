import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import * as api from "./api";
import { AiConnectionPane, aiStatusLine, setupCommands } from "./AiConnection";

const off: api.AiConnection = { connected: false, connected_at: null, command: null, args: [] };
const on: api.AiConnection = { connected: true, connected_at: "2026-12-23T15:04:00Z", command: "/usr/bin/python3", args: ["/Users/me/Sam's App Support/c.py", "--data-dir", "/Users/me/Sam's App Support"] };

beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null); });
const show = () => render(<AiConnectionPane visible headingRef={null} />);

test("commands survive spaces and quotes in the folder name", () => {
  const run = `'/usr/bin/python3' '/Users/me/Sam'\\''s App Support/c.py' '--data-dir' '/Users/me/Sam'\\''s App Support'`;
  expect(setupCommands(on)).toEqual({ claude: `${run} --add-to-claude`, chatgpt: `codex mcp add bearplans -- ${run}` });
  expect([aiStatusLine(null, ""), aiStatusLine(null, "x"), aiStatusLine(off, ""), aiStatusLine(on, "")]).toEqual(["Checking…", "Status unavailable", "Not connected", "Connected"]);
});

test("connect says what is shared, then shows a command to copy for each app", async () => {
  const user = userEvent.setup();
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  vi.spyOn(api, "getAiConnection").mockResolvedValue(off);
  vi.spyOn(api, "connectAi").mockResolvedValue(on);
  show();
  expect(await screen.findByText(/ChatGPT and Claude can see your project names, but not your tasks, notes, email or calendar/)).toBeVisible();
  expect(screen.queryByRole("list", { name: "Setup commands" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Connect" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Disconnect…" })).toHaveFocus());
  await user.click(await screen.findByRole("button", { name: "Copy the ChatGPT command" }));
  expect(writeText).toHaveBeenCalledWith(setupCommands(on).chatgpt);
  expect(screen.getByText(/quit ChatGPT completely/)).toBeVisible();
  writeText.mockRejectedValueOnce(new Error("no"));
  await user.click(screen.getByRole("button", { name: "Copy the Claude command" }));
  expect(await screen.findByText(/Select the command and copy it/)).toBeVisible();
});

test("disconnect asks first and a failure keeps the connection", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "getAiConnection").mockResolvedValue(on);
  const disconnect = vi.spyOn(api, "disconnectAi").mockRejectedValueOnce(new api.ApiError("Disk is full.")).mockResolvedValue();
  show();
  await user.click(await screen.findByRole("button", { name: "Disconnect…" }));
  const dialog = screen.getByRole("dialog", { name: "Disconnect ChatGPT and Claude?" });
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(disconnect).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Disconnect…" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Disconnect" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Disk is full.");
  expect(screen.getByRole("list", { name: "Setup commands" })).toBeInTheDocument();
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Disconnect" }));
  expect(await screen.findByText("Not connected")).toBeVisible();
  await waitFor(() => expect(screen.getByRole("button", { name: "Connect" })).toHaveFocus());
  expect(screen.queryByRole("list", { name: "Setup commands" })).not.toBeInTheDocument();
});

test("a failed read can be retried", async () => {
  vi.spyOn(api, "getAiConnection").mockRejectedValueOnce(new api.ApiError("No service.")).mockResolvedValue(off);
  show();
  expect(await screen.findByRole("alert")).toHaveTextContent("No service.");
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Not connected")).toBeVisible();
});
