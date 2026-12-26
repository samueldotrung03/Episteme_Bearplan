import { useCallback, useEffect, useMemo, useState } from "react";
import { request } from "./api";

/** One planned day of a closed week, as that week recorded it. The task may have been renamed, moved or removed since. */
export interface ClosedPlacement {
  task_id: string;
  date: string;
  title: string;
  project_id: string;
  project_name: string;
  done: boolean;
}

/** Both days count. The service takes at most 13 months at a time. */
export async function getClosedPlacements(from: string, to: string, signal?: AbortSignal): Promise<ClosedPlacement[]> {
  const range = new URLSearchParams({ from, to });
  return (await request<{ placements: ClosedPlacement[] }>(`/api/weeks/closed/placements?${range}`, { signal })).placements;
}

/** The Planner's "Closed weeks" choice, with the ranges read so far. */
export type ClosedWeeks = {
  on: boolean;
  onChange: (on: boolean) => void;
  /** How many weeks are closed. A closed week never changes, so what was read stays true until there is another. */
  count: number;
  read: Readonly<Record<string, ClosedPlacement[]>>;
  onRead: (key: string, placements: ClosedPlacement[]) => void;
};

/** Held above the project's page, so that it lasts from one project to the next. Off each time the app starts. */
export function useClosedWeeks(count = 0): ClosedWeeks {
  const [on, onChange] = useState(false);
  const [read, setRead] = useState<ClosedWeeks["read"]>({});
  const onRead = useCallback<ClosedWeeks["onRead"]>((key, placements) => setRead((current) => ({ ...current, [key]: placements })), []);
  return useMemo(() => ({ on, onChange, count, read, onRead }), [on, count, read, onRead]);
}

const NONE: ClosedPlacement[] = [];
export type ClosedDays = { placements: ClosedPlacement[]; failed: boolean; retrying: boolean; retry: () => void };

/** The closed weeks' planned days from one day to another. Nothing is asked for while the choice is off, or before there is a range. */
export function useClosedDays(closed: ClosedWeeks | undefined, range: { from: string; to: string } | null): ClosedDays {
  const from = closed?.on && range ? range.from : null;
  const to = closed?.on && range ? range.to : null;
  const key = from && to ? `${closed?.count} ${from} ${to}` : null;
  const known = key ? closed?.read[key] : undefined;
  const onRead = closed?.onRead;
  /** The range that could not be read. It stays through a new try, so that its message and button do not come and go. */
  const [failure, setFailure] = useState<{ key: string; retrying: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const needed = Boolean(key) && !known;
  useEffect(() => {
    if (!needed || !key || !from || !to || !onRead) return;
    const controller = new AbortController();
    getClosedPlacements(from, to, controller.signal).then(
      (placements) => { if (!controller.signal.aborted) { onRead(key, placements); setFailure(null); } },
      () => { if (!controller.signal.aborted) setFailure({ key, retrying: false }); },
    );
    return () => controller.abort();
  }, [needed, key, from, to, onRead, attempt]);

  const retry = useCallback(() => {
    setFailure((current) => current && { ...current, retrying: true });
    setAttempt((count) => count + 1);
  }, []);
  const failed = needed && failure?.key === key;
  return { placements: known ?? NONE, failed, retrying: failed && Boolean(failure?.retrying), retry };
}
