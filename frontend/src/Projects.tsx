import { useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type FormEvent, type ReactNode, type RefObject, type SetStateAction } from "react";
import {
  ApiError,
  ESTIMATE_MAX_MINUTES,
  ESTIMATE_MIN_MINUTES,
  NAME_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  createTask,
  finishPreview,
  finishProject,
  getRemovalInfo,
  makeDefaultProject,
  moveTask,
  removeSubtask,
  reopenProject,
  setTaskCompletion,
  updateTask,
  type FinishPreview,
  type Planning,
  type Project,
  type ProjectView,
  type RemovalInfo,
  type Task,
  type TaskEdit,
} from "./api";
import { createProjectWithView, editProject } from "./projectViewsApi";
import { useClosedWeeks } from "./closedWeeksApi";
import { finishIdea, useProjectIdeas } from "./ideasApi";
import { ProjectPage } from "./ProjectPage";
import { PlanCheckbox } from "./Today";
import { PlanSummary, shortDate, TaskPlanning } from "./WeeklyPlanner";
import { RowMenu, useRowMenu } from "./RowMenu";
import { DoneView } from "./DoneView";
import { OpenTasks } from "./OpenTasks";
import { openBCoursesReview, TaskSourceBadges } from "./BCoursesBadges";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassDialog, GlassDialogContent, GlassDialogDescription, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GLASS_ACCENT, GLASS_ACCENT_PALE, GLASS_HIGHLIGHT, GLASS_SURFACE } from "./glassTheme";
import { TintedButton } from "./TintedButton";
import { GlassTextField } from "./GlassTextField";
import { DIALOG_CANCEL } from "./TaskCaptureForm";
import { OPAQUE_GLASS, useReducedTransparency } from "./materialPreference";

const PROJECT_LIST_OPTIONS = [{ value: "active", label: "Active" }, { value: "history", label: "History" }] as const;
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

const plural = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;

