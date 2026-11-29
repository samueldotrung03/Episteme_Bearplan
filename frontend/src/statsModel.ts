// Pure calculations for the S8 Stats screen. Service dates are calendar dates
// ("YYYY-MM-DD"); UTC arithmetic keeps the browser's zone from shifting them.
import type { Planning, StatisticsState } from "./api";

const MINUTE = 60_000_000;
const asDate = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

export function addDays(date: string, days: number): string {
  const value = asDate(date);
  value.setUTCDate(value.getUTCDate() + days);
  return iso(value);
}

/** The Monday–Sunday week containing `date`, as product weeks are defined. */
export function weekOf(date: string): { start: string; end: string; days: string[] } {
  const start = addDays(date, -((asDate(date).getUTCDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  return { start, end: days[6], days };
}

/** "Oct 26 – Nov 1", or "Oct 19 – 25" inside one month. */
export function formatRange(start: string, end: string): string {
  const [a, b] = [asDate(start), asDate(end)];
  return a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear()
    ? `${monthDay.format(a)} – ${b.getUTCDate()}` : `${monthDay.format(a)} – ${monthDay.format(b)}`;
}

/** "Mon 26" */
export function dayLabel(date: string): string {
  return `${weekday.format(asDate(date))} ${asDate(date).getUTCDate()}`;
}

/** Whole saved minutes, floored so the display never claims unconfirmed time. */
export const wholeMinutes = (microseconds: number) => Math.floor(Math.max(0, microseconds) / MINUTE);

/** Compact figure: "45 min", "6h 40m", "7h 05m". */
export function compactMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}
export const compactDuration = (microseconds: number) => compactMinutes(wholeMinutes(microseconds));

export function savedOn(state: StatisticsState): Map<string, number> {
  return new Map(state.days.map((day) => [day.date, day.active_microseconds]));
}

export function sumBetween(saved: Map<string, number>, start: string, end: string): number {
  let total = 0;
  for (const [date, value] of saved) if (date >= start && date <= end) total += value;
  return total;
}

/**
 * Mean daily focus over the calendar month before the one the week starts in,
 * counting every day of that month including zero days. Null when that month
 * has no saved focus, so the chart draws no average line.
 */
export function previousMonthAverage(saved: Map<string, number>, weekStart: string): { month: string; minutes: number | null } {
  const start = asDate(weekStart);
  const first = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
  const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 0));
  const total = sumBetween(saved, iso(first), iso(last));
  return { month: monthName.format(first), minutes: total > 0 ? Math.round(total / last.getUTCDate() / MINUTE) : null };
}

/** Axis top and tick step: 30-minute ticks up to 90, then coarser hour steps. */
export function chartScale(values: number[]): { top: number; step: number } {
  const largest = Math.max(0, ...values);
  if (largest <= 90) return { top: 90, step: 30 };
  const step = 60 * Math.ceil(largest / 240);
  return { top: Math.ceil(largest / step) * step, step };
}

/**
 * Planned leaves in the open week: a placed leaf counts itself, a placed
 * container counts its current children. Each leaf counts once.
 */
export function plannedThisWeek(plan: Planning): { planned: number; done: number } {
  const byId = new Map(plan.tasks.map((task) => [task.id, task]));
  const leaves = new Set<string>();
  for (const placement of plan.placements) {
    if (placement.planned_date < plan.week_start || placement.planned_date > plan.week_end) continue;
    const task = byId.get(placement.task_id);
    if (!task) continue;
    const children = plan.tasks.filter((child) => child.parent_id === task.id);
    if (children.length) children.forEach((child) => leaves.add(child.id));
    else leaves.add(task.id);
  }
  let done = 0;
  for (const id of leaves) if (byId.get(id)?.completed) done += 1;
  return { planned: leaves.size, done };
}
