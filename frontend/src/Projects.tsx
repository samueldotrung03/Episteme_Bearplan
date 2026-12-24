import { useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type FormEvent, type ReactNode, type RefObject, type SetStateAction } from "react";
import {
  ApiError,
  ESTIMATE_MAX_MINUTES,
  ESTIMATE_MIN_MINUTES,
  NAME_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  createProject,
  createTask,
  removeSubtask,
  renameProject,
  setTaskCompletion,
  updateTask,
  type Planning,
  type Project,
  type Task,
  type TaskEdit,
} from "./api";
import { PlanCheckbox } from "./Today";
import { PlanSummary, shortDate, TaskPlanning } from "./WeeklyPlanner";
import { RowMenu, useRowMenu } from "./RowMenu";
import { DoneView } from "./DoneView";
import { openBCoursesReview, TaskSourceBadges } from "./BCoursesBadges";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassDialog, GlassDialogContent, GlassDialogDescription, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GLASS_ACCENT, GLASS_ACCENT_PALE, GLASS_HIGHLIGHT, GLASS_SURFACE } from "./glassTheme";
import { TintedButton } from "./TintedButton";
import { GlassTextField } from "./GlassTextField";
import { DIALOG_CANCEL } from "./TaskCaptureForm";
import { OPAQUE_GLASS, useReducedTransparency } from "./materialPreference";

const PROJECT_LIST_OPTIONS = [{ value: "active", label: "Active" }, { value: "done", label: "Done" }] as const;
type ListMode = (typeof PROJECT_LIST_OPTIONS)[number]["value"];

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}

