import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass";
import { GlassDialog, GlassDialogContent, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { TITLE_MAX_LENGTH, type Project, type Task } from "./api";
import "./atelier-mindmap.css";
import { GLASS_SURFACE } from "./glassTheme";
import { createIdea, deleteIdea, editIdea, type Idea, type IdeaDetails, type ProjectIdeas } from "./ideasApi";
import { OPAQUE_GLASS, useReducedTransparency } from "./materialPreference";
import { AlertIcon, cardHeadingId, MindmapFinishPanel } from "./MindmapFinishPanel";
import { layoutMindmap, type Box, type MapIdea, type MapNode } from "./mindmapLayout";
import { errorMessage, formatEstimate, settleFocus } from "./Projects";
import { canMoveTo, hasValidParent, indexTasks, MAX_TASK_LEVELS, validParents, type TaskIndex } from "./projectTreeMoves";
import { RowMenu, useRowMenu } from "./RowMenu";
import { DIALOG_CANCEL } from "./TaskCaptureForm";
import { TintedButton } from "./TintedButton";
import { shortDate } from "./WeeklyPlanner";

/** The same marks, in the same turn, as the Tree gives main tasks. */
const MARKS = ["circle", "square", "diamond"] as const;
const markAt = (branch: number) => MARKS[branch % MARKS.length];

/** A press that moves less than this many pixels is a click. */
const DRAG_THRESHOLD = 6;
const UNDO_MS = 10_000;
const [ZOOM_MIN, ZOOM_MAX, ZOOM_STEP] = [0.4, 2, 0.1];
/** The new idea's node, before it is saved. */
const DRAFT = "new-idea";
const FIELD_HEIGHT = 66;
/** The menu that asked for a rename can take the focus once more as it closes. That is not leaving the field. */
const MENU_CLOSES_MS = 400;
/** What the zoom control and the saved line take at the bottom of the canvas. */
const FOOT_HEIGHT = 72;

/** Go up each time the page's buttons ask for something here. */
export type MindmapRequests = { add: number; finish: number };
export const NO_REQUESTS: MindmapRequests = { add: 0, finish: 0 };

export type ProjectMindmapProps = {
  project: Project;
  tasks: Task[];
  progress: { completed: number; total: number };
  today?: string;
  /** Another change is being saved, or the tasks could not be read. */
  locked: boolean;
  onMove: (task: Task, parentId: string | null, done: string) => Promise<string | null>;
  onAddSubtask: (parent: Task) => void;
  onEditTask: (task: Task) => void;
  onEditProject: () => void;
  ideas?: ProjectIdeas;
  /** Makes an idea a task, and resolves once the tasks have been read again. */
  onFinishIdea?: (idea: Idea, details: IdeaDetails) => Promise<void>;
  requests?: MindmapRequests;
  /** The last idea is a task now, so the other views are open again. */
  onIdeasDone?: () => void;
};

type Item = { id: string; parentId: string | null; title: string; detail: string; done: boolean; label: string; canMove: boolean; canHold: boolean };

/** A project as a map: the project in the middle, tasks around it, and ideas that are not tasks yet. */
export function ProjectMindmap({ project, tasks, progress, today, locked, onMove, onAddSubtask, onEditTask, onEditProject, ideas, onFinishIdea, requests = NO_REQUESTS, onIdeasDone }: ProjectMindmapProps) {
  const mapId = useId();
  const nodeId = (id: string) => `${mapId}-${id}`;
  const find = (id: string, inside: string) => document.getElementById(nodeId(id))?.querySelector<HTMLElement>(inside) ?? null;
  const menuButton = (id: string) => find(id, ".row-menu");
  const ideaButton = (id: string) => find(id, ".mindmap-idea-title");

  const list = useMemo(() => ideas?.list ?? [], [ideas?.list]);
  const index = useMemo(() => indexTasks(tasks), [tasks]);
  const items = useMemo(() => tasks.map((task) => describe(task, index, today)), [tasks, index, today]);

  const [draft, setDraft] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Idea | null>(null);
  const [choosing, setChoosing] = useState<Task | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [moved, setMoved] = useState<{ task: Task; previous: string | null } | null>(null);
  /** What the line at the bottom left says in place of "Ideas saved". */
  const [notice, setNotice] = useState<string | null>(null);
  const canMove = !locked && !saving;
  const finishing = panelOpen && list.length > 0;

  const mapIdeas = useMemo<MapIdea[]>(() => [
    ...list.map(({ id, title }) => (id === renaming ? { id, title: "", height: FIELD_HEIGHT } : { id, title })),
    ...(draft === null ? [] : [{ id: DRAFT, title: "", height: FIELD_HEIGHT }]),
  ], [list, renaming, draft]);
  const layout = useMemo(() => layoutMindmap({ title: project.name, items, ideas: mapIdeas, compact: finishing }), [project.name, items, mapIdeas, finishing]);

  // ---- Ideas
  const draftSaving = useRef(false);
  /** Add idea was pressed while the last one was still being saved. */
  const another = useRef(false);
  const answered = useRef(requests);
  function openFinish() {
    const first = list.find((idea) => idea.id === selectedId) ?? list[0];
    if (!first) return;
    setPanelOpen(true);
    setSelectedId(first.id);
    settleFocus(() => document.getElementById(cardHeadingId(first.id)));
  }
  useEffect(() => {
    const before = answered.current;
    answered.current = requests;
    if (requests.finish !== before.finish) openFinish();
    if (requests.add === before.add) return;
    if (draft === null) setDraft(requests.add);
    else if (draftSaving.current) another.current = true;
    else find(DRAFT, "input")?.focus();
  }); // Every render: it compares with the last request, so each is answered once.

  async function add(title: string) {
    draftSaving.current = true;
    setNotice("Saving…");
    try {
      const saved = await createIdea(project.id, title);
      ideas?.change((current) => [...current, saved]);
      setNotice(null);
      if (another.current) setDraft((current) => (current ?? 0) + 1); // A new key, so a new empty field.
      else {
        // Someone who has gone on to something else keeps their place.
        if (document.getElementById(nodeId(DRAFT))?.contains(document.activeElement)) settleFocus(() => ideaButton(saved.id));
        setDraft(null);
      }
    } catch (caught) { setNotice("Idea not saved"); throw caught; } finally { draftSaving.current = false; another.current = false; }
  }
  async function rename(idea: Idea, title: string) {
    if (title !== idea.title) {
      setNotice("Saving…");
      try { replace(await editIdea(idea.id, { title })); } catch (caught) { setNotice("Idea not saved"); throw caught; }
      setNotice(null);
    }
    stopRenaming(idea.id);
  }
  function stopRenaming(id: string) {
    if (document.getElementById(nodeId(id))?.contains(document.activeElement)) settleFocus(() => ideaButton(id));
    setRenaming(null);
    setNotice(null);
  }
  const replace = (saved: Idea) => ideas?.change((current) => current.map((idea) => (idea.id === saved.id ? saved : idea)));

  /** The idea that is next once one is gone, and takes its place as the selected one. */
  function leave(gone: Idea): Idea | null {
    const at = list.findIndex((idea) => idea.id === gone.id);
    const rest = list.filter((idea) => idea.id !== gone.id);
    const next = rest[Math.min(Math.max(at, 0), rest.length - 1)] ?? null;
    ideas?.change((current) => current.filter((idea) => idea.id !== gone.id));
    setSelectedId(next?.id ?? null);
    if (!next) setPanelOpen(false);
    return next;
  }
  async function remove(idea: Idea) {
    await deleteIdea(idea.id);
    const next = leave(idea);
    setDeleting(null);
    setNotice(`Deleted ${idea.title}`);
    settleFocus(() => (next ? ideaButton(next.id) : scroller.current));
  }
  async function saveDetails(idea: Idea, details: IdeaDetails) {
    replace(await editIdea(idea.id, details));
    setNotice("Details saved");
  }
  async function finish(idea: Idea, details: IdeaDetails) {
    await onFinishIdea?.(idea, details);
    const next = leave(idea);
    setNotice(next ? `${idea.title} is now a task` : `${idea.title} is now a task. Tree and Planner are open`);
    if (next) settleFocus(() => document.getElementById(cardHeadingId(next.id)));
    else onIdeasDone?.();
  }

  // ---- Moving a task
  async function move(task: Task, parentId: string | null, undoing = false) {
    if (!canMove) return;
    setSaving(true);
    setProblem(null);
    setMoved(null);
    try {
      const previous = await onMove(task, parentId, undoing ? `Moved ${task.title} back.` : "");
      if (!undoing) setMoved({ task, previous });
    } catch (caught) { setProblem(errorMessage(caught)); } finally { setSaving(false); }
  }
  function undo({ task, previous }: { task: Task; previous: string | null }) {
    settleFocus(() => menuButton(task.id)); // The Undo button that had the focus goes.
    const parent = previous ? index.byId.get(previous) : undefined;
    // As in the Tree: a subtask would take away the tick of a task that was ticked off by hand meanwhile.
    if (parent?.completed && !index.under.has(parent.id)) {
      setMoved(null);
      setProblem(`Can’t undo: ${parent.title} is now done.`);
    } else void move(task, previous, true);
  }
  const { drag, startDrag, cardRef } = useMapDrag((id, over) => canMoveTo(index, id, over === project.id ? null : over), (id, over) => {
    const task = index.byId.get(id);
    if (task) void move(task, over === project.id ? null : over);
  });

  // The nodes are memoised, so what they call must stay the same function while the tasks and state change.
  const latest = useRef<NodeActions | null>(null);
  const withTask = (id: string, act: (task: Task) => void) => { const task = index.byId.get(id); if (task) act(task); };
  const withIdea = (id: string, act: (idea: Idea) => void) => { const idea = list.find((item) => item.id === id); if (idea) act(idea); };
  const actions: NodeActions = {
    edit: (id) => (id === project.id ? onEditProject() : withTask(id, onEditTask)),
    addSubtask: (id) => withTask(id, onAddSubtask),
    chooseParent: (id) => withTask(id, setChoosing),
    startDrag,
    select: (id) => {
      setSelectedId(id);
      setPanelOpen(true);
      requestAnimationFrame(() => document.getElementById(cardHeadingId(id))?.closest("li")?.scrollIntoView?.({ block: "nearest", behavior: "instant" }));
    },
    startRename: setRenaming,
    askDelete: (id) => withIdea(id, setDeleting),
    saveTitle: async (id, title) => { if (id === DRAFT) await add(title); else { const idea = list.find((item) => item.id === id); if (idea) await rename(idea, title); } },
    cancelTitle: (id) => { if (id === DRAFT) { setDraft(null); setNotice(null); } else stopRenaming(id); },
  };
  useLayoutEffect(() => { latest.current = actions; });
  const act = useMemo<NodeActions>(() => ({
    edit: (id) => latest.current?.edit(id), addSubtask: (id) => latest.current?.addSubtask(id), chooseParent: (id) => latest.current?.chooseParent(id),
    startDrag: (event, id) => latest.current?.startDrag(event, id), select: (id) => latest.current?.select(id), startRename: (id) => latest.current?.startRename(id),
    askDelete: (id) => latest.current?.askDelete(id), saveTitle: async (id, title) => { await latest.current?.saveTitle(id, title); }, cancelTitle: (id) => latest.current?.cancelTitle(id),
  }), []);

  // ---- The canvas
  const scroller = useRef<HTMLDivElement | null>(null);
  const { zoom, zoomBy, resetZoom } = useZoom(scroller);
  const seen = useRef<{ root: Box; compact: boolean } | null>(null);
  // Starts with the project in the middle, and holds it still when something is added.
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const { root } = layout;
    const before = seen.current;
    seen.current = { root, compact: finishing };
    if (before && before.compact === finishing) {
      view.scrollLeft += (root.x - before.root.x) * zoom;
      view.scrollTop += (root.y - before.root.y) * zoom;
    } else {
      view.scrollLeft = (root.x + root.width / 2) * zoom - view.clientWidth / 2;
      view.scrollTop = (root.y + root.height / 2) * zoom - view.clientHeight / 2;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- useZoom moves the canvas when the zoom changes.
  }, [layout, finishing]);
  // The idea whose card is in use is always in view. Only the canvas scrolls, never the page.
  useLayoutEffect(() => {
    const [view, box] = [scroller.current, finishing && selectedId ? layout.ideas.get(selectedId) : undefined];
    if (!view || !box || !view.clientWidth) return;
    const room = 24;
    view.scrollLeft = Math.min(box.x * zoom - room, Math.max(view.scrollLeft, (box.x + box.width) * zoom + room - view.clientWidth));
    view.scrollTop = Math.min(box.y * zoom - room, Math.max(view.scrollTop, (box.y + box.height) * zoom + FOOT_HEIGHT - view.clientHeight));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Zooming must not jump back to the idea.
  }, [layout, finishing, selectedId]);

  const count = list.length;
  const dragged = drag ? index.byId.get(drag.id) : undefined;
  const dropWords = !drag ? null : drag.over === project.id ? "Make main task" : drag.over ? `Make subtask of ${index.byId.get(drag.over)?.title ?? ""}` : drag.refused ? "Can’t move here" : null;
  return <div className="project-mindmap" data-finishing={finishing || undefined}>
    {count > 0 ? <div className="mindmap-banner">
      <AlertIcon />
      <p>{count === 1 ? "1 idea needs" : `${count} ideas need`} details before Tree or Planner</p>
      <TintedButton tone="accent" onClick={openFinish}>Finish these first</TintedButton>
    </div> : null}
    {ideas?.error ? <div className="mindmap-banner" role="alert">
      <AlertIcon />
      <p>Ideas could not be read. {errorMessage(ideas.error)}</p>
      <TintedButton tone="surface" onClick={ideas.retry}>Try again</TintedButton>
    </div> : null}
    <div className="mindmap-split">
      <section className="panel mindmap-map" aria-label={`Mindmap of ${project.name}`} data-dragging={drag ? true : undefined}>
        {/* Focusable, so that the arrow keys scroll it. */}
        <div ref={scroller} className="mindmap-scroll" role="group" aria-label="Map" tabIndex={0} onPointerDown={startPan}>
          <div className="mindmap-world" style={{ width: layout.width * zoom, height: layout.height * zoom }}>
            <div className="mindmap-plane" style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}>
              <svg width={layout.width} height={layout.height} aria-hidden="true">{layout.lines.map((line) => <path key={line.id} data-mark={markAt(line.branch)} d={line.path} />)}</svg>
              <ProjectNode id={nodeId(project.id)} dropId={project.id} title={project.name} progress={progress} box={layout.root} dropping={drag?.over === project.id} act={act} />
              <ul aria-label={`Tasks in ${project.name}`}>{items.map((item) => {
                const node = layout.nodes.get(item.id);
                return node ? <TaskNode key={item.id} id={nodeId(item.id)} item={item} node={node} movable={canMove} dragged={drag?.id === item.id} dropping={drag?.over === item.id} refused={drag?.refused === item.id} act={act} /> : null;
              })}</ul>
              {mapIdeas.length ? <ul aria-label="Ideas">
                {list.map((idea) => <IdeaNode key={idea.id} id={nodeId(idea.id)} ideaId={idea.id} title={idea.title} box={layout.ideas.get(idea.id)!} editing={renaming === idea.id} selected={finishing && selectedId === idea.id} act={act} />)}
                {draft === null ? null : <IdeaNode key={`${DRAFT}-${draft}`} id={nodeId(DRAFT)} ideaId={DRAFT} title="" box={layout.ideas.get(DRAFT)!} editing selected={false} act={act} />}
              </ul> : null}
            </div>
          </div>
        </div>
        <div className="mindmap-foot">
          <p role="status">{notice || count > 0 ? <>{notice === "Idea not saved" ? <AlertIcon /> : notice === "Saving…" ? null : <CheckIcon />}{notice ?? "Ideas saved"}</> : null}</p>
          {problem ? <p className="error" role="alert">{problem}</p> : null}
        </div>
        <GlassButtonGroup aria-label="Zoom" className={`mindmap-zoom ${GLASS_SURFACE}`}>
          <GlassButtonGroupItem aria-label="Zoom out" title="Zoom out" disabled={zoom <= ZOOM_MIN} onClick={() => zoomBy(-ZOOM_STEP)}><span aria-hidden="true">−</span></GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label={`Zoom ${Math.round(zoom * 100)}%, go back to 100%`} title="Go back to 100%" onClick={resetZoom}>{Math.round(zoom * 100)}%</GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label="Zoom in" title="Zoom in" disabled={zoom >= ZOOM_MAX} onClick={() => zoomBy(ZOOM_STEP)}><span aria-hidden="true">+</span></GlassButtonGroupItem>
        </GlassButtonGroup>
      </section>
      {count > 0 ? <MindmapFinishPanel ideas={list} index={index} today={today} open={panelOpen} selectedId={selectedId} onSelect={setSelectedId}
        onClose={() => { setPanelOpen(false); const id = selectedId; settleFocus(() => (id ? ideaButton(id) : scroller.current)); }} onSave={saveDetails} onFinish={finish} /> : null}
    </div>
    <div className="tree-toast-region" role="status">
      {moved && index.byId.has(moved.task.id) ? <UndoToast key={`${moved.task.id}-${moved.previous}`} title={moved.task.title} disabled={!canMove} onUndo={() => undo(moved)} onExpire={() => setMoved(null)} /> : null}
    </div>
    <MoveDialog task={choosing} project={project} index={index} disabled={!canMove} finalFocus={menuButton} onClose={() => setChoosing(null)}
      onChoose={(task, parentId) => { setChoosing(null); void move(task, parentId); }} />
    <DeleteDialog idea={deleting} onClose={() => setDeleting(null)} onDelete={remove} finalFocus={menuButton} />
    {/* In the body, because the frosted panel would otherwise hold a fixed element inside itself. */}
    {dragged ? createPortal(<div ref={cardRef} className="tree-drag-card mindmap-drag-card" aria-hidden="true"><span>{dragged.title}</span>{dropWords ? <span className="mindmap-drop-words">{dropWords}</span> : null}</div>, document.body) : null}
  </div>;
}

