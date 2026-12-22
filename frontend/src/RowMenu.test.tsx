// Vitest can read the stylesheet, and this project does not include Node types.
// @ts-expect-error TS2591
import { readFileSync } from "node:fs";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { RowMenu, useRowMenu, type RowMenuItem } from "./RowMenu";

const rows: string = readFileSync("src/atelier-rows.css", "utf8");

function Row({ title, items }: { title: string; items: RowMenuItem[] }) {
  const menu = useRowMenu();
  return <div data-testid="row" onContextMenu={menu.onContextMenu}>
    <span>{title}</span>
    <input aria-label="Notes" />
    <a href="#x">Link</a>
    <RowMenu label={`More actions for ${title}`} items={items} open={menu.open} onOpenChange={menu.setOpen} />
  </div>;
}

test("opens from the button and runs the chosen item", async () => {
  const user = userEvent.setup();
  const edit = vi.fn();
  render(<Row title="Essay" items={[{ label: "Edit", onSelect: edit }]} />);
  const button = screen.getByRole("button", { name: "More actions for Essay" });
  await user.click(button);
  await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
  expect(edit).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(button).toHaveFocus());
});

test("opens on right-click but not inside a text field or link", async () => {
  const user = userEvent.setup();
  render(<Row title="Essay" items={[{ label: "Edit", onSelect: vi.fn() }]} />);
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("textbox", { name: "Notes" }) });
  await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("link", { name: "Link" }) });
  expect(screen.queryByRole("menu")).toBeNull();
  await user.pointer({ keys: "[MouseRight]", target: screen.getByText("Essay") });
  expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
});

test("closes when its row is removed", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Row title="Essay" items={[{ label: "Edit", onSelect: vi.fn() }]} />);
  await user.click(screen.getByRole("button", { name: "More actions for Essay" }));
  await screen.findByRole("menuitem", { name: "Edit" });
  rerender(<p>Nothing</p>);
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
});

test("a disabled item cannot be chosen", async () => {
  const user = userEvent.setup();
  const move = vi.fn();
  render(<Row title="Essay" items={[{ label: "Move earlier", onSelect: move, disabled: true }, { label: "Edit", onSelect: vi.fn(), separatorBefore: true }]} />);
  await user.click(screen.getByRole("button", { name: "More actions for Essay" }));
  const item = await screen.findByRole("menuitem", { name: "Move earlier" });
  expect(item).toHaveAttribute("aria-disabled", "true");
  await user.click(item).catch(() => undefined);
  expect(move).not.toHaveBeenCalled();
  expect(screen.getByRole("separator")).toBeInTheDocument();
});

test("a row that locks while its action saves keeps focus on its menu button", async () => {
  const user = userEvent.setup();
  const move = vi.fn();
  const menu = (disabled: boolean) => <RowMenu label="More actions for Essay" disabled={disabled} items={[{ label: "Move later", onSelect: () => { move(); rerender(menu(true)); } }]} />;
  const { rerender } = render(menu(false));
  const button = screen.getByRole("button", { name: "More actions for Essay" });
  await user.click(button);
  await user.click(await screen.findByRole("menuitem", { name: "Move later" }));
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(button).toHaveAttribute("aria-disabled", "true");
  expect(button).toHaveFocus();
  await user.click(button);
  await user.keyboard("{Enter}{ArrowDown}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(move).toHaveBeenCalledTimes(1);
});

test("a disabled item under the arrow keys still shows where focus is", () => {
  expect(rows).toMatch(/\.row-menu-item\[data-disabled\]\[data-highlighted\] \{[^}]*outline: 2px solid var\(--focus\)/);
});
