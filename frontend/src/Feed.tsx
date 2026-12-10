import { useState } from "react";
import type { Planning, Project, Task } from "./api";
import { feedTargetDay, needsReview, REVIEW_GROUP_LABEL, todaySummary, todayTaskCount, type ReviewItem } from "./feedModel";
import { runFeedSync, type FeedSyncResult } from "./feedSync";
import "./atelier-feed.css";
import { GlassActionButton } from "@/components/liquid-glass";
import { GLASS_SURFACE } from "./glassTheme";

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
    return <>{result.label}: {result.message}. <a href={result.settingsHref}>Open Settings</a> to connect.</>;
  }
  return <>{result.label}: {result.message}.</>;
}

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
      <ul className="atelier-feed-list" aria-label={listLabel}>
        {rows.map((item) => {
          const projectName = projects.find((project) => project.id === item.task.project_id)?.name;
          return (
            <li key={item.task.id}>
              <button
                type="button"
                className={`atelier-feed-item${item.highlightEarlier ? " atelier-feed-item-earlier" : ""}`}
                aria-label={itemLabel(item)}
                onClick={() => openItem(item)}
              >
                <span className="atelier-feed-item-title">{item.task.title}</span>
                <span className="atelier-feed-item-meta">{itemMeta(item, projectName)}</span>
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
      await onRetry();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section hidden={!visible} className="atelier-feed" aria-label="Feed" aria-busy={busy}>
      <header className="atelier-feed-head">
        <h2 className="atelier-feed-title">Feed</h2>
        <GlassActionButton material="tinted" className={GLASS_SURFACE} onAction={run} pendingLabel="Syncing" successLabel="Synced" resetAfter={1600}>
          Sync
        </GlassActionButton>
      </header>
      {loading && !plan ? <p role="status">Loading feed…</p> : null}
      {error ? <p className="error" role="alert">{error} <button type="button" className="link" onClick={() => void onRetry()}>Retry</button></p> : null}
      {plan ? <>
        <p className="atelier-feed-summary">{summary}</p>
        {earlierItems.length ? (
          <div className="atelier-feed-review">
            <h3>Earlier this week, not done</h3>
            {renderItems(earlierItems, "Earlier this week, not done")}
          </div>
        ) : null}
        {reviewItems.length || !earlierItems.length ? (
          <div className="atelier-feed-review">
            <h3>Needs review</h3>
            {reviewItems.length === 0 ? <p className="atelier-feed-empty">Nothing due this week</p> : renderItems(reviewItems, "Needs review")}
          </div>
        ) : null}
      </> : null}
      <div className="atelier-feed-results" role="status" aria-live="polite" aria-label="Sync results">
        {busy ? <p className="atelier-feed-result">Syncing connected services…</p> : null}
        {results?.map((result) => (
          <p key={result.service} className={`atelier-feed-result${result.status === "error" ? " error" : ""}`}>
            {resultLine(result)}
          </p>
        ))}
      </div>
    </section>
  );
}