/** What a task's node says and offers. */
function describe(task: Task, index: TaskIndex, today?: string): Item {
  const children = index.under.get(task.id) ?? [];
  const parent = task.parent_id ? index.byId.get(task.parent_id) : undefined;
  const detail = children.length ? `${children.filter((child) => child.completed).length} of ${children.length} done`
    : task.completed ? "Done"
      : [task.deadline ? shortDate(task.deadline, today) : null, task.estimate_minutes ? formatEstimate(task.estimate_minutes) : null].filter(Boolean).join(" · ");
  return {
    id: task.id, parentId: task.parent_id, title: task.title, detail, done: task.completed && children.length === 0,
    label: [task.title, parent ? `subtask of ${parent.title}` : "main task", detail].filter(Boolean).join(", "),
    canMove: task.parent_id !== null || hasValidParent(index, task.id),
    canHold: (index.level.get(task.id) ?? 1) < MAX_TASK_LEVELS,
  };
}

type NodeActions = {
  edit: (id: string) => void;
  addSubtask: (id: string) => void;
  chooseParent: (id: string) => void;
  startDrag: (event: ReactPointerEvent<HTMLElement>, id: string) => void;
  select: (id: string) => void;
  startRename: (id: string) => void;
  askDelete: (id: string) => void;
  saveTitle: (id: string, title: string) => Promise<void>;
  cancelTitle: (id: string) => void;
};

