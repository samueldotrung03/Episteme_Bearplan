import { afterEach, expect, test, vi } from "vitest";
import { canMini, installMacWindow, isMini, setMini, subscribeMini } from "./macWindow";

afterEach(async () => {
  await setMini(false);
  delete window.bearplansShell;
  sessionStorage.clear();
  delete document.documentElement.dataset.window;
});

test("the page is marked only when the Mac window says so", () => {
  installMacWindow("");
  expect(document.documentElement).not.toHaveAttribute("data-window");
  installMacWindow("?window=other");
  expect(document.documentElement).not.toHaveAttribute("data-window");
  installMacWindow("?window=mac");
  expect(document.documentElement).toHaveAttribute("data-window", "mac");
});

test("the mark survives a load without the query", () => {
  installMacWindow("?window=mac");
  delete document.documentElement.dataset.window;
  installMacWindow("");
  expect(document.documentElement).toHaveAttribute("data-window", "mac");
});

test("mini needs both the Mac window and its shell", () => {
  expect(canMini()).toBe(false);
  installMacWindow("?window=mac");
  expect(canMini()).toBe(false);
  window.bearplansShell = { setMini: vi.fn().mockResolvedValue(true) };
  expect(canMini()).toBe(true);
  delete document.documentElement.dataset.window;
  expect(canMini()).toBe(false);
});

test("mini follows the shell and tells its subscribers", async () => {
  const shell = { setMini: vi.fn().mockResolvedValue(true) };
  window.bearplansShell = shell;
  const changed = vi.fn();
  const stop = subscribeMini(changed);
  await setMini(true);
  expect(shell.setMini).toHaveBeenLastCalledWith(true);
  expect(document.documentElement).toHaveAttribute("data-mini", "on");
  expect(isMini()).toBe(true);
  await setMini(false);
  expect(shell.setMini).toHaveBeenLastCalledWith(false);
  expect(document.documentElement).not.toHaveAttribute("data-mini");
  expect(changed).toHaveBeenCalledTimes(2);
  stop();
});

test("the page stays full when the shell refuses or fails, and can always leave mini", async () => {
  const shell = { setMini: vi.fn().mockResolvedValue(false) };
  window.bearplansShell = shell;
  await setMini(true);
  expect(isMini()).toBe(false);
  shell.setMini.mockRejectedValue(new Error("gone"));
  await setMini(true);
  expect(isMini()).toBe(false);
  document.documentElement.dataset.mini = "on";
  await setMini(false);
  expect(isMini()).toBe(false);
});

test("a load returns the window to full size", () => {
  const shell = { setMini: vi.fn().mockResolvedValue(true) };
  window.bearplansShell = shell;
  installMacWindow("?window=mac");
  expect(shell.setMini).toHaveBeenCalledTimes(1);
  expect(shell.setMini).toHaveBeenCalledWith(false);
});
