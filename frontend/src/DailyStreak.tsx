import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ApiError, getStreaks, type StreakState } from "./api";
import { GlassCard } from "@/components/liquid-glass";
import { EmptyState } from "./EmptyState";

// Service dates are calendar dates. UTC formatting prevents the browser's zone
// from shifting them, including when the browser and service are on different days.
const dayLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const weekdayLabel = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const asDate = (date: string) => new Date(`${date}T00:00:00Z`);

function savedTime(microseconds: number): string {
  return `${Math.floor(microseconds / 60_000_000)} min`;
}

/** Quiet streak summary with seven day dots; shared by Today and Stats. */
export function CompactStreak({ state, loading, error, onRefresh }: { state: StreakState | null; loading: boolean; error: string | null; onRefresh: () => void }) {
  const active = state?.days.find((day) => day.date === state.today)?.active_microseconds ?? 0;
  return <section className="today-streak" aria-label="Saved focus streak" aria-busy={loading}>
    <div className="today-streak-copy">
      {state ? <><strong>{state.current_streak}-day streak</strong><span>{Math.floor(active / 60_000_000)} of {Math.floor(state.threshold_microseconds / 60_000_000)} min focused today</span></> : <span>{loading ? "Loading streak…" : "Streak unavailable"}</span>}
      {error ? <p className="error" role="alert">{error} <button type="button" className="link" disabled={loading} onClick={onRefresh}>Refresh streak</button></p> : null}
    </div>
    {state ? <ul className="today-streak-days" aria-label="Last seven days">{state.days.map((day) => <li key={day.date} aria-label={`${weekdayLabel.format(asDate(day.date))}, ${dayLabel.format(asDate(day.date))}: ${day.qualified ? "qualified" : "not qualified"}${day.date === state.today ? ", today" : ""}`} aria-current={day.date === state.today ? "date" : undefined}>
      <span aria-hidden="true">{weekdayLabel.format(asDate(day.date)).slice(0, 1)}</span><span aria-hidden="true" className={`today-streak-dot${day.qualified ? " qualified" : day.date < state.today ? " missed" : ""}${day.date === state.today ? " today" : ""}`} />
    </li>)}</ul> : null}
  </section>;
}