const placeOf = ({ x, y, width, height, lines }: Box) => ({ left: x, top: y, width, height, "--lines": lines }) as CSSProperties;

const ProjectNode = memo(function ProjectNode({ id, dropId, title, progress, box, dropping, act }: {
  id: string; dropId: string; title: string; progress: { completed: number; total: number }; box: Box; dropping: boolean; act: NodeActions;
}) {
  const menu = useRowMenu();
  const detail = progress.total ? `${progress.completed} of ${progress.total} done` : "No tasks yet";
  return <div id={id} className="mindmap-node" data-kind="project" data-map-drop={dropId} data-dropping={dropping || undefined} role="group" aria-label={`${title}, project, ${detail}`} style={placeOf(box)} onContextMenu={menu.onContextMenu}>
    <span className="mindmap-title" title={title}>{title}</span>
    <span className="mindmap-detail">{detail}</span>
    <RowMenu label={`More actions for ${title}`} items={[{ label: "Edit project", onSelect: () => act.edit(dropId) }]} open={menu.open} onOpenChange={menu.setOpen} />
  </div>;
});

const TaskNode = memo(function TaskNode({ id, item, node, movable, dragged, dropping, refused, act }: {
  id: string; item: Item; node: MapNode; movable: boolean; dragged: boolean; dropping: boolean; refused: boolean; act: NodeActions;
}) {
  const menu = useRowMenu();
  const canMove = movable && item.canMove;
  return <li>
    <div id={id} className="mindmap-node" data-kind={node.level === 1 ? "main" : "task"} data-mark={markAt(node.branch)} data-map-drop={item.id} role="group" aria-label={item.label} style={placeOf(node)}
      data-movable={canMove || undefined} data-dragged={dragged || undefined} data-dropping={dropping || undefined} data-refused={refused || undefined}
      onContextMenu={menu.onContextMenu} onPointerDown={canMove ? (event) => act.startDrag(event, item.id) : undefined}>
      <span className="mindmap-title" title={item.title}>{node.level === 1 ? <span className="tree-mark" data-mark={markAt(node.branch)} aria-hidden="true" /> : null}<span>{item.title}</span></span>
      {item.detail ? <span className="mindmap-detail">{item.done ? <CheckIcon /> : null}{item.detail}</span> : null}
      <RowMenu label={`More actions for ${item.title}`} open={menu.open} onOpenChange={menu.setOpen} items={[
        { label: "Edit", onSelect: () => act.edit(item.id) },
        ...(item.canHold ? [{ label: "Add subtask", onSelect: () => act.addSubtask(item.id) }] : []),
        ...(canMove ? [{ label: "Move to…", onSelect: () => act.chooseParent(item.id) }] : []),
      ]} />
    </div>
  </li>;
}, sameNode);

