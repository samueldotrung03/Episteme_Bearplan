import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { DayCalendar } from "./DayCalendar";
// Vitest can read the stylesheet, and this project does not include Node types.
// @ts-expect-error TS2591
import { readFileSync } from "node:fs";
// @ts-expect-error TS2591
import { join } from "node:path";

const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd();
const calendarCss = readFileSync(join(cwd, "src/atelier-calendar.css"), "utf8");

const today = "2026-03-15";
const single = { start: today, end: today };
const span = { start: "2026-03-01", end: "2026-03-20" };
const TYPE_ERROR = "Use a real date, like 2026-11-23.";

function renderCalendar(range = span) {
  const onChange = vi.fn();
  function Controlled() {
    const [value, setValue] = useState(range);
    return <DayCalendar today={today} range={value} onChange={(next) => { onChange(next); setValue(next); }} onClose={() => {}} />;
  }
  const view = render(<Controlled />);
  const input = screen.getByRole("textbox", { name: "Date or month" });
  return { onChange, input, ...view };
}

function dayButton(date: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(`button[data-date="${date}"]`);
  if (!button) throw new Error(`No day button for ${date}`);
  return button;
}

test("lists Monday through Sunday across the header row", () => {
  render(<DayCalendar today={today} range={single} onChange={() => {}} onClose={() => {}} />);
  const [header] = screen.getAllByRole("row");
  expect(within(header).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
    "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun",
  ]);
  // 1 March 2026 is a Sunday, so it sits in the last column.
  const marchFirst = dayButton("2026-03-01").closest("td");
  expect(marchFirst?.parentElement?.children[6]).toBe(marchFirst);
});

test("shows only the day number in a body cell", () => {
  render(<DayCalendar today={today} range={single} onChange={() => {}} onClose={() => {}} />);
  const texts = screen.getAllByRole("cell").map((cell) => cell.textContent);
  expect(texts).toContain("15");
  expect(texts.every((text) => /^\d{1,2}$/.test(text ?? ""))).toBe(true);
});

test("selects an inclusive range on the second tap, earlier day first", () => {
  const onChange = vi.fn();
  function Controlled() {
    const [range, setRange] = useState({ start: "2026-03-01", end: "2026-03-20" });
    return <DayCalendar today={today} range={range} onChange={(next) => { onChange(next); setRange(next); }} onClose={() => {}} />;
  }
  render(<Controlled />);
  fireEvent.click(dayButton("2026-03-12"));
  fireEvent.click(dayButton("2026-03-04"));
  expect(onChange).toHaveBeenNthCalledWith(1, { start: "2026-03-12", end: "2026-03-12" });
  expect(onChange).toHaveBeenNthCalledWith(2, { start: "2026-03-04", end: "2026-03-12" });
  expect(dayButton("2026-03-04")).toHaveAttribute("aria-pressed", "true");
  expect(dayButton("2026-03-08")).toHaveAttribute("aria-pressed", "true");
  expect(dayButton("2026-03-12")).toHaveAttribute("aria-pressed", "true");
  expect(dayButton("2026-03-03")).toHaveAttribute("aria-pressed", "false");
  expect(dayButton("2026-03-13")).toHaveAttribute("aria-pressed", "false");
});

