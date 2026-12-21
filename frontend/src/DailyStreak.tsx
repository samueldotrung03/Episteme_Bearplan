import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ApiError, getChain, getStreaks, type ChainState, type StreakState } from "./api";
import { GlassCard } from "@/components/liquid-glass";
import { EmptyState } from "./EmptyState";
import { useRewardsHidden } from "./rewardVisibility";

// Service dates are calendar dates. UTC formatting prevents the browser's zone
// from shifting them, including when the browser and service are on different days.
const dayLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const weekdayLabel = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const asDate = (date: string) => new Date(`${date}T00:00:00Z`);

function savedTime(microseconds: number): string {
  return `${Math.floor(microseconds / 60_000_000)} min`;
}

function focusedTime(microseconds: number): string {
  return microseconds > 0 && microseconds < 60_000_000 ? "Under 1 min" : savedTime(microseconds);
}

function activeDays(state: StreakState): number {
  return state.days.filter((day) => day.active_microseconds > 0).length;
}

function ActivityDots({ state, compact }: { state: StreakState; compact: boolean }) {
  return <ul className={compact ? "today-streak-days" : "days"} aria-label="Last seven days">{state.days.map((day) => {
    const isToday = day.date === state.today;
    const focused = day.active_microseconds > 0;
    return <li key={day.date} aria-label={`${weekdayLabel.format(asDate(day.date))}, ${dayLabel.format(asDate(day.date))}: ${focused ? focusedTime(day.active_microseconds) + " focused" : "No saved focus"}${isToday ? ", today" : ""}`}
      aria-current={isToday ? "date" : undefined}>
      <span className={compact ? undefined : "day-name"} aria-hidden="true">{weekdayLabel.format(asDate(day.date)).slice(0, 1)}</span>
      <span aria-hidden="true" className={`${compact ? "" : "day-dot "}today-streak-dot${focused ? " qualified" : ""}${isToday ? " today" : ""}`}>{focused && !compact ? "✓" : ""}</span>
    </li>;
  })}</ul>;
}

type ActivityProps = { state: StreakState | null; loading: boolean; error: string | null; onRefresh: () => void };

/** Non-consecutive days count. The label always describes this seven-day window. */
export function CompactStreak({ state, loading, error, onRefresh }: ActivityProps) {
  const active = state?.days.find((day) => day.date === state.today)?.active_microseconds ?? 0;
  const days = state ? activeDays(state) : 0;
  return <section className="today-streak" aria-label="Saved focus activity" aria-busy={loading}>
    <div className="today-streak-copy">
      {state ? <><strong>{days} {days === 1 ? "day" : "days"} focused</strong><span>Last 7 days · {focusedTime(active)} today</span></> : <span>{loading ? "Loading focus activity…" : "Focus activity unavailable"}</span>}
      {error ? <p className="error" role="alert">{error} <button type="button" className="link" disabled={loading} onClick={onRefresh}>Refresh focus activity</button></p> : null}
    </div>
    {state ? <ActivityDots state={state} compact /> : null}
  </section>;
}

export function StreakCard({ state, loading, error, onRefresh }: ActivityProps) {
  const active = state?.days.find((day) => day.date === state.today)?.active_microseconds ?? 0;
  const days = state ? activeDays(state) : 0;
  return <GlassCard live role="region" className="streak-card rounded-[24px]" aria-label="Saved focus activity" aria-busy={loading}>
    {state ? <>
      <p className="streak-headline"><span className="streak-number">{days}</span>{" "}<span className="streak-label">{days === 1 ? "day" : "days"} focused</span></p>
      <p className="muted">Last 7 days · {focusedTime(active)} today</p>
      <ActivityDots state={state} compact={false} />
      <p className="note streak-caption">Days count whenever you save some focus. They don’t have to be in a row.</p>
    </> : <p className="muted">{loading ? "Loading focus activity…" : "Focus activity unavailable"}</p>}
    {error ? <p className="error" role="alert">{error} <button type="button" className="text-link" disabled={loading} onClick={onRefresh}>Refresh focus activity</button></p> : null}
  </GlassCard>;
}

type ServiceRead<T> = { state: T | null; error: string | null; loading: boolean; refresh: () => Promise<void> };