/** A new layout makes new boxes; most of them are where they were. */
function sameNode(before: { item: Item; node: MapNode } & Record<string, unknown>, after: { item: Item; node: MapNode } & Record<string, unknown>): boolean {
  return Object.keys(after).every((key) => {
    if (key !== "item" && key !== "node") return before[key] === after[key];
    const [old, now] = [before[key] as Record<string, unknown>, after[key] as Record<string, unknown>];
    return old === now || Object.keys(now).every((part) => old[part] === now[part]);
  });
}

const IdeaNode = memo(function IdeaNode({ id, ideaId, title, box, editing, selected, act }: {
  id: string; ideaId: string; title: string; box: Box; editing: boolean; selected: boolean; act: NodeActions;
}) {
  const menu = useRowMenu();
  if (editing) return <li><div id={id} className="mindmap-node" data-kind="idea" data-editing="" style={placeOf(box)}>
    <IdeaField initial={title} onSave={(next) => act.saveTitle(ideaId, next)} onCancel={() => act.cancelTitle(ideaId)} />
  </div></li>;
  return <li>
    <div id={id} className="mindmap-node" data-kind="idea" data-selected={selected || undefined} style={placeOf(box)} onContextMenu={menu.onContextMenu}>
      <button type="button" className="mindmap-idea-title" aria-pressed={selected} onClick={() => act.select(ideaId)}>
        <span className="mindmap-title" title={title}><span>{title}</span></span>
        <span className="visually-hidden">, </span>
        <span className="mindmap-detail"><AlertIcon />Needs details{selected ? <span aria-hidden="true"> · Selected</span> : null}</span>
      </button>
      <RowMenu label={`More actions for ${title}`} open={menu.open} onOpenChange={menu.setOpen} items={[
        { label: "Rename", onSelect: () => act.startRename(ideaId) },
        { label: "Delete", onSelect: () => act.askDelete(ideaId) },
      ]} />
    </div>
  </li>;
});

