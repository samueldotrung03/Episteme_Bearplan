import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle, createConfirm } from "@/components/liquid-glass/glass-dialog";
import { TODAY, WEEK_START, dayShort, estimateOf, projectsOf, stepsOf, weekRange, weekStartOf, type Task } from "../data";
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
  onAddStep,
  onComplete,
  onCompleteAll,
  onReopen,
  onRetry,
}: {
  state: ScreenState;
  tasks: Task[];
  view: ProjectsView;
  onView: (view: ProjectsView) => void;
  onAdd: () => void;
  onEdit: (task: Task) => void;
  onAddStep: (parent: Task) => void;
  onComplete: (id: string, done: boolean) => void;
  /** Completes every open step of a larger task, and so the task itself. */
  onCompleteAll: (parentId: string) => void;
  onReopen: (id: string) => void;
  onRetry: () => void;
}) {
  // Counts and Done list real pieces of work; a larger task is the sum of its steps.
  const leaves = tasks.filter((task) => !task.hasSteps || stepsOf(tasks, task.id).length === 0);
  const open = leaves.filter((task) => !task.done);
  const done = leaves.filter((task) => task.done);
  const isStepOfOpen = (task: Task) => !!task.parentId && tasks.some((parent) => parent.id === task.parentId);
  // Active: open tasks at the top level; steps show inside their larger task.
  const tops = tasks.filter((task) => !task.done && !isStepOfOpen(task));
  const shown = view === "active" ? tops : done;
  const projects = projectsOf(tasks).filter((name) => shown.some((task) => task.course === name));
  // Checking a larger task asks first: its open steps are completed with it.
  const [ask] = useState(() => createConfirm());
  const [asking, setAsking] = useState<Task | null>(null);
  // What the dialog says; kept after the answer so the pane does not go blank as it fades.
  const [question, setQuestion] = useState<Task | null>(null);
  async function completeParent(parent: Task) {
    const left = stepsOf(tasks, parent.id).filter((step) => !step.done);
    if (left.length === 0) return onComplete(parent.id, true);
    setAsking(parent);
    setQuestion(parent);
    setAskingLeft(left);
    const confirmed = await ask();
    // The box stays ticked while the question is open; Cancel or Escape unticks it and changes nothing.
    setAsking(null);
    if (!confirmed) return;
    onCompleteAll(parent.id);
    // The larger task leaves Active: focus its project's heading instead of the page.
    window.setTimeout(() => document.querySelector<HTMLElement>(`section[aria-label="${CSS.escape(parent.course)}"] h2`)?.focus(), 300);
  }
  const [askingLeft, setAskingLeft] = useState<Task[]>([]);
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
                <h2 tabIndex={-1}>{name}</h2>
                <span className="count">{items.length}</span>
              </div>
              {view === "active" ? (
                <ul className="list">
                  {sortOpen(items).map((task) =>
                    task.hasSteps ? (
                      <ParentRow
                        key={task.id}
                        parent={task}
                        steps={stepsOf(tasks, task.id)}
                        onEdit={onEdit}
                        onAddStep={onAddStep}
                        onComplete={onComplete}
                        asking={asking?.id === task.id}
                        onCompleteParent={completeParent}
                      />
                    ) : (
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
                    ),
                  )}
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
                            <div className="row-meta">{stepMeta(tasks, task)}</div>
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

      <GlassDialog alert controller={ask.controller}>
        <GlassDialogContent>
          <GlassDialogTitle>Complete {question?.title}?</GlassDialogTitle>
          <GlassDialogDescription>
            {askingLeft.length === 1 ? "Its last open step will be completed too:" : `Its ${askingLeft.length} open steps will be completed too:`}
          </GlassDialogDescription>
          <ul className="confirm-steps">
            {askingLeft.map((step) => (
              <li key={step.id}>{step.title}</li>
            ))}
          </ul>
          <GlassDialogFooter>
            <GlassDialogClose>Cancel</GlassDialogClose>
            <GlassDialogClose variant="solid" value="confirm" className="!bg-lapis">
              Complete All
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </>
  );
}

/** A larger task: its progress, its open steps, and its finished steps folded away. */
function ParentRow({
  parent,
  steps,
  onEdit,
  onAddStep,
  onComplete,
  asking,
  onCompleteParent,
}: {
  parent: Task;
  asking: boolean;
  steps: Task[];
  onEdit: (task: Task) => void;
  onAddStep: (parent: Task) => void;
  onComplete: (id: string, done: boolean) => void;
  onCompleteParent: (parent: Task) => void;
}) {
  const finished = steps.filter((step) => step.done);
  const left = steps.filter((step) => !step.done);
  const due = parent.deadline ? ` · Due ${dayShort(parent.deadline)} ${Number(parent.deadline.slice(8))}` : "";
  return (
    <li data-task={parent.id} className="parent-block">
      <div className="row parent-row">
        <div className="row-main">
          <Checkbox
            label={parent.title}
            description={`${steps.length ? `${finished.length} of ${steps.length} steps done` : "No steps yet"}${due}`}
            checked={asking}
            color={LAPIS}
            onChange={(checked) => checked && onCompleteParent(parent)}
          />
          {steps.length ? (
            <div
              className="steps-bar parent-bar"
              role="progressbar"
              aria-label={`${parent.title} progress`}
              aria-valuemin={0}
              aria-valuemax={steps.length}
              aria-valuenow={finished.length}
            >
              <span style={{ width: `${(finished.length / steps.length) * 100}%` }} />
            </div>
          ) : null}
        </div>
        <div className="row-actions">
          <GlassButton material="tinted" className="bg-lapis-pale text-lapis" aria-label={`Add a step to ${parent.title}`} onClick={() => onAddStep(parent)}>
            Add step
          </GlassButton>
          <GlassButton material="tinted" className="bg-lapis-pale text-lapis" aria-label={`Edit ${parent.title}`} onClick={() => onEdit(parent)}>
            Edit
          </GlassButton>
        </div>
      </div>
      <ul className="list steps-list" aria-label={`Steps of ${parent.title}`}>
        {sortOpen(left).map((step) => (
          <StepRow key={step.id} step={step} onEdit={onEdit} onComplete={onComplete} />
        ))}
      </ul>
      {finished.length ? (
        <details className="done-steps">
          <summary>
            {finished.length} done {finished.length === 1 ? "step" : "steps"}
          </summary>
          <ul className="list steps-list">
            {finished.map((step) => (
              <StepRow key={step.id} step={step} onEdit={onEdit} onComplete={onComplete} />
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

function StepRow({ step, onEdit, onComplete }: { step: Task; onEdit: (task: Task) => void; onComplete: (id: string, done: boolean) => void }) {
  return (
    <li data-task={step.id} className={`row${step.done ? " is-done" : ""}`}>
      <div className="row-main">
        <Checkbox label={step.title} description={meta(step)} checked={step.done} color={LAPIS} onChange={(checked) => onComplete(step.id, checked)} />
      </div>
      {!step.done ? (
        <div className="row-actions">
          <GlassButton material="tinted" className="bg-lapis-pale text-lapis" aria-label={`Edit ${step.title}`} onClick={() => onEdit(step)}>
            Edit
          </GlassButton>
        </div>
      ) : null}
    </li>
  );
}

/** In Done, a step says which larger task it belongs to. */
function stepMeta(tasks: Task[], task: Task) {
  const parent = task.parentId ? tasks.find((item) => item.id === task.parentId) : undefined;
  return parent ? `Step of ${parent.title} · ${meta(task)}` : meta(task);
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