/** Focus something that appears as a dialog closes or a panel leaves; the closing dialog can hand focus back to the page once more. */
export function settleFocus(find: () => HTMLElement | null) {
  requestAnimationFrame(() => { find()?.focus(); reveal(find()); });
  window.setTimeout(() => {
    const target = find();
    if (!document.activeElement || document.activeElement === document.body) target?.focus();
    if (target && document.activeElement === target) reveal(target);
  }, 350);
}
/** The closing dialog can focus without scrolling, so bring the panel into view, then the focused part if the panel is taller than the window. */
function reveal(target: HTMLElement | null) {
  target?.closest(".panel")?.scrollIntoView?.({ block: "nearest", behavior: "instant" });
  target?.scrollIntoView?.({ block: "nearest", behavior: "instant" });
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
  /** Takes in a project that was just finished or reopened, and keeps the chosen project an unfinished one. */
  onProjectSaved: (project: Project) => void;
  /** Goes up each time another screen asks for the Add project form. */
  newProjectRequest: number;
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
  /** Projects with a new task still being written. */
  draftProjects: string[];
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
  /** Project forms still being typed, by project id or "new": the list leaves the screen while a project's page shows. */
  const projectDrafts = useRef(new Map<string, KeptProjectDraft>());
  /** The project shown on its own page, in place of the list. */
  const [openId, setOpenId] = useState<string | null>(null);
  /** The page was opened to finish the project's ideas. */
  const [ideasFirst, setIdeasFirst] = useState(false);
  const openTriggers = useRef(new Map<string, HTMLButtonElement>());
  const ideas = useProjectIdeas(openId);
  const closedWeeks = useClosedWeeks(plan?.closed_weeks?.length);
  const [editingProject, setEditingProject] = useState(false);
  const focusSavedProject = useRef(false);
  const addProjectTrigger = props.addProjectRef;
  const newProject = useRef<HTMLElement>(null);
  const [finishing, setFinishing] = useState<{ project: Project; opening: number } | null>(null);
  const finishOpener = useRef<HTMLElement | null>(null);
  const openings = useRef(0);
  const [changingDefault, setChangingDefault] = useState(false);
  const changeDefaultButton = useRef<HTMLButtonElement>(null);
  const [finishedId, setFinishedId] = useState<string | null>(null);
  const finishedNotice = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (focusSavedProject.current && !addingProject && !savingProject) {
      focusSavedProject.current = false;
      addProjectTrigger.current?.focus({ preventScroll: true });
    }
  }, [addingProject, savingProject, addProjectTrigger]);

  const openProjects = projects?.filter((project) => !project.completed_at) ?? [];
  const finished = projects?.filter((project) => project.completed_at) ?? [];
  const justFinished = finished.find((project) => project.id === finishedId) ?? null;
  // Reopened from anywhere, chat included: the notice is over and must not return with a later finish.
  useEffect(() => { if (finishedId && !justFinished) setFinishedId(null); }, [finishedId, justFinished]);

  const openProject = openProjects.find((project) => project.id === openId) ?? null;
  // Finished from anywhere, chat included: back to the list, and reopening it later does not bring the page back.
  useEffect(() => { if (openId && projects && !openProject) { setOpenId(null); setEditingProject(false); } }, [openId, projects, openProject]);

  function openPage(project: Project) {
    choose(project);
    setIdeasFirst(false);
    setOpenId(project.id);
    settleFocus(() => document.getElementById("projects-heading"));
  }
  /** From the Finish project dialog. The page moves the focus to the first idea's card once the ideas are read. */
  function openIdeas(project: Project) {
    setFinishing(null);
    choose(project);
    setIdeasFirst(true);
    setOpenId(project.id);
    requestAnimationFrame(() => document.getElementById("projects-heading")?.focus());
  }
  function closePage() {
    const id = openId;
    setOpenId(null);
    settleFocus(() => (id ? openTriggers.current.get(id) : null) ?? document.getElementById("projects-heading"));
  }
  /** Sends only what was changed in the form, so an edit made elsewhere meanwhile stays. */
  async function saveProjectEdit(project: Project, { name, view }: ProjectDraft, began: ProjectDraft) {
    const newView = view === began.view ? {} : { starting_view: view };
    if (name === began.name && !newView.starting_view) return;
    const updated = await editProject(project.id, name === began.name ? { starting_view: view } : { name, ...newView });
    setProjects((current) => (current ?? []).map((item) => (item.id === updated.id ? updated : item)));
    onStatus(updated.name === project.name ? "Changes saved." : `Renamed to “${updated.name}”.`);
  }

  function openNewProject() {
    setOpenId(null);
    setMode("active");
    setAddingProject(true);
    settleFocus(() => newProject.current?.querySelector("input") ?? null);
  }
  useEffect(() => { if (props.newProjectRequest) openNewProject(); }, [props.newProjectRequest]);

  async function finish(project: Project, previewToken: string) {
    await onRun(async () => {
      const saved = await finishProject(project.id, previewToken);
      props.onProjectSaved(saved.project);
      setFinishedId(project.id);
      setFinishing(null);
      settleFocus(() => finishedNotice.current);
    }, "");
  }
  async function makeDefault(project: Project) {
    const former = projects?.find((item) => item.is_default);
    await onRun(async () => {
      const saved = await makeDefaultProject(project.id);
      setProjects(saved);
      // Add task offered the former default, or a project finished in another window: it now offers the new default.
      const chosen = saved.find((item) => item.id === selected?.id);
      if (!chosen || chosen.completed_at || chosen.id === former?.id) setSelectedId(project.id);
      setChangingDefault(false);
    }, `“${project.name}” is now the default project.`);
  }
  async function reopen(project: Project, focus: () => HTMLElement | null) {
    await onRun(async () => {
      props.onProjectSaved((await reopenProject(project.id)).project);
      settleFocus(focus);
    }, `Reopened “${project.name}”.`);
  }

  const allTasks = Object.values(tasksByProject).flatMap((entry) => entry.tasks);
  const subtasksOf = (id: string) => allTasks.filter((task) => task.parent_id === id);
  const locked = mutations > 0 || Boolean(loadError) || Boolean(planError);
  const editing = editor?.kind === "edit" ? allTasks.find((task) => task.id === editor.id) ?? null : null;
  const parentOfNew = editor?.kind === "subtask" ? allTasks.find((task) => task.id === editor.parentId) ?? null : null;
  const doneTotal = (plan?.done_completed ?? 0) + (plan?.done_unplanned?.length ?? 0);

  const toggleTask = (task: Task, complete: boolean) => onRun(() => setTaskCompletion(task.id, complete), complete ? "Marked complete." : "Reopened.");

  async function moveTo(task: Task, parentId: string | null, done: string) {
    let previous = task.parent_id;
    await onRun(async () => { previous = (await moveTask(task.id, parentId)).previous_parent_id; }, done);
    return previous;
  }

  /** Level 1 is a main task; a level 3 task cannot hold subtasks. */
  function row(task: Task, level: number) {
    const marker = plan?.source_markers?.[task.id] ?? null;
    return <ProjectTaskRow
      task={task}
      source={marker ? <TaskSourceBadges marker={marker} taskTitle={task.title} onReviewChanges={openBCoursesReview} /> : null}
      onToggle={(complete) => toggleTask(task, complete)}
      onEdit={() => setEditor({ kind: "edit", id: task.id })}
      onAddSubtask={level > 2 ? undefined : () => setEditor({ kind: "subtask", parentId: task.id })}
      locked={locked}
      plan={plan}
      selectedDay={selectedDay}
      onRun={onRun}
      onTrack={() => onTrack(task.id)}
    />;
  }

  function taskItem(task: Task, level = 1): ReactNode {
    const children = subtasksOf(task.id);
    return <li key={task.id} className={level === 1 ? "project-task" : "project-task project-step"}>
      {row(task, level)}
      {children.length ? <ul className="list steps-list" aria-label={`Subtasks of ${task.title}`}>{children.map((child) => taskItem(child, level + 1))}</ul> : null}
    </li>;
  }

  const choose = (project: Project) => { if (project.id !== selected?.id) setSelectedId(project.id); };
  const subtitle = !projects ? null : mode === "active" ? plural(openProjects.length, "project")
    : finished.length ? `${plural(finished.length, "finished project")} · ${plural(doneTotal, "completed task")}` : `${doneTotal} completed`;

  return <section className="projects-screen" aria-labelledby="projects-heading" hidden={!props.visible}
    onFocusCapture={openProject ? () => choose(openProject) : undefined} onPointerDownCapture={openProject ? () => choose(openProject) : undefined}>
    {openProject ? <ProjectPage
      key={openProject.id}
      project={openProject}
      entry={tasksByProject[openProject.id]}
      loading={!loadError}
      locked={locked}
      today={plan?.today}
      placements={plan?.placements}
      closedWeeks={closedWeeks}
      projects={openProjects}
      tasksByProject={tasksByProject}
      hasDraft={props.draftProjects.includes(openProject.id)}
      notices={props.notices}
      addTaskRef={props.addTaskRef}
      headingRef={props.tasksHeadingRef}
      onBack={closePage}
      onAddTask={props.onAddTask}
      onToggle={toggleTask}
      onMove={moveTo}
      onAddSubtask={(parent) => setEditor({ kind: "subtask", parentId: parent.id })}
      onEditTask={(task) => setEditor({ kind: "edit", id: task.id })}
      onEditProject={() => setEditingProject(true)}
      ideas={ideas}
      ideasFirst={ideasFirst}
      onFinishIdea={(idea, details) => onRun(() => finishIdea(idea.id, details), "")}
    /> : <>
    <div className="screen-head projects-head">
      <div>
        <h2 id="projects-heading" className="projects-title" tabIndex={-1}>Projects</h2>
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
        <TintedButton tone="surface" ref={addProjectTrigger} aria-expanded={addingProject} disabled={savingProject || projects === null} onClick={() => { projectDrafts.current.delete("new"); setAddingProject((open) => !open); }}
          icon={<span className="icon icon-plus" aria-hidden="true" />} iconPosition="start"><span className="visually-hidden">+</span>{" "}<span className="add-project-label">Add project</span></TintedButton>
        <GlassButton ref={props.addTaskRef} material="tinted" className={GLASS_ACCENT} aria-haspopup="dialog" disabled={!selected || !tasksByProject[selected.id] || Boolean(loadError)}
          icon={<span className="icon icon-plus" aria-hidden="true" />} iconPosition="start"
          onClick={(event) => props.onAddTask(event.currentTarget)}>{props.hasDraft ? "Continue task draft" : <><span className="visually-hidden">+</span>{" "}Add task</>}</GlassButton>
      </div>
    </div>

    {props.notices}

    {justFinished && mode === "active" ? <FinishedNotice key={justFinished.id} ref={finishedNotice} name={justFinished.name}
      onNewProject={openNewProject}
      onHistory={() => {
        setMode("history");
        setFinishedId(null);
        settleFocus(() => document.getElementById(`history-project-${justFinished.id}`));
      }}
      onUndo={() => reopen(justFinished, () => document.getElementById(`project-heading-${justFinished.id}`))}
      onDismiss={() => { setFinishedId(null); addProjectTrigger.current?.focus(); }}
    /> : null}

    {addingProject ? <section ref={newProject} className="panel project-new">
      <ProjectForm
        label="New project"
        placeholder="Add a project"
        submitLabel="Add project"
        draft={projectDrafts.current.get("new")}
        onDraft={(draft) => projectDrafts.current.set("new", draft)}
        onCancel={() => { projectDrafts.current.delete("new"); setAddingProject(false); addProjectTrigger.current?.focus(); }}
        onSubmit={async ({ name, view }) => {
          setSavingProject(true);
          try {
            const project = await createProjectWithView(name, view);
            setProjects((current) => [...(current ?? []), project]);
            setSelectedId(project.id);
            setRenamingId(null);
            setFinishedId(null);
            projectDrafts.current.delete("new");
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
    {mode === "active" && finished.length > 0 && openProjects.length === 0 ? <section className="panel"><p className="muted">Every project is finished. Add a project to start.</p></section> : null}

    {projects !== null && projects.length > 0 && mode === "history" ? <section className="project-done" aria-label="History">
      <DoneView
        doneWeeks={plan?.done_weeks ?? []}
        doneCompleted={plan?.done_completed ?? 0}
        doneUnplanned={plan?.done_unplanned ?? []}
        today={plan?.today ?? ""}
        projectOrder={projects.map((project) => project.id)}
        finished={finished.map((project) => ({ project, progress: tasksByProject[project.id]?.progress ?? null, hasDraft: props.draftProjects.includes(project.id) }))}
        onReopenProject={(project) => reopen(project, () => document.getElementById("projects-heading"))}
        loading={planLoading && !plan}
        error={planError}
        onRetry={planRefresh}
        onReopenTask={async (taskId) => { await onRun(() => setTaskCompletion(taskId, false), "Reopened."); }}
      />
    </section> : null}

    {mode === "active" ? openProjects.map((project) => {
      const entry = tasksByProject[project.id];
      const parents = entry?.tasks.filter((task) => task.parent_id === null) ?? [];
      const chosen = project.id === selected?.id;
      return <section key={project.id} className={chosen ? "panel project-tasks is-chosen" : "panel project-tasks"} aria-labelledby={`project-heading-${project.id}`}
        onFocusCapture={() => choose(project)} onPointerDownCapture={() => choose(project)}>
        <div className="panel-head">
          <div className="project-name">
            <h2 ref={chosen ? props.tasksHeadingRef : undefined} tabIndex={-1} id={`project-heading-${project.id}`}>{project.name}</h2>
            {project.is_default ? <span className="count">Default</span> : null}
          </div>
          <div className="project-head-tools">
            {entry?.progress.total ? <span className="count">{entry.progress.completed} of {entry.progress.total} done</span> : null}
            {renamingId === project.id ? null : (
              <TintedButton tone="surface" size="sm" ref={(node: HTMLButtonElement | null) => { if (node) openTriggers.current.set(project.id, node); else openTriggers.current.delete(project.id); }}
                onClick={() => openPage(project)}>Open<span className="visually-hidden"> “{project.name}”</span></TintedButton>
            )}
            {renamingId === project.id ? null : (
              <GlassButton ref={(node: HTMLButtonElement | null) => { if (node) renameTriggers.current.set(project.id, node); else renameTriggers.current.delete(project.id); }}
                size="sm" material="tinted" className={GLASS_SURFACE} onClick={() => { projectDrafts.current.delete(project.id); setRenamingId(project.id); }}>
                Rename<span className="visually-hidden"> “{project.name}”</span>
              </GlassButton>
            )}
            {/* Separate keys: the closing dialog must not hand focus to a button that became Finish project. */}
            {renamingId === project.id ? null : project.is_default ? (
              <TintedButton key="default" ref={changeDefaultButton} tone="surface" size="sm" aria-haspopup="dialog" onClick={() => setChangingDefault(true)}>Change default</TintedButton>
            ) : (
              <TintedButton key="finish" tone="surface" size="sm" aria-haspopup="dialog" onClick={(event) => {
                finishOpener.current = event.currentTarget;
                setFinishing({ project, opening: ++openings.current });
              }}>Finish project<span className="visually-hidden"> “{project.name}”</span></TintedButton>
            )}
          </div>
        </div>
        {renamingId === project.id ? (
          <ProjectForm
            key={`rename-${project.id}-${project.name}`} // Other changes to the project keep what is being typed.
            label={`Rename “${project.name}”`}
            placeholder="New name"
            submitLabel="Save name"
            initial={{ name: project.name, view: project.starting_view ?? "tree" }}
            draft={projectDrafts.current.get(project.id)}
            onDraft={(draft) => projectDrafts.current.set(project.id, draft)}
            onCancel={() => { setRenamingId(null); requestAnimationFrame(() => renameTriggers.current.get(project.id)?.focus()); }}
            onSubmit={async (next, began) => {
              await saveProjectEdit(project, next, began);
              setRenamingId(null);
              requestAnimationFrame(() => renameTriggers.current.get(project.id)?.focus());
            }}
          />
        ) : null}
        {!entry && !loadError ? <p className="muted">Loading…</p> : null}
        {entry && parents.length === 0 ? <p className="muted">No tasks in this project yet.</p> : null}
        <ul className="list project-task-list" aria-label={`Tasks in ${project.name}`}>
          {parents.map((task) => taskItem(task))}
        </ul>
      </section>;
    }) : null}
    </>}

    <EditProjectDialog project={editingProject ? openProject : null} onClose={() => setEditingProject(false)}
      onSave={async (project, next, began) => { await saveProjectEdit(project, next, began); setEditingProject(false); }} />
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
        await onRun(async () => {
          await removeSubtask(task.id);
          ideas.retry(); // Ideas set to go under it have lost their level.
        }, "Subtask removed.");
        setEditor(null);
      }}
    />
    <DefaultProjectDialog open={changingDefault} projects={openProjects} onClose={() => setChangingDefault(false)} onSave={makeDefault}
      finalFocus={() => changeDefaultButton.current ?? document.getElementById(`project-heading-${openProjects.find((project) => project.is_default)?.id}`)} />
    <FinishProjectDialog
      target={finishing}
      hasDraft={Boolean(finishing && props.draftProjects.includes(finishing.project.id))}
      onClose={() => setFinishing(null)}
      onFinish={finish}
      onOpenIdeas={openIdeas}
      finalFocus={() => finishedNotice.current ?? finishOpener.current}
    />
  </section>;
}

/** What to do next, right after a project is finished. */
function FinishedNotice({ ref, name, onNewProject, onHistory, onUndo, onDismiss }: {
  ref: RefObject<HTMLElement | null>; name: string;
  onNewProject: () => void; onHistory: () => void; onUndo: () => Promise<void>; onDismiss: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  async function undo() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await onUndo(); }
    catch (caught) {
      setError(errorMessage(caught));
      requestAnimationFrame(() => undoButton.current?.focus());
    } finally { setBusy(false); }
  }
  return <section ref={ref} tabIndex={-1} className="panel project-notice finished-notice" aria-labelledby={id}>
    <div className="error-line">
      <p id={id}>“{name}” is finished</p>
      <div className="notice-actions">
        <GlassButton size="sm" material="tinted" className={GLASS_ACCENT_PALE} onClick={onNewProject}>Start a new project</GlassButton>
        <TintedButton size="sm" tone="surface" onClick={onHistory}>View in History</TintedButton>
        <TintedButton ref={undoButton} size="sm" tone="surface" disabled={busy} onClick={() => void undo()}>{busy ? "Undoing…" : "Undo"}</TintedButton>
        <TintedButton size="sm" tone="surface" onClick={onDismiss}>Dismiss</TintedButton>
      </div>
    </div>
    {error ? <p className="error" role="alert">{error}</p> : null}
  </section>;
}

