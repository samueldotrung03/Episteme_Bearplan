import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { GlassTabs } from "@/components/liquid-glass";
import type { Placement, Project, ProjectView, Task } from "./api";
import type { ClosedWeeks } from "./closedWeeksApi";
import { GLASS_HIGHLIGHT } from "./glassTheme";
import { PLANNER_START, ProjectPlanner, type PlannerShown } from "./ProjectPlanner";
import { AlertIcon } from "./MindmapFinishPanel";
import { NO_REQUESTS, ProjectMindmap, type ProjectMindmapProps } from "./ProjectMindmap";
import { errorMessage, settleFocus, type ProjectTasks } from "./Projects";
import { ProjectTree, type ProjectTreeProps } from "./ProjectTree";
import { TintedButton } from "./TintedButton";

export type ProjectViewProps = ProjectTreeProps & {
  /** The open plan's days. */
  placements?: Placement[];
  /** Every open project and its tasks, for a view that can show them together. */
  projects?: Project[];
  tasksByProject?: Record<string, ProjectTasks>;
  /** The view shows every open project, so the page is headed "All projects". */
  allProjects?: boolean;
  onAllProjects?: (all: boolean) => void;
  /** Planner's month, and Month or Year. */
  shown: PlannerShown;
  onShown: (shown: PlannerShown) => void;
  /** Whether Planner shows closed weeks' days too. */
  closedWeeks?: ClosedWeeks;
} & Pick<ProjectMindmapProps, "ideas" | "onFinishIdea" | "requests" | "onIdeasDone" | "onIdeaLeft">;
export type ProjectPageView = { id: ProjectView; label: string; render: (props: ProjectViewProps) => ReactNode };

/** The views built so far. The switcher appears once there are two. */
const VIEWS: readonly ProjectPageView[] = [
  { id: "tree", label: "Tree", render: (props) => <ProjectTree {...props} /> },
  { id: "planner", label: "Planner", render: (props) => <ProjectPlanner {...props} /> },
  { id: "mindmap", label: "Mindmap", render: (props) => <ProjectMindmap {...props} /> },
];
const LockIcon = () => <svg width="12" height="13" viewBox="0 0 12 13" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="1.5" y="5.5" width="9" height="6.5" rx="1.5" /><path d="M3.5 5.5V4a2.5 2.5 0 0 1 5 0v1.5" /></svg>;