/** Today's focal card (prototype): big streak number, today's minutes as a meter, seven day dots. */
export function StreakCard({ state, loading, error, onRefresh }: { state: StreakState | null; loading: boolean; error: string | null; onRefresh: () => void }) {
  const active = state?.days.find((day) => day.date === state.today)?.active_microseconds ?? 0;
  const goal = state ? Math.floor(state.threshold_microseconds / 60_000_000) : 60;
  const minutes = Math.floor(active / 60_000_000);
  const todayOk = Boolean(state?.days.find((day) => day.date === state.today)?.qualified);
  const recorded = Boolean(state && (state.current_streak > 0 || state.days.some((day) => day.active_microseconds > 0)));
  return <GlassCard live role="region" className="streak-card rounded-[24px]" aria-label="Saved focus streak" aria-busy={loading}>
    {state ? <>
      <p className="streak-headline"><span className="streak-number">{state.current_streak}</span><span className="streak-label"><span className="visually-hidden">-</span>day streak</span></p>
      <div className="meter" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.round((minutes / goal) * 100))}%` }} /></div>
      <p className="muted">{minutes} of {goal} min focused today</p>
      <ul className="days" aria-label="Last seven days">{state.days.map((day) => {
        const isToday = day.date === state.today;
        return <li key={day.date} aria-label={`${weekdayLabel.format(asDate(day.date))}, ${dayLabel.format(asDate(day.date))}: ${day.qualified ? "qualified" : "not qualified"}${isToday ? ", today" : ""}`} aria-current={isToday ? "date" : undefined}>
          <span className="day-name" aria-hidden="true">{weekdayLabel.format(asDate(day.date)).slice(0, 1)}</span>
          <span aria-hidden="true" className={`day-dot today-streak-dot${day.qualified ? " qualified" : day.date < state.today ? " missed" : ""}${isToday ? " today" : ""}`}>{day.qualified ? "✓" : ""}</span>
        </li>;
      })}</ul>
      <p className="note streak-caption">{!recorded ? "Finish a focus session to start your streak" : todayOk ? "Today counts" : "Today can still count"}</p>
    </> : <p className="muted">{loading ? "Loading streak…" : "Streak unavailable"}</p>}
    {error ? <p className="error" role="alert">{error} <button type="button" className="text-link" disabled={loading} onClick={onRefresh}>Refresh streak</button></p> : null}
  </GlassCard>;
}

export function DailyStreak({ visible, lastSessionId, compact = false, variant }: { visible: boolean; lastSessionId: string | null; compact?: boolean; variant?: "full" | "compact" | "card" }) {
  const [state, setState] = useState<StreakState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const progressId = useId();

  const refresh = useCallback(async () => {
    if (!visibleRef.current || document.visibilityState === "hidden") return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const loaded = await getStreaks(controller.signal);
      if (!loaded || !Array.isArray(loaded.days) || typeof loaded.today !== "string" || typeof loaded.current_streak !== "number" || typeof loaded.threshold_microseconds !== "number" || loaded.threshold_microseconds <= 0) throw new Error("Invalid streak response");
      if (!controller.signal.aborted && current === generation.current) setState(loaded);
    } catch (caught) {
      if (!controller.signal.aborted && current === generation.current) setError(caught instanceof ApiError && caught.status === 404
        ? "Daily streaks need the updated local service. Restart BearPlans, then use Refresh streak."
        : `${caught instanceof ApiError ? caught.message : "Could not load your daily streak."} Use Refresh streak to try again.`);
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

  const today = state?.days.find((day) => day.date === state.today);
  const active = today?.active_microseconds ?? 0;
  const recorded = Boolean(state && (state.current_streak > 0 || state.days.some((day) => day.active_microseconds > 0)));

  if (variant === "card") return <StreakCard state={state} loading={loading} error={error} onRefresh={() => void refresh()} />;
  if (compact || variant === "compact") return <CompactStreak state={state} loading={loading} error={error} onRefresh={() => void refresh()} />;

  return <section className="daily-streak" aria-label="Daily streak" aria-busy={loading}>
    <div className="forest-heading">
      <h3>Daily streak</h3>
      <button type="button" className="link" disabled={loading} onClick={() => void refresh()}>Refresh streak</button>
    </div>
    {loading ? <p className="muted" role="status">Loading daily streak…</p> : null}
    {error ? <p className="error" role="alert">{error}{state ? " Showing the last loaded progress." : ""}</p> : null}
    {state && !recorded && !loading ? <EmptyState hint="Finish a focus session to start your streak." /> : null}
    {state && recorded ? <>
      <p className="streak-count"><strong>{state.current_streak}</strong> {state.current_streak === 1 ? "day" : "days"} in your current streak</p>
      <p className="muted">{state.streak_through ? <>Through <time dateTime={state.streak_through}>{dayLabel.format(asDate(state.streak_through))}</time>. </> : null}
        {today?.qualified ? "Today qualifies." : state.current_streak > 0 ? "Today can still qualify; your streak through yesterday stays intact." : "Save 60 active minutes in a day to begin a streak."}</p>
      <label id={progressId} className="streak-progress-label" htmlFor={`${progressId}-bar`}>
        Today · <time dateTime={state.today}>{dayLabel.format(asDate(state.today))}</time>: {savedTime(active)} of 60 min saved
      </label>
      <progress id={`${progressId}-bar`} aria-labelledby={progressId} value={Math.min(active, state.threshold_microseconds)} max={state.threshold_microseconds} />
      <ul className="streak-days" aria-label="Last seven days">
        {state.days.map((day) => <li key={day.date} className={day.qualified ? "streak-day qualified" : "streak-day"} aria-current={day.date === state.today ? "date" : undefined}>
          <time dateTime={day.date}><span>{weekdayLabel.format(asDate(day.date))}</span>{dayLabel.format(asDate(day.date))}</time>
          <span className="streak-day-result">{day.qualified ? "✓ Qualified" : day.date === state.today ? "In progress" : "Below goal"}</span>
          <span>{savedTime(day.active_microseconds)}</span>
        </li>)}
      </ul>
      <p className="muted">Dates use {state.timezone} from your local service. Changing the service timezone recalculates the days for saved work.</p>
    </> : null}
    <p className="muted">Reach 60 saved active minutes per day. Saved sessions count, including earlier sessions, early finishes and confirmed work from resolved interruptions. Running, paused and Needs review sessions count once saved. Pauses and uncertain gaps never count.</p>
  </section>;
}