/** Reads a local-service view while visible, on focus, each minute (to cross midnight) and after a saved session. */
function useServiceRead<T>(load: (signal: AbortSignal) => Promise<T>, valid: (value: T) => boolean, failure: string, visible: boolean, lastSessionId: string | null): ServiceRead<T> {
  const [state, setState] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const reader = useRef({ load, valid, failure });
  reader.current = { load, valid, failure };

  const refresh = useCallback(async () => {
    if (!visibleRef.current || document.visibilityState === "hidden") return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const loaded = await reader.current.load(controller.signal);
      if (!loaded || !reader.current.valid(loaded)) throw new Error("Invalid response");
      if (!controller.signal.aborted && current === generation.current) setState(loaded);
    } catch (caught) {
      if (!controller.signal.aborted && current === generation.current) setError(caught instanceof ApiError && caught.status === 404
        ? "Focus activity needs the updated local service. Restart BearPlans, then refresh."
        : `${caught instanceof ApiError ? caught.message : reader.current.failure}`);
    } finally {
      if (!controller.signal.aborted && current === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    void refresh();
    const recheck = () => {
      if (document.visibilityState === "hidden") {
        request.current?.abort();
        generation.current += 1;
        setLoading(false);
      } else void refresh();
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    // Re-read the service's calendar day across midnight while Track stays open.
    const interval = window.setInterval(() => void refresh(), 60_000);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
      request.current?.abort();
      generation.current += 1;
    };
  }, [visible, lastSessionId, refresh]);

  return { state, error, loading, refresh };
}

const validActivity = (value: StreakState) => Array.isArray(value.days) && typeof value.today === "string";
const validChain = (value: ChainState) => Array.isArray(value.days) && typeof value.today === "string"
  && typeof value.chain_days === "number" && typeof value.focus_goal_microseconds === "number" && value.focus_goal_microseconds > 0;

type StreakProps = { visible: boolean; lastSessionId: string | null; compact?: boolean; variant?: "full" | "compact" | "card" };

export function DailyStreak({ visible, lastSessionId, compact = false, variant }: StreakProps) {
  const rewardsHidden = useRewardsHidden();
  if (variant !== "card" && (rewardsHidden || compact || variant === "compact")) return <FocusActivity visible={visible} lastSessionId={lastSessionId} variant="compact" />;
  if (variant === "card") return <FocusActivity visible={visible} lastSessionId={lastSessionId} variant="card" />;
  return <DailyChain visible={visible} lastSessionId={lastSessionId} />;
}

function FocusActivity({ visible, lastSessionId, variant }: { visible: boolean; lastSessionId: string | null; variant: "compact" | "card" }) {
  const { state, error, loading, refresh } = useServiceRead(getStreaks, validActivity, "Could not load your focus activity.", visible, lastSessionId);
  const props = { state, loading, error, onRefresh: () => void refresh() };
  return variant === "card" ? <StreakCard {...props} /> : <CompactStreak {...props} />;
}

function passesText(left: number): string {
  if (left <= 0) return "This week’s free passes are used. Next week starts with two again.";
  return `${left} free ${left === 1 ? "pass" : "passes"} left this week.`;
}

function dayResult(day: ChainState["days"][number], isToday: boolean): string {
  if (day.active) return "✓ Counted";
  if (day.passed) return "Free pass";
  return isToday ? "Still open" : "Quiet day";
}

function reviewText(count: number): string {
  return count > 0 ? ` · ${count} ${count === 1 ? "review" : "reviews"}` : "";
}

/** The forgiving chain: a quiet day uses a free pass instead of resetting the count. */
export function DailyChain({ visible, lastSessionId }: { visible: boolean; lastSessionId: string | null }) {
  const { state, error, loading, refresh } = useServiceRead(getChain, validChain, "Could not load your daily streak.", visible, lastSessionId);
  const progressId = useId();
  const today = state?.days.find((day) => day.date === state.today);
  const active = today?.active_microseconds ?? 0;
  const goal = state?.focus_goal_microseconds ?? 0;
  const goalMinutes = Math.floor(goal / 60_000_000);
  const recorded = Boolean(state && state.active_days_total > 0);

  return <section className="daily-streak" aria-label="Daily streak" aria-busy={loading}>
    <div className="forest-heading">
      <h3>Daily streak</h3>
      <button type="button" className="link" disabled={loading} onClick={() => void refresh()}>Refresh streak</button>
    </div>
    {loading ? <p className="muted" role="status">Loading daily streak…</p> : null}
    {error ? <p className="error" role="alert">{error}{state ? " Showing the last loaded progress." : ""}</p> : null}
    {state && !recorded && !loading ? <EmptyState hint={`Start a streak today: ${goalMinutes} minutes of focus or one review.`} /> : null}
    {state && recorded ? <>
      {state.chain_days > 0
        ? <p className="streak-count"><strong>{state.chain_days}</strong> {state.chain_days === 1 ? "day" : "days"} in your streak</p>
        : <p className="streak-count">Start a new streak today: {goalMinutes} minutes of focus or one review.</p>}
      <p className="muted">
        {state.today_active ? "Today counts. " : state.chain_through ? <>Today is still open. Your streak through <time dateTime={state.chain_through}>{dayLabel.format(asDate(state.chain_through))}</time> is safe. </> : null}
        {passesText(state.passes_left_this_week)}
      </p>
      <label id={progressId} className="streak-progress-label" htmlFor={`${progressId}-bar`}>
        Today · <time dateTime={state.today}>{dayLabel.format(asDate(state.today))}</time>: {savedTime(active)} focused of {goalMinutes} min{reviewText(today?.reviews ?? 0)}
      </label>
      <progress id={`${progressId}-bar`} aria-labelledby={progressId} value={Math.min(active, goal)} max={goal} />
      <ul className="streak-days" aria-label="Last seven days">
        {state.days.map((day) => <li key={day.date} className={day.active ? "streak-day qualified" : "streak-day"} aria-current={day.date === state.today ? "date" : undefined}>
          <time dateTime={day.date}><span>{weekdayLabel.format(asDate(day.date))}</span>{dayLabel.format(asDate(day.date))}</time>
          <span className="streak-day-result">{dayResult(day, day.date === state.today)}</span>
          <span>{savedTime(day.active_microseconds)}{reviewText(day.reviews)}</span>
        </li>)}
      </ul>
      <p className="muted">{state.active_days_total} active {state.active_days_total === 1 ? "day" : "days"} so far. This total never resets.</p>
      <p className="muted">Dates use {state.timezone} from your local service. Changing the service timezone recalculates the days for saved work.</p>
    </> : null}
    <p className="muted">A day counts with {goalMinutes || 25} saved focus minutes or one Study review. Each week gives two free passes for quiet days, so one busy day never resets your streak. Saved sessions count, including earlier sessions, early finishes and confirmed work from resolved interruptions. Pauses and uncertain gaps never count.</p>
  </section>;
}
