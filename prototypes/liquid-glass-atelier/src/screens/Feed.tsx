import { useEffect, useState } from "react";
import { GlassActionButton, GlassButton, GlassCard } from "@/components/liquid-glass";
import type { Connections } from "./Settings";
import { GROUP_LABEL, SYNCED_TASK, dayName, reviewItems, sampleSync, type ReviewItem, type Task } from "../data";
import type { ScreenState } from "../App";
import { Skeleton } from "./Skeleton";

type SyncResult = { source: string; message: string; off?: boolean };

export function Feed({
  state,
  tasks,
  onRetry,
  onSynced,
  onOpen,
  onPlan,
  connections,
  onOpenSettings,
}: {
  state: ScreenState;
  tasks: Task[];
  onRetry: () => void;
  onSynced: (task: Task) => void;
  onOpen: (task: Task) => void;
  /** An unplanned item: open the task editor to pick a day. */
  onPlan: (task: Task) => void;
  /** Which services Settings has connected; Sync only reads those. */
  connections: Connections;
  onOpenSettings: () => void;
}) {
  const [results, setResults] = useState<SyncResult[] | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const { earlier, review } = reviewItems(tasks);

  // A new state starts the Sync card fresh.
  useEffect(() => {
    setResults(null);
    setSyncError(null);
  }, [state]);

  async function sync() {
    setSyncError(null);
    await sampleSync(state === "error");
    const isNew = !tasks.some((task) => task.id === SYNCED_TASK.id);
    if (state !== "empty" && connections.bcourses) onSynced(SYNCED_TASK);
    const off = { message: "Not connected. You can connect it in", off: true };
    setResults([
      connections.bcourses ? { source: "bCourses", message: isNew && state !== "empty" ? "1 new item" : "Up to date" } : { source: "bCourses", ...off },
      connections.google ? { source: "Google Calendar", message: "Up to date" } : { source: "Google Calendar", ...off },
    ]);
  }

  return (
    <>
      <div className="screen-head">
        <div>
          <h1 tabIndex={-1}>Feed</h1>
        </div>
      </div>

      <div className="columns">
        <div>
          {state === "loading" ? (
            <section className="panel" aria-busy="true">
              <h2>Needs review</h2>
              <Skeleton />
            </section>
          ) : state === "error" ? (
            <section className="panel">
              <h2>Needs review</h2>
              <div className="error-line" role="alert">
                <span>Could not load your plan. Your saved work is safe.</span>
                <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={onRetry}>
                  Retry
                </GlassButton>
              </div>
            </section>
          ) : (
            <>
              {earlier.length ? (
                <section className="panel" aria-labelledby="feed-earlier">
                  <h2 id="feed-earlier">{GROUP_LABEL.earlier}</h2>
                  <ItemList items={earlier} label={GROUP_LABEL.earlier} onOpen={onOpen} onPlan={onPlan} />
                </section>
              ) : null}
              <section className="panel" aria-labelledby="feed-review">
                <h2 id="feed-review">Needs review</h2>
                {review.length ? (
                  <ItemList items={review} label="Needs review" onOpen={onOpen} onPlan={onPlan} />
                ) : (
                  <p className="muted">Nothing is due this week. Sync to bring in new work.</p>
                )}
              </section>
            </>
          )}
        </div>

        <GlassCard live className="streak-card feed-card" role="group" aria-label="Sync">
          <div className="panel-head">
            <h2 className="text-[15px] font-semibold">Sync</h2>
          </div>
          <p className="muted" style={{ marginBottom: 14 }}>
            Bring in new work from bCourses and Google Calendar.
          </p>
          <GlassActionButton
            material="tinted"
            // The kit pads the label 20px on the left but ~15px before the droplet: even it out.
            className="!pl-4 bg-lapis text-white"
            disabled={state === "loading"}
            pendingLabel="Syncing"
            successLabel="Synced"
            errorLabel="Sync failed. Try again"
            resetAfter={1600}
            resetKey={state}
            onAction={sync}
            onActionError={(error) => {
              setResults(null);
              setSyncError(error instanceof Error ? error.message : "Could not sync");
            }}
          >
            Sync
          </GlassActionButton>
          <div role="status" aria-live="polite" style={{ marginTop: 14 }}>
            {syncError ? (
              <p className="muted">{syncError}. Your plan has not changed.</p>
            ) : results ? (
              <ul className="results">
                {results.map((result) => (
                  <li key={result.source}>
                    <strong>{result.source}:</strong> {result.message}
                    {result.off ? (
                      <>
                        {" "}
                        <button type="button" className="text-link" onClick={onOpenSettings}>
                          Settings
                        </button>
                        .
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="note">last synced this morning at 8:02</p>
            )}
          </div>
        </GlassCard>
      </div>
    </>
  );
}

function meta(item: ReviewItem): string {
  const { task, group } = item;
  if (group === "earlier") return `Planned ${dayName(task.plannedDate!)} · ${task.course}`;
  const when = group === "later" ? `Due ${dayName(task.deadline!)}` : group === "was_due" ? `Was due ${dayName(task.deadline!)}` : GROUP_LABEL[group];
  return `${when} · ${task.course}${task.plannedDate ? "" : " · Not planned yet"}`;
}

function ItemList({ items, label, onOpen, onPlan }: { items: ReviewItem[]; label: string; onOpen: (task: Task) => void; onPlan: (task: Task) => void }) {
  return (
    <ul className="list" aria-label={label}>
      {items.map((item) => (
        <li key={item.task.id} data-task={item.task.id}>
          {/* A planned item opens its day in Plan; an unplanned one opens the editor to pick a day. */}
          <button
            type="button"
            className={`feed-item${item.group === "earlier" ? " feed-item-earlier" : ""}`}
            onClick={() => (item.task.plannedDate ? onOpen(item.task) : onPlan(item.task))}
          >
            <span className="feed-item-title">{item.task.title}</span>
            <span className="feed-item-meta">{meta(item)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