export function formatEstimate(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

type Run = (work: () => Promise<unknown>, done: string) => Promise<void>;

type EditorTarget = { kind: "edit"; id: string } | { kind: "subtask"; parentId: string };

/** What the editor's fields hold. Closing the editor with changes keeps them, as the prototype's does. */
type FormDraft = { title: string; notes: string; deadline: string; estimate: string };
const draftKey = (target: EditorTarget) => (target.kind === "edit" ? target.id : `new-${target.parentId}`);

/** One project's tasks and its "N of M work items complete" progress, as the service reports them. */
export type ProjectTasks = { tasks: Task[]; progress: { completed: number; total: number } };

export type ProjectsScreenProps = {
  visible: boolean;
  projects: Project[] | null;
  selected: Project | null;
  setProjects: Dispatch<SetStateAction<Project[] | null>>;
  setSelectedId: (id: string) => void;
  tasksByProject: Record<string, ProjectTasks>;
  loadError: string | null;
  plan: Planning | null;
  planLoading: boolean;
  planError: string | null;
  planRefresh: () => void;
  selectedDay: string;
  mutations: number;
  onRun: Run;
  onTrack: (taskId: string) => void;
  onStatus: (text: string) => void;
  hasDraft: boolean;
  onAddTask: (opener: HTMLElement | null) => void;
  addTaskRef: RefObject<HTMLButtonElement | null>;
  addProjectRef: RefObject<HTMLButtonElement | null>;
  tasksHeadingRef: RefObject<HTMLHeadingElement | null>;
  notices: ReactNode;
};

/**
 * Projects: every project as a panel of its open work with subtasks, or finished work. Ported from the Atelier
 * prototype. The project you last touched is the chosen one: Add task and N add to it. It stays mounted while
 * another screen shows, so an unsaved rename or project name survives a trip away.
 */
export function ProjectsScreen(props: ProjectsScreenProps) {
  const { projects, selected, setProjects, setSelectedId, tasksByProject, loadError, plan, planLoading, planError, planRefresh, selectedDay, mutations, onRun, onTrack, onStatus } = props;
  const [mode, setMode] = useState<ListMode>("active");
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [drafts, setDrafts] = useState<Record<string, FormDraft>>({});
  const keepDraft = (key: string, draft: FormDraft | null) => setDrafts((current) => {
    if (!draft) {
      if (!(key in current)) return current;
      const { [key]: _gone, ...rest } = current;
      return rest;
    }
    return { ...current, [key]: draft };
  });
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [addingProject, setAddingProject] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const renameTriggers = useRef(new Map<string, HTMLButtonElement>());
  const focusSavedProject = useRef(false);
  const addProjectTrigger = props.addProjectRef;

  useLayoutEffect(() => {
    if (focusSavedProject.current && !addingProject && !savingProject) {
      focusSavedProject.current = false;
      addProjectTrigger.current?.focus({ preventScroll: true });
    }
  }, [addingProject, savingProject, addProjectTrigger]);

  const allTasks = Object.values(tasksByProject).flatMap((entry) => entry.tasks);
  const subtasksOf = (id: string) => allTasks.filter((task) => task.parent_id === id);
  const locked = mutations > 0 || Boolean(loadError) || Boolean(planError);
  const editing = editor?.kind === "edit" ? allTasks.find((task) => task.id === editor.id) ?? null : null;
  const parentOfNew = editor?.kind === "subtask" ? allTasks.find((task) => task.id === editor.parentId) ?? null : null;
  const count = projects?.length ?? 0;
  const doneTotal = (plan?.done_completed ?? 0) + (plan?.done_unplanned?.length ?? 0);

  function row(task: Task, child: boolean) {
    const marker = plan?.source_markers?.[task.id] ?? null;
    return <ProjectTaskRow
      task={task}
      source={marker ? <TaskSourceBadges marker={marker} taskTitle={task.title} onReviewChanges={openBCoursesReview} /> : null}
      onToggle={(complete) => onRun(() => setTaskCompletion(task.id, complete), complete ? "Marked complete." : "Reopened.")}
      onEdit={() => setEditor({ kind: "edit", id: task.id })}
      onAddSubtask={child ? undefined : () => setEditor({ kind: "subtask", parentId: task.id })}
      locked={locked}
      plan={plan}
      selectedDay={selectedDay}
      onRun={onRun}
      onTrack={() => onTrack(task.id)}
    />;
  }

  const choose = (project: Project) => { if (project.id !== selected?.id) setSelectedId(project.id); };
  const subtitle = !projects ? null : mode === "done" ? `${doneTotal} completed` : count === 1 ? "1 project" : `${count} projects`;

  return <section className="projects-screen" aria-labelledby="projects-heading" hidden={!props.visible}>
    <div className="screen-head projects-head">
      <div>
        <h2 id="projects-heading" className="projects-title">Projects</h2>
        {subtitle ? <p className="sub">{subtitle}</p> : null}
      </div>
      <div className="head-controls">
        <GlassTabs
          aria-label="Tasks to show"
          className="projects-task-filter"
          highlightClassName={GLASS_HIGHLIGHT}
          value={mode}
          onValueChange={setMode}
          options={PROJECT_LIST_OPTIONS}
        />
        <TintedButton tone="surface" ref={addProjectTrigger} aria-expanded={addingProject} disabled={savingProject || projects === null} onClick={() => setAddingProject((open) => !open)}
          icon={<span className="icon icon-plus" aria-hidden="true" />} iconPosition="start"><span className="visually-hidden">+</span>{" "}<span className="add-project-label">Add project</span></TintedButton>
        <GlassButton ref={props.addTaskRef} material="tinted" className={GLASS_ACCENT} aria-haspopup="dialog" disabled={!selected || !tasksByProject[selected.id] || Boolean(loadError)}
          icon={<span className="icon icon-plus" aria-hidden="true" />} iconPosition="start"
          onClick={(event) => props.onAddTask(event.currentTarget)}>{props.hasDraft ? "Continue task draft" : <><span className="visually-hidden">+</span>{" "}Add task</>}</GlassButton>
      </div>
    </div>

    {props.notices}

    {addingProject ? <section className="panel project-new">
      <TextForm
        label="New project"
        placeholder="Add a project"
        submitLabel="Add project"
        maxLength={NAME_MAX_LENGTH}
        onCancel={() => { setAddingProject(false); addProjectTrigger.current?.focus(); }}
        onSubmit={async (name) => {
          setSavingProject(true);
          try {
            const project = await createProject(name);
            setProjects((current) => [...(current ?? []), project]);
            setSelectedId(project.id);
            setRenamingId(null);
            focusSavedProject.current = true;
            setAddingProject(false);
            onStatus(`Added project “${project.name}”.`);
          } finally {
            setSavingProject(false);
          }
        }}
      />
    </section> : null}

    {projects === null && !loadError ? <section className="panel"><p className="muted">Loading…</p></section> : null}
    {projects !== null && projects.length === 0 ? <section className="panel"><p className="muted">No projects yet. Add a project to start.</p></section> : null}

    {projects !== null && projects.length > 0 && mode === "done" ? <section className="project-done" aria-label="Done tasks">
      <DoneView
        doneWeeks={plan?.done_weeks ?? []}
        doneCompleted={plan?.done_completed ?? 0}
        doneUnplanned={plan?.done_unplanned ?? []}
        today={plan?.today ?? ""}
        projectOrder={projects.map((project) => project.id)}
        loading={planLoading && !plan}
        error={planError}
        onRetry={planRefresh}
        onReopenTask={async (taskId) => { await onRun(() => setTaskCompletion(taskId, false), "Reopened."); }}
      />
    </section> : null}

    {mode === "active" ? projects?.map((project) => {
      const entry = tasksByProject[project.id];
      const parents = entry?.tasks.filter((task) => task.parent_id === null) ?? [];
      const chosen = project.id === selected?.id;
      return <section key={project.id} className={chosen ? "panel project-tasks is-chosen" : "panel project-tasks"} aria-labelledby={`project-heading-${project.id}`}
        onFocusCapture={() => choose(project)} onPointerDownCapture={() => choose(project)}>
        <div className="panel-head">
          <h2 ref={chosen ? props.tasksHeadingRef : undefined} tabIndex={-1} id={`project-heading-${project.id}`}>{project.name}</h2>
          <div className="project-head-tools">
            {entry?.progress.total ? <span className="count">{entry.progress.completed} of {entry.progress.total} done</span> : null}
            {renamingId === project.id ? null : (
              <GlassButton ref={(node: HTMLButtonElement | null) => { if (node) renameTriggers.current.set(project.id, node); else renameTriggers.current.delete(project.id); }}
                size="sm" material="tinted" className={GLASS_SURFACE} onClick={() => setRenamingId(project.id)}>
                Rename<span className="visually-hidden"> “{project.name}”</span>
              </GlassButton>
            )}
          </div>
        </div>
        {renamingId === project.id ? (
          <TextForm
            key={`rename-${project.id}-${project.revision}`}
            label={`Rename “${project.name}”`}
            placeholder="New name"
            submitLabel="Save name"
            initial={project.name}
            maxLength={NAME_MAX_LENGTH}
            onCancel={() => { setRenamingId(null); requestAnimationFrame(() => renameTriggers.current.get(project.id)?.focus()); }}
            onSubmit={async (name) => {
              const updated = await renameProject(project.id, name);
              setProjects((current) => (current ?? []).map((p) => (p.id === updated.id ? updated : p)));
              setRenamingId(null);
              onStatus(`Renamed to “${updated.name}”.`);
              requestAnimationFrame(() => renameTriggers.current.get(project.id)?.focus());
            }}
          />
        ) : null}
        {!entry && !loadError ? <p className="muted">Loading…</p> : null}
        {entry && parents.length === 0 ? <p className="muted">No tasks in this project yet.</p> : null}
        <ul className="list project-task-list" aria-label={`Tasks in ${project.name}`}>
          {parents.map((task) => {
            const children = subtasksOf(task.id);
            return <li key={task.id} className="project-task">
              {row(task, false)}
              {children.length ? <ul className="list steps-list" aria-label={`Subtasks of ${task.title}`}>
                {children.map((child) => <li key={child.id} className="project-task project-step">{row(child, true)}</li>)}
              </ul> : null}
            </li>;
          })}
        </ul>
      </section>;
    }) : null}

    <TaskEditorDialog
      target={editor}
      drafts={drafts}
      onDraft={keepDraft}
      task={editing}
      parent={parentOfNew ?? (editing?.parent_id ? allTasks.find((task) => task.id === editing.parent_id) ?? null : null)}
      onClose={() => setEditor(null)}
      onSaveEdit={async (task, edit) => {
        await onRun(() => updateTask(task.id, edit), "Changes saved.");
        setEditor((current) => current?.kind === "edit" && current.id === task.id ? null : current);
      }}
      onAddSubtask={async (parent, edit) => {
        await onRun(() => createTask({ ...edit, title: edit.title ?? "", parent_id: parent.id }), "Subtask added.");
        setEditor((current) => current?.kind === "subtask" && current.parentId === parent.id ? null : current);
      }}
      onRemove={async (task) => {
        await onRun(() => removeSubtask(task.id), "Subtask removed.");
        setEditor(null);
      }}
    />
  </section>;
}

/** The prototype's task editor: one dialog for editing a task, editing a subtask or adding one. */
function TaskEditorDialog({ target, drafts, onDraft, task, parent, onClose, onSaveEdit, onAddSubtask, onRemove }: {
  target: EditorTarget | null;
  drafts: Record<string, FormDraft>;
  onDraft: (key: string, draft: FormDraft | null) => void;
  task: Task | null;
  parent: Task | null;
  onClose: () => void;
  onSaveEdit: (task: Task, edit: TaskEdit & { title?: string }) => Promise<void>;
  onAddSubtask: (parent: Task, edit: TaskEdit & { title?: string }) => Promise<void>;
  onRemove: (task: Task) => Promise<void>;
}) {
  const reduceTransparency = useReducedTransparency();
  const busy = useRef(false);
  // The pane sinks away over a moment; keep what it showed until it has gone.
  const last = useRef<{ target: EditorTarget; task: Task | null; parent: Task | null } | null>(null);
  if (target) last.current = { target, task, parent };
  const shown = target ? { target, task, parent } : last.current;
  const open = Boolean(target && (target.kind === "subtask" ? parent : task));
  const isStep = shown?.target.kind === "subtask" || Boolean(shown?.task?.parent_id);
  const title = shown?.target.kind === "subtask" ? "New subtask" : isStep ? "Edit subtask" : "Edit task";
  return <GlassDialog open={open} onOpenChange={(next) => { if (!next && !busy.current) onClose(); }}>
    <GlassDialogContent {...(reduceTransparency ? OPAQUE_GLASS : {})} className="project-dialog" initialFocus="input:not(:disabled)">
      <GlassDialogTitle>{title}</GlassDialogTitle>
      {shown?.parent ? <GlassDialogDescription>A subtask of {shown.parent.title}.</GlassDialogDescription> : null}
      <div className="project-dialog-body">
        {shown?.target.kind === "subtask" && shown.parent ? (
          <TaskForm
            key={`new-${shown.parent.id}`}
            initialDraft={drafts[draftKey(shown.target)] ?? null}
            onDraft={(draft) => onDraft(draftKey(shown.target), draft)}
            submitLabel="Add subtask"
            onBusy={(value) => { busy.current = value; }}
            onCancel={onClose}
            onSubmit={(edit) => onAddSubtask(shown.parent!, edit)}
          />
        ) : shown?.task ? (
          <TaskForm
            key={shown.task.id}
            task={shown.task}
            initialDraft={drafts[draftKey(shown.target)] ?? null}
            onDraft={(draft) => onDraft(draftKey(shown.target), draft)}
            submitLabel="Save changes"
            onBusy={(value) => { busy.current = value; }}
            onRemove={shown.task.parent_id ? () => onRemove(shown.task!) : undefined}
            onCancel={onClose}
            onSubmit={(edit) => onSaveEdit(shown.task!, edit)}
          />
        ) : null}
      </div>
    </GlassDialogContent>
  </GlassDialog>;
}

function ProjectTaskRow({
  task,
  onToggle,
  onEdit,
  onAddSubtask,
  plan,
  selectedDay,
  onRun,
  source,
  locked,
  onTrack,
}: {
  task: Task;
  onToggle: (complete: boolean) => Promise<void>;
  onEdit: () => void;
  onAddSubtask?: () => void;
  plan: Planning | null;
  selectedDay: string;
  onRun: Run;
  source?: ReactNode;
  locked: boolean;
  onTrack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  const menu = useRowMenu();
  const derived = task.subtask_count > 0;
  const compact = task.completed && !derived;
  useEffect(() => { if (compact) setPlanning(false); }, [compact]);
  const hint = derived
    ? `Complete when all ${task.subtask_count} subtasks are. ${task.completed_subtask_count} of ${task.subtask_count} done.`
    : undefined;

  const planned = Boolean(plan?.placements.some((placement) => placement.task_id === task.id));
  const actions = [
    ...(onAddSubtask ? [{ label: "Add subtask", onSelect: onAddSubtask }] : []),
    ...(!derived && plan ? [{ label: planning ? "Close planning" : planned ? "Move or remove…" : "Plan…", onSelect: () => setPlanning(!planning) }] : []),
  ];

  return (
    <div className={["row project-row", compact ? "" : "has-row-reveal", task.completed ? "is-done" : "", derived ? "is-parent" : ""].filter(Boolean).join(" ")}
      onContextMenu={compact || !actions.length ? undefined : menu.onContextMenu}>
      <div className="row-main task-check">
        <PlanCheckbox
          label={task.title}
          checked={task.completed}
          disabled={derived || (locked && !busy)}
          describedBy={error ? `error-${task.id}` : derived ? `derived-${task.id}` : undefined}
          onChange={async (next) => {
            if (busy || locked) return;
            setBusy(true);
            setError(null);
            try {
              await onToggle(next);
            } catch (caught) {
              setError(errorMessage(caught));
            } finally {
              setBusy(false);
            }
          }}
        />
        <div className="row-text">
          <span className="row-title" title={hint}>{task.title}</span>
          {source}
          {!compact ? <>
            <p className="row-meta project-meta">
              {derived ? <span id={`derived-${task.id}`}>{task.completed_subtask_count} of {task.subtask_count} subtasks done</span> : null}
              {task.deadline ? <span title={shortDate(task.deadline)}>Due {shortDate(task.deadline, plan?.today)}</span> : null}
              {task.estimate_minutes ? <span>{formatEstimate(task.estimate_minutes)}</span> : null}
              {!derived && plan ? <PlanSummary task={task} plan={plan} /> : null}
            </p>
            {task.notes ? <p className="row-notes">{task.notes}</p> : null}
          </> : null}
          {error ? <p id={`error-${task.id}`} className="error" role="alert">{error}</p> : null}
        </div>
      </div>
      {!compact ? <div className="project-side">
        {derived ? <div className="steps-bar" role="progressbar" aria-label={`${task.title} progress`} aria-valuemin={0} aria-valuemax={task.subtask_count} aria-valuenow={task.completed_subtask_count}>
          <span style={{ width: `${(task.completed_subtask_count / task.subtask_count) * 100}%` }} />
        </div> : null}
        <div className="row-actions row-reveal">
          {!derived ? <GlassButton material="tinted" className={GLASS_ACCENT_PALE} aria-label={`Start ${task.title}`} disabled={busy || locked || task.completed} onClick={onTrack}
            icon={<span className="icon icon-play" aria-hidden="true" />} iconPosition="start">Start</GlassButton> : null}
          <GlassButton material="tinted" className={GLASS_SURFACE} aria-label={`Edit ${task.title}`} onClick={onEdit}>Edit</GlassButton>
          {actions.length ? <RowMenu label={`More actions for ${task.title}`} items={actions} open={menu.open} onOpenChange={menu.setOpen} /> : null}
        </div>
      </div> : null}
      {planning && plan && !compact && !derived ? <TaskPlanning task={task} plan={plan} selectedDay={selectedDay} onRun={onRun} onClose={() => setPlanning(false)} /> : null}
    </div>
  );
}

/** Edit a task, or add a subtask. Submits only the fields the form actually carries. */
function TaskForm({
  task,
  initialDraft = null,
  onDraft,
  submitLabel,
  onSubmit,
  onCancel,
  onRemove,
  onBusy,
}: {
  task?: Task;
  /** Unsaved changes kept from an earlier opening. */
  initialDraft?: FormDraft | null;
  onDraft?: (draft: FormDraft | null) => void;
  submitLabel: string;
  onSubmit: (edit: TaskEdit & { title?: string }) => Promise<void>;
  onCancel?: () => void;
  onRemove?: () => Promise<void>;
  onBusy?: (busy: boolean) => void;
}) {
  const saved: FormDraft = { title: task?.title ?? "", notes: task?.notes ?? "", deadline: task?.deadline ?? "", estimate: task?.estimate_minutes ? String(task.estimate_minutes) : "" };
  const [title, setTitle] = useState((initialDraft ?? saved).title);
  const [notes, setNotes] = useState((initialDraft ?? saved).notes);
  const [deadline, setDeadline] = useState((initialDraft ?? saved).deadline);
  const [estimate, setEstimate] = useState((initialDraft ?? saved).estimate);
  const [recovered, setRecovered] = useState(Boolean(initialDraft));
  const latestSaved = useRef(saved);
  latestSaved.current = saved;
  // Keep what is typed while the editor is closed; nothing to keep once it matches what is saved.
  useEffect(() => {
    const base = latestSaved.current;
    const same = title === base.title && notes === base.notes && deadline === base.deadline && estimate === base.estimate;
    onDraft?.(same ? null : { title, notes, deadline, estimate });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, notes, deadline, estimate]);
  const [busy, setBusyState] = useState(false);
  const setBusy = (value: boolean) => { setBusyState(value); onBusy?.(value); };
  const [error, setError] = useState<string | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  // Several of these forms can be open at once, so ids must be unique per instance.
  const uid = useId();

  const trimmed = title.trim();
  // Count code points, as the service does, not the UTF-16 units maxLength would.
  const tooLong = [...trimmed].length > TITLE_MAX_LENGTH;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || tooLong || busy) return;
    setBusy(true);
    setError(null);
    try {
      const estimateText = estimate.trim();
      const estimateNumber = Number(estimateText);
      await onSubmit({
        title: trimmed,
        notes: notes.trim() || null,
        deadline: deadline.trim() || null,
        // Empty clears the field. Anything that is not a whole number is passed through
        // unchanged so the service rejects it by name, rather than becoming JSON null
        // here and silently clearing the estimate instead.
        estimate_minutes:
          estimateText === ""
            ? null
            : Number.isInteger(estimateNumber)
              ? estimateNumber
              : (estimateText as unknown as number),
      });
      onDraft?.(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="task-form project-form" onSubmit={handleSubmit}>
      {recovered ? <p className="recovered" role="status">
        Your unsaved changes are back.{" "}
        <button type="button" className="text-link" onClick={() => {
          setTitle(saved.title); setNotes(saved.notes); setDeadline(saved.deadline); setEstimate(saved.estimate);
          setRecovered(false);
        }}>Start over</button>
      </p> : null}
      <div className="field">
        <label htmlFor={`title-${uid}`}>Title</label>
        <GlassTextField
          className="w-full"
          clearLabel="Clear title"
          id={`title-${uid}`}
          value={title}
          onValueChange={setTitle}
          aria-invalid={tooLong || error ? true : undefined}
          required
        />
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor={`deadline-${uid}`}>Deadline</label>
          <input
            id={`deadline-${uid}`}
            type="date"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`estimate-${uid}`}>Estimate (minutes)</label>
          <input
            id={`estimate-${uid}`}
            type="number"
            inputMode="numeric"
            min={ESTIMATE_MIN_MINUTES}
            max={ESTIMATE_MAX_MINUTES}
            value={estimate}
            onChange={(event) => setEstimate(event.target.value)}
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor={`notes-${uid}`}>Notes</label>
        <textarea
          id={`notes-${uid}`}
          rows={2}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </div>
      {tooLong ? <p className="error">Keep the title to {TITLE_MAX_LENGTH} characters or fewer.</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="form-actions">
        {onRemove ? (
          <button type="button" className="text-link project-remove" disabled={busy} onClick={() => setConfirmRemoval(true)}>
            Remove subtask
          </button>
        ) : null}
        {onCancel ? <TintedButton tone="surface" className={DIALOG_CANCEL} type="button" disabled={busy} onClick={onCancel}>Cancel</TintedButton> : null}
        <TintedButton tone="accent" type="submit" disabled={!trimmed || tooLong || busy}>{busy ? "Saving…" : submitLabel}</TintedButton>
      </div>
      {confirmRemoval && onRemove ? (
        <div className="confirm-removal">
          <p>Remove this subtask permanently? Removing the last subtask leaves its parent incomplete.</p>
          <div className="form-actions">
            <TintedButton tone="surface" type="button" disabled={busy} onClick={() => setConfirmRemoval(false)}>Keep subtask</TintedButton>
            <GlassButton material="tinted" type="button" className={GLASS_ACCENT_PALE} disabled={busy} onClick={async () => {
              setBusy(true);
              setError(null);
              try { await onRemove(); }
              catch (caught) { setError(errorMessage(caught)); }
              finally { setBusy(false); }
            }}>Confirm removal</GlassButton>
          </div>
        </div>
      ) : null}
    </form>
  );
}

/** A one-field form, used for creating and renaming projects. */
function TextForm({
  label,
  placeholder,
  submitLabel,
  initial = "",
  maxLength,
  onSubmit,
  onCancel,
}: {
  label: string;
  placeholder: string;
  submitLabel: string;
  initial?: string;
  maxLength: number;
  onSubmit: (value: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = value.trim();
  const tooLong = [...trimmed].length > maxLength;
  const id = useId();

  return (
    <form
      className="text-form project-text-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!trimmed || tooLong || busy) return;
        setBusy(true);
        setError(null);
        try {
          await onSubmit(trimmed);
          if (!initial) setValue("");
        } catch (caught) {
          setError(errorMessage(caught));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="field-row">
        <GlassTextField className="text-form-glass" clearLabel="Clear project name" autoFocus id={id} value={value} placeholder={placeholder} maxLength={maxLength * 2} onValueChange={setValue} />
        <TintedButton tone="accent" type="submit" disabled={!trimmed || tooLong || busy}>{submitLabel}</TintedButton>
        {onCancel ? <TintedButton tone="surface" type="button" disabled={busy} onClick={onCancel}>Cancel</TintedButton> : null}
      </div>
      {tooLong ? <p className="error">Keep this to {maxLength} characters or fewer.</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </form>
  );
}

/**
 * The New task dialog for one project. It stays mounted while closed, so a draft survives
 * "Keep draft", and it cannot be dismissed while a save is in flight.
 */
export function TaskCaptureDialog({ projectId, open, onKeep, children }: { projectId: string; open: boolean; onKeep: () => void; children: ReactNode }) {
  const reduceTransparency = useReducedTransparency();
  const body = useRef<HTMLDivElement>(null);
  // The dialog closes on Escape itself while focus is inside it; when focus has slipped to the page
  // behind (after a click on the backdrop edge, say) Escape still closes it and keeps the draft.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof Node && body.current?.closest("[role=dialog]")?.contains(event.target)) return;
      if (body.current?.querySelector('[data-busy="true"]')) return;
      onKeep();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onKeep]);
  return <GlassDialog open={open} onOpenChange={(next) => {
    if (next) return;
    if (body.current?.querySelector('[data-busy="true"]')) return;
    onKeep();
  }}>
    <GlassDialogContent {...(reduceTransparency ? OPAQUE_GLASS : {})} className="project-dialog capture-dialog" keepMounted initialFocus={() => body.current?.querySelector<HTMLElement>("input:not(:disabled)") ?? body.current?.querySelector<HTMLElement>("form button:not(:disabled)")} finalFocus="none" data-capture-project={projectId}>
      <GlassDialogTitle>New task</GlassDialogTitle>
      <div ref={body} className="project-dialog-body">{children}</div>
    </GlassDialogContent>
  </GlassDialog>;
}