test("calls onClose for a pointer down outside the dialog", () => {
  const onClose = vi.fn();
  render(<div>
    <button type="button">Outside</button>
    <DayCalendar today={today} range={single} onChange={() => {}} onClose={onClose} />
  </div>);
  fireEvent.pointerDown(screen.getByRole("button", { name: "Outside" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.pointerDown(screen.getByRole("dialog"), { clientX: -1, clientY: -1 });
  expect(onClose).toHaveBeenCalledTimes(2);
});

test("Escape closes and returns focus to the opener", () => {
  const opener = document.createElement("button");
  opener.type = "button";
  opener.textContent = "Dates";
  document.body.appendChild(opener);
  opener.focus();
  const onClose = vi.fn();
  try {
    render(<DayCalendar today={today} range={single} onChange={() => {}} onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    expect(opener).toHaveFocus();
  } finally {
    opener.remove();
  }
});

test("pins the top of the dialog and places Done on the right", () => {
  const sheet = document.createElement("style");
  sheet.textContent = calendarCss;
  document.head.appendChild(sheet);
  try {
    render(<DayCalendar today={today} range={single} onChange={() => {}} onClose={() => {}} />);
    const dialogRule = [...(sheet.sheet?.cssRules ?? [])].find((rule) => rule.cssText.includes("dialog.atelier-calendar"));
    expect(dialogRule?.cssText).toMatch(/overflow:\s*auto/);
    expect(dialogRule?.cssText).toMatch(/max-height:/);
    const dialog = screen.getByRole("dialog");
    const style = getComputedStyle(dialog);
    const top = style.top;
    expect(style.position).toBe("fixed");
    expect(top).not.toBe("auto");
    expect(style.bottom).toBe("auto");
    expect(style.marginTop).toBe("0px");
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(getComputedStyle(dialog).top).toBe(top);
    const done = screen.getByRole("button", { name: "Done" });
    expect(done.parentElement).toHaveClass("atelier-calendar-foot");
    expect(getComputedStyle(done.parentElement as HTMLElement).justifyContent).toBe("flex-end");
  } finally {
    sheet.remove();
  }
});

test("a typed date jumps to that month and selects that day", () => {
  const { onChange, input } = renderCalendar();
  input.focus();
  fireEvent.change(input, { target: { value: "2026-11" } });
  expect(input).toHaveFocus();
  expect(screen.queryByText(TYPE_ERROR)).not.toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeInTheDocument();
  fireEvent.change(input, { target: { value: "2026-11-2" } });
  expect(input).toHaveFocus();
  expect(screen.queryByText(TYPE_ERROR)).not.toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "2026-11-23" } });
  expect(input).toHaveFocus();
  expect(dayButton("2026-11-23")).not.toHaveFocus();
  expect(onChange).toHaveBeenCalledWith({ start: "2026-11-23", end: "2026-11-23" });
  expect(screen.getByRole("heading", { name: "November 2026" })).toBeInTheDocument();
  expect(dayButton("2026-11-23")).toHaveAttribute("aria-pressed", "true");
  fireEvent.change(input, { target: { value: "2026-11-20" } });
  expect(onChange).toHaveBeenLastCalledWith({ start: "2026-11-20", end: "2026-11-23" });
  expect(input).toHaveFocus();
});

test("keeps the caret in the field while 2026-11-23 is typed", async () => {
  const user = userEvent.setup({ delay: null });
  const { onChange, input } = renderCalendar();
  await user.type(input, "2026-11");
  expect(input).toHaveFocus();
  expect(input).toHaveValue("2026-11");
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeInTheDocument();
  expect(screen.queryByText(TYPE_ERROR)).not.toBeInTheDocument();
  await user.type(input, "-23");
  expect(input).toHaveFocus();
  expect(input).toHaveValue("2026-11-23");
  expect(dayButton("2026-11-23")).not.toHaveFocus();
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith({ start: "2026-11-23", end: "2026-11-23" });
  expect(screen.getByRole("heading", { name: "November 2026" })).toBeInTheDocument();
  expect(dayButton("2026-11-23")).toHaveAttribute("aria-pressed", "true");
});

test("a typed month changes the grid only when committed and leaves the range alone", () => {
  const onChange = vi.fn();
  render(<DayCalendar today={today} range={single} onChange={onChange} onClose={() => {}} />);
  const input = screen.getByRole("textbox", { name: "Date or month" });
  fireEvent.change(input, { target: { value: "November 2026" } });
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeInTheDocument();
  expect(screen.queryByText(TYPE_ERROR)).not.toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByRole("heading", { name: "November 2026" })).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  fireEvent.change(input, { target: { value: "2026-04" } });
  expect(screen.getByRole("heading", { name: "November 2026" })).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.blur(input);
  expect(screen.getByRole("heading", { name: "April 2026" })).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});

test("rejects an impossible date without moving the month or the range", () => {
  const onChange = vi.fn();
  render(<DayCalendar today={today} range={single} onChange={onChange} onClose={() => {}} />);
  const input = screen.getByRole("textbox", { name: "Date or month" });
  fireEvent.change(input, { target: { value: "2026-02-3" } });
  expect(screen.queryByText(TYPE_ERROR)).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: "2026-02-31" } });
  expect(screen.getByText(TYPE_ERROR)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "2026-13" } });
  expect(screen.getByText(TYPE_ERROR)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "February 31" } });
  expect(screen.getByText(TYPE_ERROR)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeInTheDocument();
  fireEvent.change(input, { target: { value: "02/31/2026" } });
  expect(screen.getByText(TYPE_ERROR)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "nope" } });
  expect(screen.queryByText(TYPE_ERROR)).not.toBeInTheDocument();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByText(TYPE_ERROR)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});