type FinishTarget = { project: Project; opening: number };

/** Says what finishing a project will do, from a fresh reading of its tasks, and asks once. */
function FinishProjectDialog({ target, hasDraft, onClose, onFinish, onOpenIdeas, finalFocus }: {
  target: FinishTarget | null; hasDraft: boolean; onClose: () => void; onOpenIdeas: (project: Project) => void;
  onFinish: (project: Project, previewToken: string) => Promise<void>; finalFocus: () => HTMLElement | null;
}) {
  const reduceTransparency = useReducedTransparency();
  const busy = useRef(false);
  // The pane sinks away over a moment; keep what it showed until it has gone.
  const last = useRef<{ target: FinishTarget; hasDraft: boolean } | null>(null);
  if (target) last.current = { target, hasDraft };
  const shown = last.current;
  return <GlassDialog open={Boolean(target)} onOpenChange={(next) => { if (!next && !busy.current) onClose(); }}>
    <GlassDialogContent {...(reduceTransparency ? OPAQUE_GLASS : {})} className="project-dialog" finalFocus={finalFocus}>
      <GlassDialogTitle>Finish “{shown?.target.project.name}”?</GlassDialogTitle>
      {shown ? <FinishProjectForm key={shown.target.opening} project={shown.target.project} hasDraft={shown.hasDraft}
        onBusy={(value) => { busy.current = value; }} onCancel={onClose} onFinish={onFinish} onOpenIdeas={onOpenIdeas} /> : null}
    </GlassDialogContent>
  </GlassDialog>;
}

