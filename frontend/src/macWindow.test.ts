import { afterEach, expect, test, vi } from "vitest";
import { canMini, canNotify, canOpenAtLogin, getOpenAtLogin, installMacWindow, isMini, setMini, setOpenAtLogin, subscribeMini, testNotification } from "./macWindow";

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

test("open at login needs a shell that offers it", async () => {
  expect(canOpenAtLogin()).toBe(false);
  window.bearplansShell = { setMini: vi.fn().mockResolvedValue(true) }; // An app packaged earlier.
  expect(canOpenAtLogin()).toBe(false);
  expect(await getOpenAtLogin()).toMatchObject({ supported: false, on: false });
  expect(await setOpenAtLogin(true)).toMatchObject({ ok: false, on: false });
});

test("open at login passes on the shell's answers", async () => {
  const shell = {
    setMini: vi.fn().mockResolvedValue(true),
    getOpenAtLogin: vi.fn().mockResolvedValue({ supported: true, on: true }),
    setOpenAtLogin: vi.fn().mockResolvedValue({ ok: false, on: false, reason: "Refused" }),
  };
  window.bearplansShell = shell;
  expect(canOpenAtLogin()).toBe(true);
  expect(await getOpenAtLogin()).toEqual({ supported: true, on: true });
  expect(await setOpenAtLogin(true)).toEqual({ ok: false, on: false, reason: "Refused" });
  expect(shell.setOpenAtLogin).toHaveBeenCalledExactlyOnceWith(true);
});

test("a shell that fails leaves open at login as it was and says so", async () => {
  window.bearplansShell = {
    setMini: vi.fn().mockResolvedValue(true),
    getOpenAtLogin: vi.fn().mockRejectedValue(new Error("gone")),
    setOpenAtLogin: vi.fn().mockRejectedValue(new Error("gone")),
  };
  expect(await getOpenAtLogin()).toEqual({ supported: false, on: false, reason: expect.stringMatching(/couldn’t read/) });
  expect(await setOpenAtLogin(false)).toEqual({ ok: false, on: true, reason: expect.stringMatching(/couldn’t change/) });
});

test("a test notification needs a shell that offers it", async () => {
  expect(canNotify()).toBe(false);
  window.bearplansShell = { setMini: vi.fn().mockResolvedValue(true) }; // An app packaged earlier.
  expect(canNotify()).toBe(false);
  expect(await testNotification()).toEqual({ ok: false, reason: expect.stringMatching(/couldn’t send/) });
});

test("a test notification passes on the shell's answer, and says so when the shell fails", async () => {
  const shell = { setMini: vi.fn().mockResolvedValue(true), testNotification: vi.fn().mockResolvedValue({ ok: true }) };
  window.bearplansShell = shell;
  expect(canNotify()).toBe(true);
  expect(await testNotification()).toEqual({ ok: true });
  shell.testNotification.mockResolvedValue({ ok: false, reason: "Refused" });
  expect(await testNotification()).toEqual({ ok: false, reason: "Refused" });
  shell.testNotification.mockRejectedValue(new Error("gone"));
  expect(await testNotification()).toEqual({ ok: false, reason: expect.stringMatching(/couldn’t send/) });
});

test("a load returns the window to full size", () => {
  const shell = { setMini: vi.fn().mockResolvedValue(true) };
  window.bearplansShell = shell;
  installMacWindow("?window=mac");
  expect(shell.setMini).toHaveBeenCalledTimes(1);
  expect(shell.setMini).toHaveBeenCalledWith(false);
});