/** An idea's title being written. Enter or leaving it saves; Escape leaves a rename, or a new idea that is still empty. */
function IdeaField({ initial, onSave, onCancel }: { initial: string; onSave: (title: string) => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  /** Saved or left. Taking the field off the page blurs it, which must not save again. */
  const over = useRef(false);
  const opened = useRef(performance.now());
  const input = useRef<HTMLInputElement | null>(null);
  const errorId = useId();
  // After the menu that asked for a rename has closed and given its focus back.
  useEffect(() => { input.current?.focus(); settleFocus(() => input.current); }, []);

  function leave() { over.current = true; onCancel(); }
  async function save() {
    const next = title.trim();
    if (busy.current || over.current) return;
    if (!next) { leave(); return; }
    busy.current = true;
    setError(null);
    try { await onSave(next); over.current = true; } catch (caught) { setError(errorMessage(caught)); } finally { busy.current = false; }
  }
  function onKeyDown(event: ReactKeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") { event.preventDefault(); void save(); }
    if (event.key === "Escape" && (initial || !title.trim())) { event.stopPropagation(); leave(); }
  }
  return <>
    <input ref={input} type="text" aria-label={initial ? `Rename ${initial}` : "Idea"} placeholder="Write an idea" maxLength={TITLE_MAX_LENGTH} value={title}
      aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
      onChange={(event) => setTitle(event.target.value)} onKeyDown={onKeyDown}
      onBlur={() => { if (!error && !(title === initial && performance.now() - opened.current < MENU_CLOSES_MS)) void save(); }} />
    {error ? <div className="mindmap-field-error">
      <p id={errorId} className="error" role="alert">{error}</p>
      <button type="button" className="button-tertiary" onClick={() => void save()}>Try again</button>
    </div> : null}
  </>;
}

/** Drags the canvas by its background. A finger scrolls it already. */
function startPan(event: ReactPointerEvent<HTMLDivElement>) {
  const view = event.currentTarget;
  if (event.button !== 0 || event.pointerType === "touch" || (event.target as Element).closest(".mindmap-node")) return;
  const from = { x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };
  const onMove = (moved: PointerEvent) => {
    view.dataset.panning = "";
    view.scrollLeft = from.left - (moved.clientX - from.x);
    view.scrollTop = from.top - (moved.clientY - from.y);
  };
  const end = () => {
    delete view.dataset.panning;
    window.removeEventListener("pointermove", onMove);
    for (const type of ["pointerup", "pointercancel", "blur"]) window.removeEventListener(type, end);
  };
  window.addEventListener("pointermove", onMove);
  for (const type of ["pointerup", "pointercancel", "blur"]) window.addEventListener(type, end);
}

/** The canvas's zoom, from its buttons and from Ctrl or Cmd with the wheel. What is under the pointer, or in the middle, stays there. */
function useZoom(scroller: { current: HTMLDivElement | null }) {
  const [zoom, setZoom] = useState(1);
  const anchor = useRef<{ x: number; y: number } | null>(null);
  const shown = useRef(1);
  const set = (next: (current: number) => number) => setZoom((current) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(next(current) * 100) / 100)));
  useLayoutEffect(() => {
    const view = scroller.current;
    const by = zoom / shown.current;
    shown.current = zoom;
    if (!view || by === 1) return;
    const { x, y } = anchor.current ?? { x: view.clientWidth / 2, y: view.clientHeight / 2 };
    anchor.current = null;
    view.scrollLeft = (view.scrollLeft + x) * by - x;
    view.scrollTop = (view.scrollTop + y) * by - y;
  }, [zoom, scroller]);
  useEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault(); // Or the whole page zooms.
      const edge = view.getBoundingClientRect();
      anchor.current = { x: event.clientX - edge.left, y: event.clientY - edge.top };
      // One notch of a mouse wheel is about 100; a pinch sends many small steps.
      const change = Math.max(-0.2, Math.min(0.2, -event.deltaY * 0.01));
      set((current) => current * (1 + change));
    };
    view.addEventListener("wheel", onWheel, { passive: false }); // React's own wheel listener cannot prevent.
    return () => view.removeEventListener("wheel", onWheel);
  }, [scroller]);
  return { zoom, zoomBy: (step: number) => { anchor.current = null; set((current) => current + step); }, resetZoom: () => { anchor.current = null; set(() => 1); } };
}

