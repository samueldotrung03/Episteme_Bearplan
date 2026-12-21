import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { REWARD_VISIBILITY_KEY, setRewardsHidden, useRewardsHidden } from "./rewardVisibility";

function Sample() {
  return <p>{useRewardsHidden() ? "Hidden" : "Shown"}</p>;
}

afterEach(() => {
  vi.restoreAllMocks();
  act(() => { setRewardsHidden(false); });
});

test("browser-local display preference is reversible without a reload", () => {
  const first = render(<Sample />);
  expect(screen.getByText("Shown")).toBeVisible();
  act(() => { expect(setRewardsHidden(true)).toBe(true); });
  expect(screen.getByText("Hidden")).toBeVisible();
  expect(localStorage.getItem(REWARD_VISIBILITY_KEY)).toBe("true");
  first.unmount();
  render(<Sample />);
  expect(screen.getByText("Hidden")).toBeVisible();
  act(() => { expect(setRewardsHidden(false)).toBe(true); });
  expect(screen.getByText("Shown")).toBeVisible();
  expect(localStorage.getItem(REWARD_VISIBILITY_KEY)).toBeNull();
});

test("local changes from another view update subscribers; session storage does not", () => {
  render(<Sample />);
  act(() => {
    localStorage.setItem(REWARD_VISIBILITY_KEY, "true");
    window.dispatchEvent(new StorageEvent("storage", { key: REWARD_VISIBILITY_KEY, storageArea: sessionStorage }));
  });
  expect(screen.getByText("Shown")).toBeVisible();
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: REWARD_VISIBILITY_KEY, storageArea: localStorage }));
  });
  expect(screen.getByText("Hidden")).toBeVisible();
  act(() => {
    localStorage.removeItem(REWARD_VISIBILITY_KEY);
    window.dispatchEvent(new StorageEvent("storage", { key: null, storageArea: localStorage }));
  });
  expect(screen.getByText("Shown")).toBeVisible();
});

test("blocked browser storage still supports an explicitly unpersisted visit choice", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  render(<Sample />);
  expect(screen.getByText("Shown")).toBeVisible();
  act(() => { expect(setRewardsHidden(true)).toBe(false); });
  expect(screen.getByText("Hidden")).toBeVisible();
});