test("accepts slash dates and named dates", async () => {
  const user = userEvent.setup({ delay: null });
  const slash = renderCalendar();
  slash.input.focus();
  fireEvent.change(slash.input, { target: { value: "11/23/2026" } });
  expect(slash.input).toHaveFocus();
  expect(slash.onChange).toHaveBeenCalledWith({ start: "2026-11-23", end: "2026-11-23" });
  expect(screen.getByRole("heading", { name: "November 2026" })).toBeInTheDocument();
  slash.unmount();

  const shortYear = renderCalendar();
  fireEvent.change(shortYear.input, { target: { value: "11/23/26" } });
  expect(shortYear.onChange).toHaveBeenCalledWith({ start: "2026-11-23", end: "2026-11-23" });
  shortYear.unmount();

  const typedSlash = renderCalendar();
  typedSlash.input.focus();
  await user.type(typedSlash.input, "11/23/20");
  expect(typedSlash.input).toHaveFocus();
  expect(typedSlash.input).toHaveValue("11/23/20");
  expect(typedSlash.onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeInTheDocument();
  await user.type(typedSlash.input, "26");
  expect(typedSlash.input).toHaveFocus();
  expect(typedSlash.input).toHaveValue("11/23/2026");
  expect(typedSlash.onChange).toHaveBeenCalledTimes(1);
  expect(typedSlash.onChange).toHaveBeenCalledWith({ start: "2026-11-23", end: "2026-11-23" });
  typedSlash.unmount();

  const named = renderCalendar();
  fireEvent.change(named.input, { target: { value: "Nov 23" } });
  expect(named.onChange).toHaveBeenCalledWith({ start: "2026-11-23", end: "2026-11-23" });
  named.unmount();

  const earlier = renderCalendar({ start: "2025-03-01", end: "2025-03-20" });
  fireEvent.change(earlier.input, { target: { value: "Nov 23" } });
  expect(earlier.onChange).toHaveBeenCalledWith({ start: "2025-11-23", end: "2025-11-23" });
  expect(screen.getByRole("heading", { name: "November 2025" })).toBeInTheDocument();
  earlier.unmount();

  const comma = renderCalendar();
  fireEvent.change(comma.input, { target: { value: "Nov 23, 2026" } });
  expect(comma.onChange).toHaveBeenCalledWith({ start: "2026-11-23", end: "2026-11-23" });
  comma.unmount();

  const longName = renderCalendar();
  fireEvent.change(longName.input, { target: { value: "November 23 2026" } });
  expect(longName.onChange).toHaveBeenCalledWith({ start: "2026-11-23", end: "2026-11-23" });
  expect(screen.getByRole("heading", { name: "November 2026" })).toBeInTheDocument();
  longName.unmount();

  const typedName = renderCalendar();
  await user.type(typedName.input, "Nov 23");
  expect(typedName.onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeInTheDocument();
  await user.type(typedName.input, ", 2025");
  expect(typedName.input).toHaveFocus();
  expect(typedName.onChange).toHaveBeenCalledTimes(1);
  expect(typedName.onChange).toHaveBeenCalledWith({ start: "2025-11-23", end: "2025-11-23" });
  typedName.unmount();

  const oneDigit = renderCalendar();
  fireEvent.change(oneDigit.input, { target: { value: "Nov 2" } });
  expect(oneDigit.onChange).not.toHaveBeenCalled();
  expect(screen.queryByText(TYPE_ERROR)).not.toBeInTheDocument();
  fireEvent.keyDown(oneDigit.input, { key: "Enter" });
  expect(oneDigit.onChange).toHaveBeenCalledWith({ start: "2026-11-02", end: "2026-11-02" });
  oneDigit.unmount();

  const openName = renderCalendar();
  fireEvent.change(openName.input, { target: { value: "Nov 23," } });
  expect(openName.onChange).not.toHaveBeenCalled();
  expect(screen.queryByText(TYPE_ERROR)).not.toBeInTheDocument();
  fireEvent.blur(openName.input);
  expect(openName.onChange).toHaveBeenCalledWith({ start: "2026-11-23", end: "2026-11-23" });
});

test("arrow keys move focus by one day or one week", () => {
  render(<DayCalendar today={today} range={single} onChange={() => {}} onClose={() => {}} />);
  expect(dayButton(today)).toHaveFocus();
  fireEvent.keyDown(dayButton(today), { key: "ArrowRight" });
  expect(dayButton("2026-03-16")).toHaveFocus();
  fireEvent.keyDown(dayButton("2026-03-16"), { key: "ArrowDown" });
  expect(dayButton("2026-03-23")).toHaveFocus();
  fireEvent.keyDown(dayButton("2026-03-23"), { key: "ArrowLeft" });
  expect(dayButton("2026-03-22")).toHaveFocus();
  fireEvent.keyDown(dayButton("2026-03-22"), { key: "ArrowUp" });
  expect(dayButton(today)).toHaveFocus();
});