/** Drags a node with the pointer, as the Tree drags a row. `over` is the node under it when a drop there is allowed, `refused` when it is not. */
function useMapDrag(allowed: (id: string, over: string) => boolean, onDrop: (id: string, over: string) => void) {
  const [drag, setDrag] = useState<{ id: string; over: string | null; refused: string | null } | null>(null);
  const card = useRef<HTMLDivElement | null>(null);
  const point = useRef({ x: 0, y: 0 });
  const stop = useRef<(() => void) | null>(null);
  const latest = useRef({ allowed, onDrop });
  useEffect(() => { latest.current = { allowed, onDrop }; });
  useEffect(() => () => stop.current?.(), []);
  const place = () => { if (card.current) card.current.style.translate = `${point.current.x + 12}px ${point.current.y + 12}px`; };
  const cardRef = (node: HTMLDivElement | null) => { card.current = node; place(); };

  function startDrag(event: ReactPointerEvent<HTMLElement>, id: string) {
    const pressed = event.target as Element;
    // A menu's events reach the node through React although the menu is elsewhere on the page.
    if (event.button !== 0 || event.ctrlKey || event.pointerType === "touch" || !event.currentTarget.contains(pressed) || pressed.closest("button")) return;
    stop.current?.();
    const map = event.currentTarget.closest(".mindmap-map");
    const from = { x: event.clientX, y: event.clientY };
    let dragging = false;
    const nodeUnder = ({ target }: Event): { over: string | null; refused: string | null } => {
      const node = target instanceof Element && map?.contains(target) ? target.closest<HTMLElement>("[data-map-drop]") : null;
      const under = node?.dataset.mapDrop ?? null;
      if (under && latest.current.allowed(id, under)) return { over: under, refused: null };
      return { over: null, refused: under === id ? null : under };
    };
    const onMove = (moved: PointerEvent) => {
      point.current = { x: moved.clientX, y: moved.clientY };
      if (!dragging && Math.hypot(moved.clientX - from.x, moved.clientY - from.y) < DRAG_THRESHOLD) return;
      dragging = true;
      place();
      const { over, refused } = nodeUnder(moved);
      setDrag((current) => (current?.id === id && current.over === over && current.refused === refused ? current : { id, over, refused }));
    };
    const onUp = (released: PointerEvent) => {
      const over = dragging ? nodeUnder(released).over : null;
      end();
      if (over) latest.current.onDrop(id, over);
    };
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      if (dragging) { key.preventDefault(); key.stopPropagation(); }
      end();
    };
    const end = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerover", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      window.removeEventListener("keydown", onKey, true);
      stop.current = null;
      setDrag(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerover", onMove); // Scrolling brings another node under a still pointer.
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
    window.addEventListener("keydown", onKey, true);
    stop.current = end;
  }
  return { drag, startDrag, cardRef };
}