function finishSummary({ open_tasks: { length: open }, countdown, total, open_ideas: ideas }: FinishPreview): string {
  if (ideas) return `${plural(ideas, "idea")} still ${ideas === 1 ? "needs" : "need"} details. Finish or delete ${ideas === 1 ? "it" : "them"} before you finish this project.`;
  const tasks = open ? `${plural(open, "task")} ${open === 1 ? "is" : "are"} still open. Finishing marks ${open === 1 ? "it" : "them"} done.`
    : !total ? "This project has no tasks." : total === 1 ? "Its only task is done." : `All ${total} tasks are done.`;
  return countdown ? `${tasks} The countdown on “${countdown.task_title}” stops and its time is saved. Undo does not restart it.` : tasks;
}

function FinishProjectForm({ project, hasDraft, onBusy, onCancel, onFinish, onOpenIdeas }: {
  project: Project; hasDraft: boolean; onBusy: (busy: boolean) => void; onCancel: () => void; onOpenIdeas: (project: Project) => void;
  onFinish: (project: Project, previewToken: string) => Promise<void>;
}) {
  const [preview, setPreview] = useState<FinishPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusyState] = useState(false);
  const sending = useRef(false);
  const alert = useRef<HTMLParagraphElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const setBusy = (value: boolean) => { sending.current = value; setBusyState(value); onBusy(value); };
  const hasIdeas = (preview?.open_ideas ?? 0) > 0;

  /** Reads the project again; returns what went wrong, if anything, and whether ideas keep it from being finished. */
  async function load(): Promise<{ failed: string | null; hasIdeas: boolean }> {
    setPreview(null);
    setProblem(null);
    try {
      const next = await finishPreview(project.id);
      setPreview(next);
      return { failed: null, hasIdeas: next.open_ideas > 0 };
    } catch (caught) { return { failed: errorMessage(caught), hasIdeas: false }; }
  }
  const read = () => void load().then(({ failed }) => setProblem(failed));
  useEffect(read, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The pressed button was disabled while saving, so the message takes focus. A second Enter cannot confirm a changed list.
  useEffect(() => { if (problem && !busy) alert.current?.focus(); }, [problem, busy]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview || hasIdeas || sending.current) return;
    setBusy(true);
    setProblem(null);
    try { await onFinish(project, preview.preview_token); }
    catch (caught) {
      if (caught instanceof ApiError && caught.status === 409 && caught.code === "project_conflict") {
        const again = await load();
        // Ideas were added meanwhile: the service's own message says so.
        setProblem(again.failed ?? (again.hasIdeas ? caught.message : "This project changed, so nothing was saved. Check it, then confirm again."));
      } else setProblem(errorMessage(caught));
    } finally { setBusy(false); }
  }

  const open = preview?.open_tasks.length ?? 0;
  return <form className="project-dialog-body project-form finish-project" onSubmit={submit}>
    <p role="status">{problem && (hasIdeas || !preview) ? "" : preview ? finishSummary(preview) : "Checking its tasks…"}</p>
    {hasIdeas ? null : <OpenTasks items={preview?.open_tasks} />}
    {hasDraft && !hasIdeas ? <p className="muted">Your task draft for this project is kept. Reopen the project to continue it.</p> : null}
    {problem ? <p ref={alert} tabIndex={-1} className="error" role="alert">{problem}</p> : null}
    <div className="form-actions">
      <TintedButton ref={cancelButton} tone="surface" className={DIALOG_CANCEL} type="button" disabled={busy} onClick={onCancel}>Cancel</TintedButton>
      {!preview && problem && !busy
        ? <TintedButton key="retry" tone="accent" type="button" onClick={() => {
          cancelButton.current?.focus(); // This button leaves while the list loads.
          read();
        }}>Try again</TintedButton>
        : hasIdeas ? <TintedButton key="ideas" tone="accent" type="button" disabled={busy} onClick={() => onOpenIdeas(project)}>Open Mindmap</TintedButton>
        : <TintedButton key="finish" tone="accent" type="submit" disabled={!preview || busy}>{busy ? "Finishing…" : open ? `Mark ${open} done and finish` : "Finish project"}</TintedButton>}
    </div>
  </form>;
}

