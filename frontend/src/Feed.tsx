import { useState } from "react";
import type { Planning, Project, Task } from "./api";
import { needsReview, REVIEW_GROUP_LABEL, todaySummary, todayTaskCount } from "./feedModel";
import { runFeedSync, type FeedSyncResult } from "./feedSync";
import "./atelier-feed.css";
import { GlassActionButton } from "@/components/liquid-glass";
import { GLASS_ACCENT } from "./glassTheme";

const dueOn = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });

function formatDeadline(deadline: string): string {
  return dueOn.format(new Date(`${deadline}T00:00:00Z`));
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
  onOpenTask: (task: Task) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<FeedSyncResult[] | null>(null);
  const items = plan ? needsReview(plan) : [];
  const summary = plan ? todaySummary(todayTaskCount(plan)) : null;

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
        <GlassActionButton material="tinted" className={GLASS_ACCENT} onAction={run} pendingLabel="Running" successLabel="Done" resetAfter={1600}>
          Run
        </GlassActionButton>
      </header>
      {loading && !plan ? <p role="status">Loading feed…</p> : null}
      {error ? <p className="error" role="alert">{error} <button type="button" className="link" onClick={() => void onRetry()}>Retry</button></p> : null}
      {plan ? <>
        <p className="atelier-feed-summary">{summary}</p>
        <div className="atelier-feed-review">
          <h3>Needs review</h3>
          {items.length === 0 ? <p className="atelier-feed-empty">Nothing due this week</p> : (
            <ul className="atelier-feed-list" aria-label="Needs review">
              {items.map((item) => {
                const group = REVIEW_GROUP_LABEL[item.group];
                const due = formatDeadline(item.deadline);
                const projectName = projects.find((project) => project.id === item.task.project_id)?.name;
                return (
                  <li key={item.task.id}>
                    <button
                      type="button"
                      className="atelier-feed-item"
                      aria-label={`${item.task.title}, ${group}, due ${due}`}
                      onClick={() => onOpenTask(item.task)}
                    >
                      <span className="atelier-feed-item-title">{item.task.title}</span>
                      <span className="atelier-feed-item-meta">{group} · {due}{projectName ? ` · ${projectName}` : ""}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </> : null}
      <div className="atelier-feed-results" role="status" aria-live="polite" aria-label="Run results">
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