/** Says what moved and offers to put it back. It waits while it is hovered or focused. */
function UndoToast({ title, disabled, onUndo, onExpire }: { title: string; disabled: boolean; onUndo: () => void; onExpire: () => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;
  const expire = useRef(onExpire);
  useEffect(() => { expire.current = onExpire; });
  useEffect(() => {
    if (held) return;
    const timeout = window.setTimeout(() => expire.current(), UNDO_MS);
    return () => window.clearTimeout(timeout);
  }, [held]);
  return <div className="tree-toast" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
    <span>Moved {title}.</span>
    <button type="button" className="button-tertiary" aria-disabled={disabled || undefined} onClick={() => { if (!disabled) onUndo(); }}><span className="icon icon-undo" aria-hidden="true" />Undo</button>
  </div>;
}

/** Everywhere a task fits: a main task, or under another task. Choosing one moves it. */
function MoveDialog({ task, project, index, disabled, finalFocus, onClose, onChoose }: {
  task: Task | null; project: Project; index: TaskIndex; disabled: boolean; finalFocus: (id: string) => HTMLElement | null; onClose: () => void; onChoose: (task: Task, parentId: string | null) => void;
}) {
  const reduceTransparency = useReducedTransparency();
  // The pane sinks away over a moment; keep what it showed until it has gone.
  const last = useRef<{ task: Task; parents: Task[] } | null>(null);
  if (task) last.current = { task, parents: validParents(index, task.id) };
  const shown = last.current;
  return <GlassDialog open={Boolean(task)} onOpenChange={(next) => { if (!next) onClose(); }}>
    <GlassDialogContent {...(reduceTransparency ? OPAQUE_GLASS : {})} className="project-dialog" finalFocus={() => (shown ? finalFocus(shown.task.id) : null)}>
      <GlassDialogTitle>Move “{shown?.task.title}” to</GlassDialogTitle>
      {shown ? <div className="project-dialog-body tree-parents">
        <ul aria-label="Places">
          {shown.task.parent_id ? <li><button type="button" disabled={disabled} onClick={() => onChoose(shown.task, null)}><span>Main task</span><span className="tree-parent-above"> in {project.name}</span></button></li> : null}
          {shown.parents.map((parent) => {
            const above = parent.parent_id ? index.byId.get(parent.parent_id) : undefined;
            return <li key={parent.id}><button type="button" disabled={disabled} onClick={() => onChoose(shown.task, parent.id)}>
              <span>Subtask of {parent.title}</span>{above ? <span className="tree-parent-above"> in {above.title}</span> : null}
            </button></li>;
          })}
        </ul>
        <TintedButton tone="surface" className={DIALOG_CANCEL} type="button" onClick={onClose}>Cancel</TintedButton>
      </div> : null}
    </GlassDialogContent>
  </GlassDialog>;
}

/** Deleting an idea cannot be undone, so it asks first. */
function DeleteDialog({ idea, onClose, onDelete, finalFocus }: { idea: Idea | null; onClose: () => void; onDelete: (idea: Idea) => Promise<void>; finalFocus: (id: string) => HTMLElement | null }) {
  const reduceTransparency = useReducedTransparency();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useRef<Idea | null>(null);
  if (idea) last.current = idea;
  const shown = last.current;
  async function confirm() {
    if (!shown || busy) return;
    setBusy(true);
    setError(null);
    try { await onDelete(shown); } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(false); }
  }
  return <GlassDialog open={Boolean(idea)} onOpenChange={(next) => { if (!next && !busy) { setError(null); onClose(); } }}>
    <GlassDialogContent {...(reduceTransparency ? OPAQUE_GLASS : {})} className="project-dialog" finalFocus={() => (shown ? finalFocus(shown.id) : null)}>
      <GlassDialogTitle>Delete “{shown?.title}”?</GlassDialogTitle>
      <div className="project-dialog-body mindmap-delete">
        <p>This idea will be deleted for good.</p>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div>
          <TintedButton tone="surface" type="button" onClick={() => { if (!busy) { setError(null); onClose(); } }}>Cancel</TintedButton>
          <TintedButton tone="accent" type="button" aria-disabled={busy || undefined} onClick={() => void confirm()}>{busy ? "Deleting…" : "Delete idea"}</TintedButton>
        </div>
      </div>
    </GlassDialogContent>
  </GlassDialog>;
}

const CheckIcon = () => <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m2.5 6.3 2.4 2.4 4.7-5.2" /></svg>;
