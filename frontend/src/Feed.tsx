import { useState } from "react";
import type { Planning, Project, Task } from "./api";
import { feedTargetDay, needsReview, REVIEW_GROUP_LABEL, todaySummary, todayTaskCount, type ReviewItem } from "./feedModel";
import { runFeedSync, type FeedSyncResult } from "./feedSync";
import { GlassActionButton, GlassButton } from "@/components/liquid-glass";
import { GLASS_ACCENT, GLASS_ACCENT_PALE } from "./glassTheme";

const dueOn = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const weekdayOn = new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" });

function utcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function formatDeadline(deadline: string): string {
  return dueOn.format(utcDate(deadline));
}

function formatPlannedDay(date: string): string {
  const when = utcDate(date);
  return `${weekdayOn.format(when)}, ${dueOn.format(when)}`;
}

function itemMeta(item: ReviewItem, projectName: string | undefined): string {
  const group = REVIEW_GROUP_LABEL[item.group];
  const when = item.group === "earlier_this_week" && item.plannedDate
    ? formatPlannedDay(item.plannedDate)
    : item.deadline
      ? formatDeadline(item.deadline)
      : item.plannedDate
        ? formatPlannedDay(item.plannedDate)
        : "";
  return `${group} · ${when}${projectName ? ` · ${projectName}` : ""}`;
}

function itemLabel(item: ReviewItem): string {
  if (item.group === "earlier_this_week" && item.plannedDate) {
    return `${item.task.title}, ${REVIEW_GROUP_LABEL[item.group]}, planned ${formatPlannedDay(item.plannedDate)}`;
  }
  const due = item.deadline ? formatDeadline(item.deadline) : "";
  return `${item.task.title}, ${REVIEW_GROUP_LABEL[item.group]}${due ? `, due ${due}` : ""}`;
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
          return (
            <li key={item.task.id}>
              <button
                type="button"
                className={`fd-item${item.highlightEarlier ? " is-earlier" : ""}`}
                aria-label={itemLabel(item)}
                onClick={() => openItem(item)}
              >
                <span className="row-title">{item.task.title}</span>
                <span className="row-meta">{itemMeta(item, projectName)}</span>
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
          <p className="crumb" aria-hidden="true">Feed</p>
          <h2 id="feed-heading" className="fd-title">Feed</h2>
          {summary ? <p className="sub">{summary}</p> : null}
        </div>
      </div>
      <div className="columns fd-grid">
        <section className="fd-sync" aria-label="Sync" aria-busy={busy}>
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
        </section>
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
