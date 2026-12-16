import { useState } from "react";
import type { Planning, Project, Task } from "./api";
import { feedTargetDay, needsReview, REVIEW_GROUP_LABEL, todaySummary, todayTaskCount, type ReviewItem } from "./feedModel";
import { runFeedSync, type FeedSyncResult } from "./feedSync";
import { GlassActionButton, GlassButton, GlassCard } from "@/components/liquid-glass";
import { GLASS_ACCENT, GLASS_ACCENT_PALE } from "./glassTheme";

const weekdayOn = new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" });
const fullDayOn = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" });

function utcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function dayName(date: string): string {
  return weekdayOn.format(utcDate(date));
}

/** True when the task has any placement, open or in a closed week. */
function isPlanned(plan: Planning, taskId: string): boolean {
  return plan.placements.some((placement) => placement.task_id === taskId)
    || Boolean(plan.closed_week?.placements.some((placement) => placement.task_id === taskId));
}

/** Same pattern as the prototype: "Planned Tuesday · Project", "Was due Wednesday · Project · Not planned yet". */
function itemMeta(item: ReviewItem, projectName: string | undefined, planned: boolean): string {
  if (item.group === "earlier_this_week" && item.plannedDate) {
    return [`Planned ${dayName(item.plannedDate)}`, projectName].filter(Boolean).join(" · ");
  }
  const when = item.group === "due_today" || !item.deadline
    ? REVIEW_GROUP_LABEL[item.group]
    : `${item.group === "overdue" ? "Was due" : "Due"} ${dayName(item.deadline)}`;
  return [when, projectName, planned ? null : "Not planned yet"].filter(Boolean).join(" · ");
}

function itemLabel(item: ReviewItem, meta: string): string {
  const date = item.group === "earlier_this_week" ? item.plannedDate : item.deadline;
  return `${item.task.title}, ${REVIEW_GROUP_LABEL[item.group]}, ${meta}${date ? `, ${fullDayOn.format(utcDate(date))}` : ""}`;
}

function resultLine(result: FeedSyncResult) {
  if (result.status === "not_connected") {
    return <>{result.label}: {result.message}. <a className="text-link" href={result.settingsHref}>Open Settings</a> to connect.</>;
  }
  return <>{result.label}: {result.message}.</>;
}

const syncedAt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function Feed({
  visible,
  plan,
  projects,
  loading,
  error,
  onRetry,
  onOpenTask,
}: {
  visible: boolean;
  plan: Planning | null;
  projects: Project[];
  loading: boolean;
  error: string | null;
  onRetry: () => Promise<unknown> | void;
  onOpenTask: (task: Task, date: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<FeedSyncResult[] | null>(null);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const items = plan ? needsReview(plan) : [];
  const earlierItems = items.filter((item) => item.group === "earlier_this_week");
  const reviewItems = items.filter((item) => item.group !== "earlier_this_week");
  const summary = plan ? todaySummary(todayTaskCount(plan)) : null;

  function openItem(item: ReviewItem) {
    if (!plan) return;
    onOpenTask(item.task, feedTargetDay(plan, item.task, item.plannedDate));
  }

  function renderItems(rows: ReviewItem[], listLabel: string) {
    return (
      <ul className="list" aria-label={listLabel}>
        {rows.map((item) => {
          const projectName = projects.find((project) => project.id === item.task.project_id)?.name;
          const meta = itemMeta(item, projectName, plan ? isPlanned(plan, item.task.id) : true);
          return (
            <li key={item.task.id}>
              <button
                type="button"
                className={`fd-item${item.highlightEarlier ? " is-earlier" : ""}`}
                aria-label={itemLabel(item, meta)}
                onClick={() => openItem(item)}
              >
                <span className="row-title">{item.task.title}</span>
                <span className="row-meta">{meta}</span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  async function run() {
    setBusy(true);
    setResults(null);
    try {
      const next = await runFeedSync();
      setResults(next);
      setLastSynced(new Date());
      await onRetry();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section hidden={!visible} className="feed-screen" aria-labelledby="feed-heading" aria-busy={busy}>
      <div className="screen-head fd-head">
        <div>
          <h2 id="feed-heading" className="fd-title">Feed</h2>
          {summary ? <p className="sub visually-hidden">{summary}</p> : null}
        </div>
      </div>
      <div className="columns fd-grid">
        <GlassCard live role="region" className="fd-sync rounded-[24px]" aria-label="Sync" aria-busy={busy}>
          <div className="panel-head"><h3>Sync</h3></div>
          <p className="muted">Bring in new work from bCourses and Google Calendar.</p>
          <GlassActionButton material="tinted" className={`fd-sync-button ${GLASS_ACCENT}`} onAction={run} pendingLabel="Syncing" successLabel="Synced" resetAfter={1600}>
            Sync
          </GlassActionButton>
          <div className="fd-results" role="status" aria-live="polite" aria-label="Sync results">
            {busy ? <p className="fd-result">Syncing connected services…</p> : null}
            {results?.map((result) => (
              <p key={result.service} className={`fd-result${result.status === "error" ? " is-error" : ""}`}>
                {resultLine(result)}
              </p>
            ))}
            {!busy && !results ? <p className="note">{lastSynced ? `last synced at ${syncedAt.format(lastSynced)}` : "not synced yet today"}</p> : null}
          </div>
        </GlassCard>
        <div className="fd-main">
          {loading && !plan ? <section className="panel" aria-busy="true"><p className="muted" role="status">Loading feed…</p></section> : null}
          {error ? (
            <section className="panel">
              <p className="error-line" role="alert">
                <span>{error}</span>
                <GlassButton material="tinted" className={GLASS_ACCENT_PALE} onClick={() => void onRetry()}>Retry</GlassButton>
              </p>
            </section>
          ) : null}
          {plan ? <>
            {earlierItems.length ? (
              <section className="panel" aria-labelledby="feed-earlier">
                <h2 id="feed-earlier">Earlier this week, not done</h2>
                {renderItems(earlierItems, "Earlier this week, not done")}
              </section>
            ) : null}
            {reviewItems.length || !earlierItems.length ? (
              <section className="panel" aria-labelledby="feed-review">
                <h2 id="feed-review">Needs review</h2>
                {reviewItems.length === 0 ? <p className="muted">Nothing due this week</p> : renderItems(reviewItems, "Needs review")}
              </section>
            ) : null}
          </> : null}
        </div>
      </div>
    </section>
  );
}