/** One project on a page of its own, in the view it is set to open in. */
export function ProjectPage({ project, entry, loading, locked, today, hasDraft, notices, addTaskRef, headingRef, views = VIEWS, placements, projects, tasksByProject, closedWeeks, onBack, onAddTask, onToggle, onMove, onAddSubtask, onEditTask, onEditProject, ideas, onFinishIdea, ideasFirst = false }: {
  project: Project;
  entry: ProjectTasks | undefined;
  /** False once reading the tasks has failed. */
  loading: boolean;
  locked: boolean;
  today?: string;
  /** A new task for this project is still being written. */
  hasDraft: boolean;
  notices?: ReactNode;
  addTaskRef?: RefObject<HTMLButtonElement | null>;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  views?: readonly ProjectPageView[];
  placements?: Placement[];
  projects?: Project[];
  tasksByProject?: Record<string, ProjectTasks>;
  /** Held above this page, which starts afresh for each project. */
  closedWeeks?: ClosedWeeks;
  onBack: () => void;
  onAddTask: (opener: HTMLElement | null) => void;
  onToggle: (task: Task, complete: boolean) => Promise<void>;
  onMove: ProjectTreeProps["onMove"];
  onAddSubtask: (parent: Task) => void;
  onEditTask: (task: Task) => void;
  onEditProject: () => void;
  ideas?: ProjectMindmapProps["ideas"];
  onFinishIdea?: ProjectMindmapProps["onFinishIdea"];
  /** Opens in Mindmap with "Finish these first" open, because its ideas keep the project from being finished. Read once. */
  ideasFirst?: boolean;
}) {
  // Read once: changing "Opens in" is for the next visit and does not move this one.
  const [viewId, setViewId] = useState<ProjectView>(ideasFirst ? "mindmap" : project.starting_view ?? "tree");
  const [allProjects, setAllProjects] = useState(false);
  const [plannerShown, setPlannerShown] = useState(PLANNER_START);
  const [requests, setRequests] = useState(NO_REQUESTS);
  // Ideas are not tasks yet, so Tree and Planner would leave them out: they wait until every idea has its details.
  const waiting = Boolean(ideas?.list.length) && views.some((item) => item.id === "mindmap");
  if (waiting && viewId !== "mindmap") setViewId("mindmap");
  const view = views.find((item) => item.id === viewId) ?? views.find((item) => item.id === "tree") ?? views[0];

  const switcher = useRef<HTMLDivElement | null>(null);
  const lockReason = useId();
  /** The arrow keys choose as they move, and moving to a locked view should only say why it is locked. */
  const byArrow = useRef(false);
  // The kit's tabs take no "disabled" for one choice.
  useLayoutEffect(() => {
    switcher.current?.querySelectorAll("[role=radio]").forEach((radio, place) => {
      const locked = waiting && views[place]?.id !== "mindmap";
      if (locked) { radio.setAttribute("aria-disabled", "true"); radio.setAttribute("aria-describedby", lockReason); }
      else if (radio.getAttribute("aria-describedby") === lockReason) { radio.removeAttribute("aria-disabled"); radio.removeAttribute("aria-describedby"); }
    });
  });
  const ownAddRef = useRef<HTMLButtonElement | null>(null);
  const addRef = addTaskRef ?? ownAddRef;
  const addIdeaRef = useRef<HTMLButtonElement | null>(null);
  /** "Try again" was pressed. Stays set until the ideas have been read: an earlier press can still fail after a later one. */
  const retried = useRef(false);
  const ideasError = ideas?.error;
  // In the same step that removes the button: left on nothing even for a moment, the focus is sent to the heading by the page's opening.
  useLayoutEffect(() => {
    if (ideasError || !retried.current) return;
    retried.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    (switcher.current?.querySelector<HTMLElement>("[role=radio][aria-checked=true]") ?? headingRef?.current)?.focus();
  }, [ideasError, headingRef]);
  /** The last idea became a task, so the views are about to open. */
  const ideasDone = useRef(false);
  // In the same step that removes the idea's card. Someone who has gone on to something else keeps their place.
  useLayoutEffect(() => {
    if (waiting || !ideasDone.current) return;
    ideasDone.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    switcher.current?.querySelector<HTMLElement>("[role=radio]")?.focus();
  }, [waiting]);
  /** The panel is still to be opened: the ideas have not been read yet. */
  const panelDue = useRef(ideasFirst);
  /** The heading had the focus because the ideas could not be read. Once is enough: after that the focus is the user's. */
  const headed = useRef(false);
  const readyIdeas = entry && ideas && !ideas.loading ? ideas.list.length : 0;
  useEffect(() => {
    if (!panelDue.current) return;
    if (readyIdeas > 0) {
      panelDue.current = false;
      setRequests((current) => ({ ...current, finish: current.finish + 1 }));
    } else if (ideasError && !headed.current) { // Trying again still opens it.
      headed.current = true;
      settleFocus(() => (document.activeElement?.closest(".mindmap-banner") ? null : headingRef?.current ?? null));
    }
  }, [readyIdeas, ideasError, headingRef]);
  const retryIdeas = () => { retried.current = true; ideas?.retry(); };

  function choose(next: ProjectView) {
    if (!waiting || next === "mindmap") setViewId(next);
    else if (!byArrow.current) setRequests((current) => ({ ...current, finish: current.finish + 1 }));
  }

  return <>
    <div className="screen-head projects-head project-page-head">
      <div>
        <button type="button" className="project-back" onClick={onBack}><span className="visually-hidden">Back to </span>Projects</button>
        <h2 ref={headingRef} id="projects-heading" className="projects-title" tabIndex={-1}>{allProjects ? "All projects" : project.name}</h2>
      </div>
      <div className="head-controls">
        {/* First, so that the switcher and Add task stay where they are when it comes and goes. */}
        {view.id === "mindmap" ? <div className="head-add-idea"><TintedButton ref={addIdeaRef} tone="ink" disabled={!entry || !ideas || ideas.loading || Boolean(ideas.error)} onClick={() => {
          panelDue.current = false; // A first idea of their own should not open the panel.
          setRequests((current) => ({ ...current, add: current.add + 1 }));
        }}>Add idea</TintedButton></div> : null}
        {views.length > 1 && !allProjects ? <div ref={switcher} className="view-switcher" onKeyDownCapture={(event) => { byArrow.current = event.key.startsWith("Arrow"); }} onKeyUpCapture={() => { byArrow.current = false; }} onPointerDownCapture={() => { byArrow.current = false; }}>
          <GlassTabs aria-label="View" highlightClassName={GLASS_HIGHLIGHT} value={view.id} onValueChange={choose}
            options={views.map(({ id, label }) => ({ value: id, label, icon: waiting && id !== "mindmap" ? <LockIcon /> : undefined }))} />
          {waiting ? <span id={lockReason} role="tooltip" className="view-lock-reason">Opens when every idea has its details</span> : null}
        </div> : null}
        <TintedButton ref={addRef} tone={view.id === "mindmap" ? "surface" : "ink"} aria-haspopup="dialog" disabled={!entry} onClick={(event) => onAddTask(event.currentTarget)}>
          {allProjects ? <span className="planner-scope-name" title={project.name}>{hasDraft ? "Continue task draft for" : "Add task to"} {project.name}</span> : hasDraft ? "Continue task draft" : "Add task"}</TintedButton>
      </div>
    </div>
    {notices}
    {/* Without its ideas a project locks nothing, so that no one is stuck. The Mindmap has this message of its own. */}
    {ideas?.error && view.id !== "mindmap" && views.some((item) => item.id === "mindmap") ? <div className="mindmap-banner ideas-notice" role="alert">
      <AlertIcon />
      <p>Ideas in {project.name} could not be read, so some may be missing here. {errorMessage(ideas.error)}</p>
      <TintedButton tone="surface" onClick={retryIdeas}>Try again</TintedButton>
    </div> : null}
    {/* Until the ideas are read, it is not known which view opens. */}
    {entry && !ideas?.loading ? view.render({ project, tasks: entry.tasks, progress: entry.progress, today, locked, loadFailed: !loading, onToggle, onMove, onAddSubtask, onEditTask, onEditProject, onAddTask, placements, projects, tasksByProject, allProjects, onAllProjects: setAllProjects, shown: plannerShown, onShown: setPlannerShown, closedWeeks,
      ideas: ideas && { ...ideas, retry: retryIdeas }, onFinishIdea, requests, onIdeaLeft: () => settleFocus(() => addIdeaRef.current), onIdeasDone: () => { ideasDone.current = true; } })
      : loading ? <section className="panel"><p className="muted">Loading…</p></section> : null}
  </>;
}
