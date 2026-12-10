import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { TODAY, WEEK_START, dayShort, estimateOf, projectsOf, weekRange, weekStartOf, type Task } from "../data";
import type { ScreenState } from "../App";
import { Skeleton } from "./Skeleton";

const LAPIS = "#1F4FB8";
export type ProjectsView = "active" | "done";

/** Projects: open work by project, or finished work by project and planned week. */
export function Projects({
  state,
  tasks,
  view,
  onView,
  onAdd,
  onEdit,
  onComplete,
  onReopen,
  onRetry,
}: {
  state: ScreenState;
  tasks: Task[];
  view: ProjectsView;
  onView: (view: ProjectsView) => void;
  onAdd: () => void;
  onEdit: (task: Task) => void;
  onComplete: (id: string, done: boolean) => void;
  onReopen: (id: string) => void;
  onRetry: () => void;
}) {
  const open = tasks.filter((task) => !task.done);
  const done = tasks.filter((task) => task.done);
  const shown = view === "active" ? open : done;
  const projects = projectsOf(tasks).filter((name) => shown.some((task) => task.course === name));
  const loading = state === "loading";
  const failed = state === "error";

  return (
    <>
      <div className="screen-head">
        <div>
          <h1 tabIndex={-1}>Projects</h1>
          {!loading && !failed && tasks.length ? (
            <p className="sub">
              {open.length} open · {done.length} done
            </p>
          ) : null}
        </div>
        <div className="head-controls">
          <GlassTabs<ProjectsView>
            aria-label="Show"
            value={view}
            onValueChange={onView}
            options={[
              { value: "active", label: "Active" },
              { value: "done", label: "Done" },
            ]}
          />
          <GlassButton
            material="tinted"
            className="bg-lapis text-white"
            icon={<HugeiconsIcon icon={Add01Icon} />}
            iconPosition="start"
            disabled={loading || failed}
            onClick={onAdd}
          >
            Add task
          </GlassButton>
        </div>
      </div>

      {loading ? (
        <section className="panel" aria-busy="true">
          <Skeleton />
        </section>
      ) : failed ? (
        <section className="panel">
          <div className="error-line" role="alert">
            <span>Could not load your projects. Your saved work is safe.</span>
            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={onRetry}>
              Retry
            </GlassButton>
          </div>
        </section>
      ) : projects.length === 0 ? (
        <section className="panel">
          <p className="muted">
            {tasks.length === 0
              ? "No projects yet. Add a task and choose its project to start one."
              : view === "active"
                ? "Everything is done. Add a task when something new comes up."
                : "Nothing is done yet. Finished tasks show here, by the week they were planned."}
          </p>
        </section>
      ) : (
        projects.map((name) => {
          const items = shown.filter((task) => task.course === name);
          return (
            <section key={name} className="panel" aria-label={name}>
              <div className="panel-head">
                <h2>{name}</h2>
                <span className="count">{items.length}</span>
              </div>
              {view === "active" ? (
                <ul className="list">
                  {sortOpen(items).map((task) => (
                    <li key={task.id} data-task={task.id} className="row">
                      <div className="row-main">
                        <Checkbox label={task.title} description={meta(task)} checked={false} color={LAPIS} onChange={(checked) => onComplete(task.id, checked)} />
                      </div>
                      <div className="row-actions">
                        <GlassButton material="tinted" className="bg-lapis-pale text-lapis" aria-label={`Edit ${task.title}`} onClick={() => onEdit(task)}>
                          Edit
                        </GlassButton>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                byWeek(items).map(([start, group]) => (
                  <div key={start} className="week-group">
                    <h3>{start === "none" ? "Not planned" : start === WEEK_START ? `This week · ${weekRange(start)}` : weekRange(start)}</h3>
                    <ul className="list">
                      {group.map((task) => (
                        <li key={task.id} data-task={task.id} className="row is-done">
                          <div className="row-main">
                            <div className="row-title">{task.title}</div>
                            <div className="row-meta">{meta(task)}</div>
                          </div>
                          <div className="row-actions">
                            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" aria-label={`Reopen ${task.title}`} onClick={() => onReopen(task.id)}>
                              Reopen
                            </GlassButton>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </section>
          );
        })
      )}
    </>
  );
}

function meta(task: Task) {
  const parts = [];
  parts.push(task.plannedDate ? (task.plannedDate === TODAY ? "Planned today" : `Planned ${dayShort(task.plannedDate)} ${Number(task.plannedDate.slice(8))}`) : "Not planned");
  if (task.deadline) parts.push(task.deadline === TODAY ? "Due today" : `Due ${dayShort(task.deadline)} ${Number(task.deadline.slice(8))}`);
  parts.push(`${estimateOf(task)} min`);
  return parts.join(" · ");
}

/** Open work: planned first, by day; then unplanned. */
const sortOpen = (items: Task[]) => [...items].sort((a, b) => (a.plannedDate ?? "9999").localeCompare(b.plannedDate ?? "9999"));

/** Done work by planned week, newest week first; unplanned work last. */
function byWeek(items: Task[]): [string, Task[]][] {
  const groups = new Map<string, Task[]>();
  for (const task of items) {
    const key = task.plannedDate ? weekStartOf(task.plannedDate) : "none";
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a === "none" ? 1 : b === "none" ? -1 : b.localeCompare(a)));
}