/** Chooses where tasks without a project are saved. The former default can then be finished. */
function DefaultProjectDialog({ open, projects, onClose, onSave, finalFocus }: {
  open: boolean; projects: Project[]; onClose: () => void; onSave: (project: Project) => Promise<void>; finalFocus: () => HTMLElement | null;
}) {
  const reduceTransparency = useReducedTransparency();
  const busy = useRef(false);
  return <GlassDialog open={open} onOpenChange={(next) => { if (!next && !busy.current) onClose(); }}>
    <GlassDialogContent {...(reduceTransparency ? OPAQUE_GLASS : {})} className="project-dialog" finalFocus={finalFocus}>
      <GlassDialogTitle>Change the default project</GlassDialogTitle>
      <DefaultProjectForm projects={projects} onBusy={(value) => { busy.current = value; }} onCancel={onClose} onSave={onSave} />
    </GlassDialogContent>
  </GlassDialog>;
}

function DefaultProjectForm({ projects, onBusy, onCancel, onSave }: {
  projects: Project[]; onBusy: (busy: boolean) => void; onCancel: () => void; onSave: (project: Project) => Promise<void>;
}) {
  const id = useId();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [busy, setBusyState] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const setBusy = (value: boolean) => { setBusyState(value); onBusy(value); };
  useEffect(() => { if (problem && !busy) alert.current?.focus(); }, [problem, busy]);
  const current = projects.find((project) => project.is_default);
  // A project finished meanwhile leaves the list, and the choice falls back to the current default.
  const chosen = projects.find((project) => project.id === chosenId) ?? current;
  const others = projects.length > 1;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !chosen || chosen.is_default) return;
    setBusy(true);
    setProblem(null);
    try { await onSave(chosen); }
    catch (caught) { setProblem(errorMessage(caught)); }
    finally { setBusy(false); }
  }

  return <form className="project-dialog-body project-form finish-project" onSubmit={submit}>
    <p>{others ? "New tasks without a project are saved in the default project. Tasks you already have stay where they are."
      : "Add another project first."}</p>
    {others ? <div className="field">
      <label htmlFor={id}>Default project</label>
      <select id={id} value={chosen?.id} disabled={busy} onChange={(event) => setChosenId(event.currentTarget.value)}>
        {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
    </div> : null}
    {problem ? <p ref={alert} tabIndex={-1} className="error" role="alert">{problem}</p> : null}
    <div className="form-actions">
      <TintedButton tone="surface" className={DIALOG_CANCEL} type="button" disabled={busy} onClick={onCancel}>{others ? "Cancel" : "Close"}</TintedButton>
      {others ? <TintedButton tone="accent" type="submit" disabled={busy || !chosen || chosen.is_default}>{busy ? "Saving…" : "Save"}</TintedButton> : null}
    </div>
  </form>;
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
            hasSubtasks={shown.task.subtask_count > 0}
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

function ideasUnderNote({ ideas_under: count, idea_titles: [first] }: RemovalInfo): string {
  return count === 1
    ? `1 idea in the Mindmap is set to go under this subtask (“${first}”). It will need a new level.`
    : `${count} ideas in the Mindmap are set to go under this subtask. They will need a new level.`;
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
  hasSubtasks = false,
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
  /** A task with subtasks under it cannot be removed. */
  hasSubtasks?: boolean;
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
  const [removal, setRemoval] = useState<RemovalInfo | null>(null);
  const taskId = task?.id;
  // Only adds a warning: removal does not wait for it, and a failed read shows nothing extra.
  useEffect(() => {
    if (!confirmRemoval || !taskId) return;
    const controller = new AbortController();
    getRemovalInfo(taskId, controller.signal).then(
      (info) => { if (!controller.signal.aborted) setRemoval(info); },
      () => {},
    );
    return () => { controller.abort(); setRemoval(null); };
  }, [confirmRemoval, taskId]);
  const ideasWarning = removal && removal.ideas_under > 0 ? ideasUnderNote(removal) : null;
  const removalActions = useRef<HTMLDivElement>(null);
  // In a small window the confirmation, and then its warning, can push its buttons below the dialog's fold.
  useEffect(() => {
    if (confirmRemoval) removalActions.current?.scrollIntoView?.({ block: "nearest", behavior: "instant" });
  }, [confirmRemoval, ideasWarning]);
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
        {onRemove && hasSubtasks ? <p className="project-remove-note">To remove this subtask, first remove the subtasks under it.</p> : onRemove ? (
          <button type="button" className="text-link project-remove" disabled={busy} onClick={() => setConfirmRemoval(true)}>
            Remove subtask
          </button>
        ) : null}
        {onCancel ? <TintedButton tone="surface" className={DIALOG_CANCEL} type="button" disabled={busy} onClick={onCancel}>Cancel</TintedButton> : null}
        <TintedButton tone="accent" type="submit" disabled={!trimmed || tooLong || busy}>{busy ? "Saving…" : submitLabel}</TintedButton>
      </div>
      {confirmRemoval && onRemove && !hasSubtasks ? (
        <div className="confirm-removal">
          <p>Remove this subtask permanently? Removing the last subtask leaves its parent incomplete.</p>
          <div aria-live="polite">{ideasWarning ? <p>{ideasWarning}</p> : null}</div>
          <div ref={removalActions} className="form-actions">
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

const PROJECT_VIEW_OPTIONS = [{ value: "tree", label: "Tree" }, { value: "planner", label: "Planner" }, { value: "mindmap", label: "Mindmap" }] as const satisfies readonly { value: ProjectView; label: string }[];

type ProjectDraft = { name: string; view: ProjectView };
/** Typing kept while its form is off the screen, with the values it started from. */
type KeptProjectDraft = ProjectDraft & { began: ProjectDraft };

/** A project's name and the view it opens in, for creating and editing projects. */
function ProjectForm({ label, placeholder, submitLabel, initial, draft, inDialog = false, onDraft, onBusy, onSubmit, onCancel }: {
  label: string;
  placeholder?: string;
  submitLabel: string;
  initial?: ProjectDraft;
  /** Typing kept from before the form left the screen. */
  draft?: KeptProjectDraft;
  inDialog?: boolean;
  onDraft?: (draft: KeptProjectDraft) => void;
  onBusy?: (busy: boolean) => void;
  /** `began` is what the typing started from, which the project may have moved on from since. */
  onSubmit: (next: ProjectDraft, began: ProjectDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const [began] = useState<ProjectDraft>(draft?.began ?? initial ?? { name: "", view: "tree" });
  const start = draft ?? began;
  const [name, setName] = useState(start.name);
  const [view, setView] = useState<ProjectView>(start.view);
  const [busy, setBusyState] = useState(false);
  const setBusy = (value: boolean) => { setBusyState(value); onBusy?.(value); };
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();
  const tooLong = [...trimmed].length > NAME_MAX_LENGTH;
  const id = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || tooLong || busy) return;
    setBusy(true);
    setError(null);
    try { await onSubmit({ name: trimmed, view }, began); }
    catch (caught) { setError(errorMessage(caught)); }
    finally { setBusy(false); }
  }

  const field = <GlassTextField className={inDialog ? "w-full" : "text-form-glass"} clearLabel="Clear project name" autoFocus id={id} value={name} placeholder={placeholder}
    maxLength={NAME_MAX_LENGTH * 2} onValueChange={(next) => { setName(next); onDraft?.({ name: next, view, began }); }} />;
  const opensIn = <div className="opens-in">
    <span aria-hidden="true">Opens in</span>
    <GlassTabs aria-label="Opens in" highlightClassName={GLASS_HIGHLIGHT} value={view} options={PROJECT_VIEW_OPTIONS}
      onValueChange={(next) => { if (!busy) { setView(next); onDraft?.({ name, view: next, began }); } }} />
  </div>;
  const save = <TintedButton tone="accent" type="submit" disabled={!trimmed || tooLong || busy}>{submitLabel}</TintedButton>;
  const cancel = <TintedButton tone="surface" className={inDialog ? DIALOG_CANCEL : undefined} type="button" disabled={busy} onClick={onCancel}>Cancel</TintedButton>;
  const problems = <>
    {tooLong ? <p className="error">Keep this to {NAME_MAX_LENGTH} characters or fewer.</p> : null}
    {error ? <p className="error" role="alert">{error}</p> : null}
  </>;

  if (inDialog) return <form className="task-form project-form" onSubmit={submit}>
    <div className="field"><label htmlFor={id}>{label}</label>{field}</div>
    {opensIn}
    {problems}
    <div className="form-actions">{cancel}{save}</div>
  </form>;
  return <form className="text-form project-text-form" onSubmit={submit}>
    <label htmlFor={id}>{label}</label>
    <div className="field-row">{field}</div>
    <div className="project-form-foot">{opensIn}<div className="project-form-buttons">{save}{cancel}</div></div>
    {problems}
  </form>;
}

/** Edits a project from its own page. */
function EditProjectDialog({ project, onClose, onSave }: { project: Project | null; onClose: () => void; onSave: (project: Project, next: ProjectDraft, began: ProjectDraft) => Promise<void> }) {
  const reduceTransparency = useReducedTransparency();
  const busy = useRef(false);
  // The pane sinks away over a moment; keep what it showed until it has gone.
  const last = useRef<Project | null>(null);
  if (project) last.current = project;
  const shown = project ?? last.current;
  return <GlassDialog open={Boolean(project)} onOpenChange={(next) => { if (!next && !busy.current) onClose(); }}>
    <GlassDialogContent {...(reduceTransparency ? OPAQUE_GLASS : {})} className="project-dialog" initialFocus="input:not(:disabled)">
      <GlassDialogTitle>Edit project</GlassDialogTitle>
      <div className="project-dialog-body">
        {shown ? <ProjectForm key={shown.id} inDialog label="Project name" submitLabel="Save" initial={{ name: shown.name, view: shown.starting_view ?? "tree" }}
          onBusy={(value) => { busy.current = value; }} onCancel={onClose} onSubmit={(next, began) => onSave(shown, next, began)} /> : null}
      </div>
    </GlassDialogContent>
  </GlassDialog>;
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
