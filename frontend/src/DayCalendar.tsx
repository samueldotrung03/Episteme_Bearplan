import { useId, useLayoutEffect, useRef, useState } from "react";
import "./atelier-calendar.css";
import { TintedButton } from "./TintedButton";

// Service dates are "YYYY-MM-DD". UTC arithmetic keeps the browser zone from shifting them.
type Range = { start: string; end: string };
type CalendarDay = { date: string; inMonth: boolean };

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_NUMBER: Record<string, number> = { sept: 9 };
for (const [index, name] of MONTHS.entries()) {
  MONTH_NUMBER[name] = index + 1;
  MONTH_NUMBER[name.slice(0, 3)] = index + 1;
}
const TYPE_ERROR = "Use a real date, like 2026-11-23.";

type TypedValue =
  | { state: "empty" }
  | { state: "partial" }
  | { state: "invalid" }
  | { state: "day"; date: string }
  | { state: "month"; cursor: string };

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function monthRange(date: string): { start: string; end: string } {
  const [year, month] = date.split("-");
  const last = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return { start: `${year}-${month}-01`, end: `${year}-${month}-${String(last).padStart(2, "0")}` };
}

function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((day + 6) % 7));
}

function monthGrid(cursor: string): CalendarDay[] {
  const month = cursor.slice(0, 7);
  const first = `${month}-01`;
  const last = monthRange(first).end;
  const days: CalendarDay[] = [];
  let date = weekStart(first);
  const end = addDays(weekStart(last), 6);
  while (date <= end) {
    days.push({ date, inMonth: date.slice(0, 7) === month });
    date = addDays(date, 1);
  }
  return days;
}

function dayNumber(date: string): string {
  return String(Number(date.slice(8, 10)));
}

function isRealDate(iso: string): boolean {
  const [year, month, day] = iso.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  const value = new Date(Date.UTC(year, month - 1, day));
  return value.getUTCFullYear() === year && value.getUTCMonth() === month - 1 && value.getUTCDate() === day;
}

function isoFromParts(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function asDay(year: number, month: number, day: number): TypedValue {
  const date = isoFromParts(year, month, day);
  return isRealDate(date) ? { state: "day", date } : { state: "invalid" };
}

function asMonth(year: number, month: number): TypedValue {
  return { state: "month", cursor: `${year}-${String(month).padStart(2, "0")}-01` };
}

function couldBeMonth(word: string): boolean {
  return MONTHS.some((name) => name.startsWith(word));
}

// A live keystroke can still grow a short year or a named day. A pasted value,
// Enter, or blur is the whole entry.
function interpretSlash(text: string, submitted: boolean, live: boolean): TypedValue | null {
  if (!text.includes("/")) return null;
  const match = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{1,4}))?$/.exec(text);
  if (!match) return { state: "partial" };
  const yearText = match[3];
  if (!yearText || yearText.length === 1 || yearText.length === 3) return { state: "partial" };
  if (yearText.length === 2 && live && !submitted) return { state: "partial" };
  const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
  return asDay(year, Number(match[1]), Number(match[2]));
}

function interpretNamed(text: string, screenYear: number, submitted: boolean, live: boolean, openEnded: boolean): TypedValue | null {
  const match = /^([A-Za-z]+)(?:\s+(\d{1,4}))?(?:\s+(\d{1,4}))?$/.exec(text);
  if (!match) return null;
  const word = match[1].toLowerCase();
  const month = MONTH_NUMBER[word] ?? 0;
  const first = match[2];
  const second = match[3];
  if (!month) {
    if (couldBeMonth(word)) return { state: "partial" };
    if (first && first.length === 4) return { state: "invalid" };
    return null;
  }
  if (!first) return { state: "partial" };
  if (first.length === 3) return { state: "partial" };
  if (first.length === 4) {
    if (second || !submitted) return { state: "partial" };
    return asMonth(Number(first), month);
  }
  const day = Number(first);
  if (second) {
    if (second.length === 4) return asDay(Number(second), month, day);
    if (second.length === 2 && (submitted || !live)) return asDay(2000 + Number(second), month, day);
    return { state: "partial" };
  }
  // "Nov 2" can still become "Nov 23", and "Nov 23," can still gain a year.
  // A live "Nov 23" also waits, so the comma and year can be typed.
  if (!submitted && (first.length === 1 || openEnded || live)) return { state: "partial" };
  return asDay(screenYear, month, day);
}

