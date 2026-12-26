import { useState, type ReactNode, type RefObject } from "react";
import { GlassTabs } from "@/components/liquid-glass";
import type { Placement, Project, ProjectView, Task } from "./api";
import { GLASS_HIGHLIGHT } from "./glassTheme";
import { PLANNER_START, ProjectPlanner, type PlannerShown } from "./ProjectPlanner";
import type { ProjectTasks } from "./Projects";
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
};
export type ProjectPageView = { id: ProjectView; label: string; render: (props: ProjectViewProps) => ReactNode };

/** The views built so far. The switcher appears once there are two. */
const VIEWS: readonly ProjectPageView[] = [
  { id: "tree", label: "Tree", render: (props) => <ProjectTree {...props} /> },
  { id: "planner", label: "Planner", render: (props) => <ProjectPlanner {...props} /> },
];

/** One project on a page of its own, in the view it is set to open in. */
export function ProjectPage({ project, entry, loading, locked, today, hasDraft, notices, addTaskRef, headingRef, views = VIEWS, placements, projects, tasksByProject, onBack, onAddTask, onToggle, onMove, onAddSubtask, onEditTask, onEditProject }: {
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
  onBack: () => void;
  onAddTask: (opener: HTMLElement | null) => void;
  onToggle: (task: Task, complete: boolean) => Promise<void>;
  onMove: ProjectTreeProps["onMove"];
  onAddSubtask: (parent: Task) => void;
  onEditTask: (task: Task) => void;
  onEditProject: () => void;
}) {
  // Read once: changing "Opens in" is for the next visit and does not move this one.
  const [viewId, setViewId] = useState<ProjectView>(project.starting_view ?? "tree");
  const [allProjects, setAllProjects] = useState(false);
  const [plannerShown, setPlannerShown] = useState(PLANNER_START);
  const view = views.find((item) => item.id === viewId) ?? views.find((item) => item.id === "tree") ?? views[0];

  return <>
    <div className="screen-head projects-head project-page-head">
      <div>
        <button type="button" className="project-back" onClick={onBack}><span className="visually-hidden">Back to </span>Projects</button>
        <h2 ref={headingRef} id="projects-heading" className="projects-title" tabIndex={-1}>{allProjects ? "All projects" : project.name}</h2>
      </div>
      <div className="head-controls">
        {views.length > 1 && !allProjects ? <GlassTabs aria-label="View" highlightClassName={GLASS_HIGHLIGHT} value={view.id} onValueChange={setViewId}
          options={views.map(({ id, label }) => ({ value: id, label }))} /> : null}
        <TintedButton ref={addTaskRef} tone="ink" aria-haspopup="dialog" disabled={!entry} onClick={(event) => onAddTask(event.currentTarget)}>
          {allProjects ? <span className="planner-scope-name" title={project.name}>{hasDraft ? "Continue task draft for" : "Add task to"} {project.name}</span> : hasDraft ? "Continue task draft" : "Add task"}</TintedButton>
      </div>
    </div>
    {notices}
    {entry ? view.render({ project, tasks: entry.tasks, progress: entry.progress, today, locked, loadFailed: !loading, onToggle, onMove, onAddSubtask, onEditTask, onEditProject, onAddTask, placements, projects, tasksByProject, allProjects, onAllProjects: setAllProjects, shown: plannerShown, onShown: setPlannerShown })
      : loading ? <section className="panel"><p className="muted">Loading…</p></section> : null}
  </>;
}
