import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SHORTCUT_GROUPS, ShortcutsPane } from "./SettingsShortcuts";

describe("Settings › Shortcuts", () => {
  it("lists every screen's keys as read-only keyboard hints", () => {
    render(<ShortcutsPane headingRef={null} />);
    expect(screen.getByRole("heading", { name: "Shortcuts", level: 3 })).toBeVisible();
    for (const area of ["Everywhere", "Today", "Week", "Projects", "Track", "Stats", "Assistant"]) {
      expect(screen.getByRole("region", { name: area })).toBeVisible();
    }
    const today = screen.getByRole("region", { name: "Today" });
    const row = within(today).getByText("Mark the selected task done, or not done").closest("div") as HTMLElement;
    expect(within(row).getByText("X").tagName).toBe("KBD");
    const reorder = within(today).getByText(/Move the selected task earlier or later/).closest("div") as HTMLElement;
    expect(reorder.querySelectorAll("kbd")).toHaveLength(4);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows Ctrl, never Cmd, because the app accepts only Ctrl", () => {
    expect(JSON.stringify(SHORTCUT_GROUPS)).not.toMatch(/⌘|Cmd|Meta/);
  });
});