function interpretTyped(raw: string, screenYear: number, submitted: boolean, live = false): TypedValue {
  const openEnded = /[\s,]$/.test(raw);
  const text = raw.trim().replace(/,/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return { state: "empty" };

  const isoDay = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (isoDay) return isRealDate(text) ? { state: "day", date: text } : { state: "invalid" };

  // "2026-11" is a real month, but the next keys may be the day. Wait for Enter or blur.
  // Month 13 can never become a date, so it fails at once.
  const isoMonth = /^(\d{4})-(\d{2})$/.exec(text);
  if (isoMonth) {
    const month = Number(isoMonth[2]);
    if (month < 1 || month > 12) return { state: "invalid" };
    if (!submitted) return { state: "partial" };
    return asMonth(Number(isoMonth[1]), month);
  }

  if (/^\d{1,4}$/.test(text) || /^\d{4}-\d{0,2}$/.test(text) || /^\d{4}-\d{1,2}-\d{0,2}$/.test(text)) {
    return { state: "partial" };
  }

  const slash = interpretSlash(text, submitted, live);
  if (slash) return slash;

  const named = interpretNamed(text, screenYear, submitted, live, openEnded);
  if (named) return named;

  return { state: "partial" };
}

function dayDelta(key: string): number {
  if (key === "ArrowLeft") return -1;
  if (key === "ArrowRight") return 1;
  if (key === "ArrowUp") return -7;
  if (key === "ArrowDown") return 7;
  return 0;
}

// A backdrop hit targets the dialog itself and lands outside its border box.
function pointsOutside(node: HTMLElement, event: PointerEvent): boolean {
  const target = event.target;
  if (!(target instanceof Node)) return true;
  if (target !== node && node.contains(target)) return false;
  if (target !== node) return true;
  const box = node.getBoundingClientRect();
  return event.clientX < box.left || event.clientX > box.right
    || event.clientY < box.top || event.clientY > box.bottom;
}

export function DayCalendar({ today, range, onChange, onClose }: {
  today: string;
  range: Range;
  onChange: (range: Range) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const closeRef = useRef<() => void>(() => { onCloseRef.current(); });
  const fieldRef = useRef<HTMLInputElement>(null);
  const pendingFocus = useRef<string | null>(range.start);
  const suppressFocusRestore = useRef(false);
  const typedFocus = useRef(false);
  const appliedTyped = useRef<string | null>(null);
  const [cursor, setCursor] = useState(range.start);
  const [typed, setTyped] = useState("");
  const [typeError, setTypeError] = useState(false);
  const fieldId = useId();
  const errorId = useId();
  onCloseRef.current = onClose;

  const monthLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${cursor.slice(0, 7)}-01T00:00:00Z`));

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!openerRef.current) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && !node.contains(active)) openerRef.current = active;
    }
    if (!node.open) node.showModal();
    const requestClose = () => {
      onCloseRef.current();
      const opener = openerRef.current;
      if (opener?.isConnected) opener.focus();
    };
    closeRef.current = requestClose;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      requestClose();
    };
    const cancel = (event: Event) => {
      event.preventDefault();
      requestClose();
    };
    const outside = (event: PointerEvent) => {
      if (!node.open || !pointsOutside(node, event)) return;
      requestClose();
    };
    document.addEventListener("keydown", escape);
    node.addEventListener("cancel", cancel);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", escape);
      node.removeEventListener("cancel", cancel);
      document.removeEventListener("pointerdown", outside);
      if (node.open) node.close();
    };
  }, []);

  useLayoutEffect(() => {
    const typing = typedFocus.current || document.activeElement === fieldRef.current;
    typedFocus.current = false;
    const date = pendingFocus.current;
    // Choosing a typed date must leave the caret in the field.
    if (!date || typing) {
      if (typing) pendingFocus.current = null;
      return;
    }
    pendingFocus.current = null;
    dialog.current?.querySelector<HTMLButtonElement>(`[data-date="${date}"]`)?.focus();
    return () => {
      if (suppressFocusRestore.current) {
        suppressFocusRestore.current = false;
        return;
      }
      if (fieldRef.current && document.activeElement === fieldRef.current) return;
      // StrictMode replays this effect after the dialog closes and reopens.
      // A newer arrow-key target is left in place; only a cleared target is restored.
      if (pendingFocus.current === null) pendingFocus.current = date;
    };
  }, [cursor]);

  // A finished span starts over on one day. The next tap on a different day
  // selects the inclusive span, earlier day first.
  const pick = (day: string) => {
    if (range.start !== range.end) onChange({ start: day, end: day });
    else if (day === range.start) onChange(range);
    else onChange(day < range.start ? { start: day, end: range.start } : { start: range.start, end: day });
  };

  const move = (day: string, delta: number) => {
    pendingFocus.current = addDays(day, delta);
    setCursor(pendingFocus.current);
  };

  const showMonth = (next: string) => {
    suppressFocusRestore.current = true;
    pendingFocus.current = null;
    setCursor(next);
  };

  const reveal = (next: string) => {
    if (next.slice(0, 7) === cursor.slice(0, 7)) return;
    typedFocus.current = true;
    showMonth(next);
  };

  // A finished ISO date selects at once. A month waits for Enter or blur.
  // Live keystrokes hold a short year or a named day so the rest can be typed.
  const applyTyped = (value: string, submitted: boolean, live = false) => {
    const parsed = interpretTyped(value, Number(cursor.slice(0, 4)), submitted, live);
    const token = parsed.state === "day" ? `day:${parsed.date}` : parsed.state === "month" ? `month:${parsed.cursor.slice(0, 7)}` : null;
    if (token) {
      setTypeError(false);
      if (token === appliedTyped.current) return;
      appliedTyped.current = token;
      if (parsed.state === "day") {
        reveal(parsed.date);
        pick(parsed.date);
      } else if (parsed.state === "month") {
        reveal(parsed.cursor);
      }
      return;
    }
    appliedTyped.current = null;
    setTypeError(submitted || parsed.state === "invalid");
  };

  const days = monthGrid(cursor);
  const weeks: CalendarDay[][] = [];
  for (let index = 0; index < days.length; index += 7) weeks.push(days.slice(index, index + 7));

  return <dialog ref={dialog} className="atelier-calendar" aria-label="Choose dates">
    <div className="atelier-calendar-head">
      <button type="button" className="button-tertiary" onClick={() => showMonth(addDays(`${cursor.slice(0, 7)}-01`, -1))}>Previous month</button>
      <h3>{monthLabel}</h3>
      <button type="button" className="button-tertiary" onClick={() => showMonth(addDays(monthRange(cursor).end, 1))}>Next month</button>
    </div>
    <div className="atelier-calendar-type">
      <label htmlFor={fieldId}>Date or month</label>
      <input
        ref={fieldRef}
        id={fieldId}
        value={typed}
        placeholder="2026-11-23"
        autoComplete="off"
        spellCheck={false}
        aria-invalid={typeError || undefined}
        aria-describedby={typeError ? errorId : undefined}
        onChange={(event) => {
          const value = event.target.value;
          const inputType = (event.nativeEvent as InputEvent).inputType;
          const live = inputType === "insertText" || inputType === "insertCompositionText"
            || inputType === "deleteContentBackward" || inputType === "deleteContentForward";
          setTyped(value);
          applyTyped(value, false, live);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          applyTyped(event.currentTarget.value, true);
        }}
        onBlur={(event) => {
          applyTyped(event.currentTarget.value, true);
        }}
      />
      {typeError ? <p id={errorId} className="atelier-calendar-error" role="alert">{TYPE_ERROR}</p> : null}
    </div>
    <table className="atelier-calendar-table" aria-label={monthLabel}>
      <thead>
        <tr>
          {WEEKDAYS.map((name) => <th key={name} scope="col">{name}</th>)}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => <tr key={week[0].date}>
          {week.map((day) => {
            const selected = day.date >= range.start && day.date <= range.end;
            return <td key={day.date}><button
              type="button"
              data-date={day.date}
              className={`atelier-calendar-day${day.inMonth ? "" : " is-outside"}${day.date === today ? " is-today" : ""}`}
              aria-pressed={selected}
              onClick={() => pick(day.date)}
              onKeyDown={(event) => {
                const delta = dayDelta(event.key);
                if (!delta) return;
                event.preventDefault();
                move(day.date, delta);
              }}
            >{dayNumber(day.date)}</button></td>;
          })}
        </tr>)}
      </tbody>
    </table>
    <div className="atelier-calendar-foot">
      <TintedButton tone="surface" onClick={() => closeRef.current()}>Done</TintedButton>
    </div>
  </dialog>;
}
