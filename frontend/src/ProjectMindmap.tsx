import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass";
import { GlassDialog, GlassDialogContent, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { TITLE_MAX_LENGTH, type Placement, type Project, type Task } from "./api";
import "./atelier-mindmap.css";
import { GLASS_SURFACE } from "./glassTheme";
import { createIdea, deleteIdea, editIdea, type Idea, type IdeaDetails, type ProjectIdeas } from "./ideasApi";
import { OPAQUE_GLASS, useReducedTransparency } from "./materialPreference";
import { AlertIcon, cardHeadingId, MindmapFinishPanel } from "./MindmapFinishPanel";
import { fitZoom, layoutMindmap, type Box, type MapIdea, type MapNode } from "./mindmapLayout";
import { errorMessage, formatEstimate, settleFocus } from "./Projects";
import { canMoveTo, hasValidParent, indexTasks, MAX_TASK_LEVELS, validParents, type TaskIndex } from "./projectTreeMoves";
import { MoveToast, UndoBlockedToast, useExpiry, useTreeDrag, useUndoTab } from "./ProjectTree";
import { RowMenu, useRowMenu } from "./RowMenu";
import { DIALOG_CANCEL } from "./TaskCaptureForm";
import { TintedButton } from "./TintedButton";
import { shortDate } from "./WeeklyPlanner";

/** The same marks, in the same turn, as the Tree gives main tasks. */
const MARKS = ["circle", "square", "diamond"] as const;
const markAt = (branch: number) => MARKS[branch % MARKS.length];

const [ZOOM_MIN, ZOOM_MAX, ZOOM_STEP] = [0.4, 2, 0.1];
/** The new idea's node, before it is saved. */
const DRAFT = "new-idea";
const FIELD_HEIGHT = 66;
/** The menu that asked for a rename can take the focus once more as it closes. That is not leaving the field. */
const MENU_CLOSES_MS = 400;
const NOT_SAVED = "Idea not saved";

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
  onAddTask: (opener: HTMLElement | null) => void;
  onAddSubtask: (parent: Task) => void;
  onEditTask: (task: Task) => void;
  onEditProject: () => void;
  /** The open plan's days. A task that is planned itself takes no subtasks. */
  placements?: Placement[];
  ideas?: ProjectIdeas;
  /** Makes an idea a task, and resolves once the tasks have been read again. */
  onFinishIdea?: (idea: Idea, details: IdeaDetails) => Promise<void>;
  requests?: MindmapRequests;
  /** The last idea is a task now, so the other views are open again. */
  onIdeasDone?: () => void;
  /** A new idea was left empty and its field, which had the focus, is gone. */
  onIdeaLeft?: () => void;
};

type Item = { id: string; parentId: string | null; title: string; detail: string; done: boolean; label: string; canMove: boolean; canHold: boolean; /** Its box has the "+". */ canAdd: boolean };

/** A project as a map: the project in the middle, tasks around it, and ideas that are not tasks yet. */
export function ProjectMindmap({ project, tasks, progress, today, locked, onMove, onAddTask, onAddSubtask, onEditTask, onEditProject, placements, ideas, onFinishIdea, requests = NO_REQUESTS, onIdeasDone, onIdeaLeft }: ProjectMindmapProps) {
  const mapId = useId();
  const nodeId = (id: string) => `${mapId}-${id}`;
  const find = (id: string, inside: string) => document.getElementById(nodeId(id))?.querySelector<HTMLElement>(inside) ?? null;
  const menuButton = (id: string) => find(id, ".row-menu");
  const ideaButton = (id: string) => find(id, ".mindmap-idea-title");

  const list = useMemo(() => ideas?.list ?? [], [ideas?.list]);
  /** The ideas as they are now. An answer that took a while must not go by the list from when it was asked for. */
  const listNow = useRef<readonly Idea[]>(list);
  useLayoutEffect(() => { listNow.current = list; }, [list]);
  const change: ProjectIdeas["change"] = (update) => {
    listNow.current = update(listNow.current); // Two answers can come before the next render.
    ideas?.change(update);
  };
  const index = useMemo(() => indexTasks(tasks), [tasks]);
  const planned = useMemo(() => new Set(placements?.map((placement) => placement.task_id)), [placements]);
  const items = useMemo(() => tasks.map((task) => describe(task, index, planned, today)), [tasks, index, planned, today]);

  const [draft, setDraft] = useState<number | null>(null);
  /** More than one, because a title that is still being saved, or was not saved, keeps its field. */
  const [renaming, setRenaming] = useState<readonly string[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Idea | null>(null);
  const [choosing, setChoosing] = useState<Task | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [moved, setMoved] = useState<{ task: Task; previous: string | null } | null>(null);
  /** The task an Undo could not go back under, because it was ticked off since. */
  const [undoBlocked, setUndoBlocked] = useState<string | null>(null);
  /** What the line at the bottom left says in place of "Ideas saved". */
  const [notice, setNotice] = useState<string | null>(null);
  const canMove = !locked && !saving;
  const finishing = panelOpen && list.length > 0;

  const mapIdeas = useMemo<MapIdea[]>(() => [
    ...list.map(({ id, title }) => (renaming.includes(id) ? { id, title: "", height: FIELD_HEIGHT } : { id, title })),
    ...(draft === null ? [] : [{ id: DRAFT, title: "", height: FIELD_HEIGHT }]),
  ], [list, renaming, draft]);
  const layout = useMemo(() => layoutMindmap({ title: project.name, items, ideas: mapIdeas }), [project.name, items, mapIdeas]);

  // ---- Ideas
  const draftSaving = useRef(false);
  /** Add idea was pressed while the last one was still being saved. */
  const another = useRef(false);
  const answered = useRef(requests);
  /** The fields whose title could not be saved. */
  const unsaved = useRef(new Set<string>());
  function settle(id: string) {
    unsaved.current.delete(id);
    setNotice(unsaved.current.size ? NOT_SAVED : null);
  }
  function fail(id: string) {
    unsaved.current.add(id);
    setNotice(NOT_SAVED);
  }
  /** The idea whose card is to take the focus. A new object each time, so the same card can be asked for again. */
  const [cardDue, setCardDue] = useState<{ id: string } | null>(null);
  const goToCard = (id: string) => setCardDue({ id });
  /** Where in the panel the focus was last, since a card was last asked for. */
  const heldInPanel = useRef<HTMLElement | null>(null);
  // In the same step that opens the panel or removes the finished card, so the focus is never left on nothing.
  // Each look, now, at the next frame and later, leaves a place in the panel or a title being written alone, or what is typed there would be lost.
  useLayoutEffect(() => {
    if (!cardDue) return;
    const place = () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && (active.closest(".mindmap-side") || (active.matches("input") && scroller.current?.contains(active)))) return active;
      // The page's opening can take the focus to its heading in the same frame: it goes back to where it was.
      return heldInPanel.current?.isConnected ? heldInPanel.current : document.getElementById(cardHeadingId(cardDue.id));
    };
    heldInPanel.current = null;
    const first = place();
    if (first !== document.activeElement) first?.focus();
    if (first?.closest(".mindmap-side")) heldInPanel.current = first;
    settleFocus(place);
  }, [cardDue]);
  function openFinish() {
    const first = list.find((idea) => idea.id === selectedId) ?? list[0];
    if (!first) return;
    setPanelOpen(true);
    setSelectedId(first.id);
    goToCard(first.id);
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
      change((current) => [...current, saved]);
      settle(DRAFT);
      if (another.current) setDraft((current) => (current ?? 0) + 1); // A new key, so a new empty field.
      else {
        // Someone who has gone on to something else keeps their place.
        if (document.getElementById(nodeId(DRAFT))?.contains(document.activeElement)) settleFocus(() => ideaButton(saved.id));
        setDraft(null);
      }
    } catch (caught) { fail(DRAFT); throw caught; } finally { draftSaving.current = false; another.current = false; }
  }
  async function rename(idea: Idea, title: string) {
    if (title !== idea.title) {
      setNotice("Saving…");
      try { replace(await editIdea(idea.id, { title })); } catch (caught) { fail(idea.id); throw caught; }
    }
    stopRenaming(idea.id);
  }
  /** Closes this idea's field only: another may be open by now. */
  function stopRenaming(id: string, refocus = false) {
    if (refocus || document.getElementById(nodeId(id))?.contains(document.activeElement)) settleFocus(() => ideaButton(id));
    setRenaming((current) => current.filter((each) => each !== id));
    settle(id);
  }
  function cancelTitle(id: string, refocus: boolean) {
    if (id !== DRAFT) { stopRenaming(id, refocus); return; }
    setDraft(null);
    settle(DRAFT);
    if (refocus) onIdeaLeft?.();
  }
  const replace = (saved: Idea) => change((current) => current.map((idea) => (idea.id === saved.id ? saved : idea)));

  /** The idea that is next once one is gone, and takes its place as the selected one. */
  function leave(gone: Idea): Idea | null {
    const at = listNow.current.findIndex((idea) => idea.id === gone.id);
    const rest = listNow.current.filter((idea) => idea.id !== gone.id);
    const next = rest[Math.min(Math.max(at, 0), rest.length - 1)] ?? null;
    change((current) => current.filter((idea) => idea.id !== gone.id));
    unsaved.current.delete(gone.id);
    setSelectedId(next?.id ?? null);
    if (!next) setPanelOpen(false);
    return next;
  }
  /** The focus is on nothing, or on what goes from the page with this idea. Anywhere else, someone has gone on to something else and keeps their place. */
  function focusGoesWith(idea: Idea, last: boolean): boolean {
    const active = document.activeElement;
    if (!active || active === document.body) return true;
    if (last && active.closest(".mindmap-side, .mindmap-count")) return true;
    return [document.getElementById(cardHeadingId(idea.id))?.closest("li"), document.getElementById(nodeId(idea.id))].some((part) => part?.contains(active));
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
    // A new idea that is being written or saved locks the views again, so they are not said to be open.
    const writing = document.getElementById(nodeId(DRAFT));
    const done = !next && !writing;
    setNotice(done ? `${idea.title} is now a task. Tree and Planner are open` : `${idea.title} is now a task`);
    if (done) { onIdeasDone?.(); return; } // The page looks at the focus itself, once the card is gone.
    if (!focusGoesWith(idea, !next)) return;
    if (next) goToCard(next.id);
    else settleFocus(() => find(DRAFT, "input"));
  }

  // ---- Moving a task
  async function move(task: Task, parentId: string | null, undoing = false) {
    if (!canMove) return;
    setSaving(true);
    setProblem(null);
    setUndoBlocked(null);
    try {
      const previous = await onMove(task, parentId, undoing ? `Moved ${task.title} back.` : "");
      // The Undo button goes once the task is back. Someone who has gone on to something else keeps their place.
      if (undoing && document.activeElement === undoRef.current) settleFocus(() => menuButton(task.id));
      setMoved(undoing ? null : { task, previous });
    } catch (caught) { setProblem(errorMessage(caught)); } finally { setSaving(false); }
  }
  function undo({ task, previous }: { task: Task; previous: string | null }) {
    const parent = previous ? index.byId.get(previous) : undefined;
    // As in the Tree: a subtask would take away the tick of a task that was ticked off by hand meanwhile.
    if (parent?.completed && !index.under.has(parent.id)) {
      setMoved(null);
      setUndoBlocked(parent.title);
      settleFocus(() => menuButton(task.id)); // The Undo button that had the focus is gone.
    } else void move(task, previous, true);
  }
  const map = useRef<HTMLElement | null>(null);
  const { undoRef, tabToUndo, tabFromUndo, leaveUndo } = useUndoTab(map, () => (moved ? menuButton(moved.task.id) : null));
  const toast = moved && index.byId.has(moved.task.id) ? moved : null;
  const { drag, startDrag, cardRef } = useTreeDrag((id, over) => canMoveTo(index, id, over === project.id ? null : over), (id, over) => {
    const task = index.byId.get(id);
    if (task) void move(task, over === project.id ? null : over);
  }, ".mindmap-map");
  const dragCard = useRef<HTMLDivElement | null>(null);
  const holdCard = (card: HTMLDivElement | null) => { dragCard.current = card; cardRef(card); };
  const draggedId = drag?.id;
  useLayoutEffect(() => { keepInWindow(dragCard.current); }); // Every render: its words, and so its size, change with the box under it.
  useEffect(() => {
    if (!draggedId) return;
    const onMove = () => keepInWindow(dragCard.current);
    const types = ["pointermove", "pointerover"]; // After useTreeDrag's own listeners, which put the card at the pointer.
    for (const type of types) window.addEventListener(type, onMove);
    return () => { for (const type of types) window.removeEventListener(type, onMove); };
  }, [draggedId]);

  // The nodes are memoised, so what they call must stay the same function while the tasks and state change.
  const latest = useRef<NodeActions | null>(null);
  const withTask = (id: string, act: (task: Task) => void) => { const task = index.byId.get(id); if (task) act(task); };
  const withIdea = (id: string, act: (idea: Idea) => void) => { const idea = list.find((item) => item.id === id); if (idea) act(idea); };
  const actions: NodeActions = {
    edit: (id) => (id === project.id ? onEditProject() : withTask(id, onEditTask)),
    addTask: onAddTask,
    addSubtask: (id) => withTask(id, onAddSubtask),
    chooseParent: (id) => withTask(id, setChoosing),
    startDrag: (event, id) => { if (event.pointerType !== "touch") startDrag(event, id); }, // A finger scrolls the canvas.
    select: (id) => {
      setSelectedId(id);
      setPanelOpen(true);
      requestAnimationFrame(() => document.getElementById(cardHeadingId(id))?.closest("li")?.scrollIntoView?.({ block: "nearest", behavior: "instant" }));
    },
    startRename: (id) => setRenaming((current) => (current.includes(id) ? current : [...current, id])),
    askDelete: (id) => withIdea(id, setDeleting),
    saveTitle: async (id, title) => { if (id === DRAFT) await add(title); else { const idea = list.find((item) => item.id === id); if (idea) await rename(idea, title); } },
    cancelTitle,
  };
  useLayoutEffect(() => { latest.current = actions; });
  const act = useMemo<NodeActions>(() => ({
    edit: (id) => latest.current?.edit(id), addTask: (opener) => latest.current?.addTask(opener), addSubtask: (id) => latest.current?.addSubtask(id), chooseParent: (id) => latest.current?.chooseParent(id),
    startDrag: (event, id) => latest.current?.startDrag(event, id), select: (id) => latest.current?.select(id), startRename: (id) => latest.current?.startRename(id),
    askDelete: (id) => latest.current?.askDelete(id), saveTitle: async (id, title) => { await latest.current?.saveTitle(id, title); }, cancelTitle: (id, refocus) => latest.current?.cancelTitle(id, refocus),
  }), []);

  // ---- The canvas
  const scroller = useRef<HTMLDivElement | null>(null);
  const { zoom, zoomBy, zoomTo } = useZoom(scroller);
  const seen = useRef<{ root: Box; panel: boolean } | null>(null);
  /** The zoom that was asked for to fit the map, until it is on screen. */
  const fitting = useRef<number | null>(null);
  /** Puts the project in the middle, to start from there when the map is larger than the canvas. A map that fits is in the middle by itself. */
  function centre(view: HTMLElement) {
    const { root } = layout;
    view.scrollLeft = (root.x + root.width / 2) * zoom - view.clientWidth / 2;
    view.scrollTop = (root.y + root.height / 2) * zoom - view.clientHeight / 2;
  }
  /** The idea whose card is in use is always in view. Only the canvas scrolls, never the page. */
  function showSelected(view: HTMLElement) {
    const box = finishing && selectedId ? layout.ideas.get(selectedId) : undefined;
    if (!box || !view.clientWidth) return;
    const room = 24;
    view.scrollLeft = Math.min(box.x * zoom - room, Math.max(view.scrollLeft, (box.x + box.width) * zoom + room - view.clientWidth));
    view.scrollTop = Math.min(box.y * zoom - room, Math.max(view.scrollTop, (box.y + box.height) * zoom + room - (view.clientHeight - footOf(view))));
  }
  // After useZoom has moved the canvas for the new zoom.
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view || fitting.current !== zoom) return;
    fitting.current = null;
    centre(view);
    showSelected(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only the zoom that was asked for is waited for.
  }, [zoom]);
  // The whole map is fitted when it opens and when the panel comes or goes. After that the zoom is the user's, and the project is held still when something is added.
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const { root } = layout;
    const before = seen.current;
    seen.current = { root, panel: finishing };
    if (before && before.panel === finishing) {
      view.scrollLeft += (root.x - before.root.x) * zoom;
      view.scrollTop += (root.y - before.root.y) * zoom;
    } else {
      // Its outer size, because scrollbars go once everything fits.
      const fit = fitZoom(layout, { width: view.offsetWidth, height: view.offsetHeight - footOf(view) });
      if (fit === zoom) centre(view);
      else { fitting.current = fit; zoomTo(fit); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- useZoom moves the canvas when the zoom changes.
  }, [layout, finishing]);
  useLayoutEffect(() => {
    if (scroller.current && fitting.current === null) showSelected(scroller.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Zooming must not jump back to the idea.
  }, [layout, finishing, selectedId]);

  const count = list.length;
  const dragged = drag ? index.byId.get(drag.id) : undefined;
  const dropWords = !drag ? null : drag.over === project.id ? "Make main task" : drag.over ? `Make subtask of ${index.byId.get(drag.over)?.title ?? ""}` : drag.refused ? "Can’t move here" : null;
  return <div className="project-mindmap" data-finishing={finishing || undefined}>
    {count > 0 ? <div className="mindmap-banner mindmap-count">
      <AlertIcon />
      <p>{count === 1 ? "1 idea needs" : `${count} ideas need`} details before Tree or Planner</p>
      <TintedButton tone="accent" className="mindmap-steady" onClick={openFinish}>Finish these first</TintedButton>
    </div> : null}
    {ideas?.error ? <div className="mindmap-banner" role="alert">
      <AlertIcon />
      <p>Ideas could not be read. {errorMessage(ideas.error)}</p>
      <TintedButton tone="surface" onClick={ideas.retry}>Try again</TintedButton>
    </div> : null}
    <div className="mindmap-split" onFocusCapture={({ target }) => { if (target.closest(".mindmap-side")) heldInPanel.current = target as HTMLElement; }}>
      <section ref={map} className="panel mindmap-map" aria-label={`Mindmap of ${project.name}`} data-dragging={drag ? true : undefined} onKeyDown={tabToUndo}>
        {/* Focusable, so that the arrow keys scroll it. */}
        <div ref={scroller} className="mindmap-scroll" role="group" aria-label="Map" tabIndex={0} onPointerDown={startPan}>
          <div className="mindmap-world" style={{ width: layout.width * zoom, height: layout.height * zoom }}>
            <div className="mindmap-plane" style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}>
              <svg width={layout.width} height={layout.height} aria-hidden="true">{layout.lines.map((line) => <path key={line.id} data-mark={markAt(line.branch)} d={line.path} />)}</svg>
              <ProjectNode id={nodeId(project.id)} dropId={project.id} title={project.name} progress={progress} box={layout.root} locked={!canMove} dropping={drag?.over === project.id} refused={drag?.refused === project.id} act={act} />
              <ul aria-label={`Tasks in ${project.name}`}>{items.map((item) => {
                const node = layout.nodes.get(item.id);
                return node ? <TaskNode key={item.id} id={nodeId(item.id)} item={item} node={node} movable={canMove} dragged={drag?.id === item.id} dropping={drag?.over === item.id} refused={drag?.refused === item.id} act={act} /> : null;
              })}</ul>
              {mapIdeas.length ? <ul aria-label="Ideas">
                {list.map((idea) => <IdeaNode key={idea.id} id={nodeId(idea.id)} ideaId={idea.id} title={idea.title} box={layout.ideas.get(idea.id)!} editing={renaming.includes(idea.id)} selected={finishing && selectedId === idea.id} act={act} />)}
                {draft === null ? null : <IdeaNode key={`${DRAFT}-${draft}`} id={nodeId(DRAFT)} ideaId={DRAFT} title="" box={layout.ideas.get(DRAFT)!} editing selected={false} act={act} />}
              </ul> : null}
            </div>
          </div>
        </div>
        <div className="mindmap-foot">
          <p role="status">{notice || count > 0 ? <>{notice === NOT_SAVED ? <AlertIcon /> : notice === "Saving…" ? null : <CheckIcon />}{notice ?? "Ideas saved"}</> : null}</p>
          {problem ? <MoveProblem message={problem} onExpire={() => setProblem(null)} /> : null}
        </div>
        <GlassButtonGroup aria-label="Zoom" className={`mindmap-zoom ${GLASS_SURFACE}`}>
          <GlassButtonGroupItem aria-label="Zoom out" title="Zoom out" disabled={zoom <= ZOOM_MIN} onClick={() => zoomBy(-ZOOM_STEP)}><span aria-hidden="true">−</span></GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label={`Zoom ${Math.round(zoom * 100)}%, go back to 100%`} title="Go back to 100%" onClick={() => zoomTo(1)}>{`${Math.round(zoom * 100)}%`}</GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label="Zoom in" title="Zoom in" disabled={zoom >= ZOOM_MAX} onClick={() => zoomBy(ZOOM_STEP)}><span aria-hidden="true">+</span></GlassButtonGroupItem>
        </GlassButtonGroup>
      </section>
      {count > 0 ? <MindmapFinishPanel ideas={list} index={index} today={today} open={panelOpen} selectedId={selectedId} onSelect={setSelectedId}
        onClose={() => { setPanelOpen(false); const id = selectedId; settleFocus(() => (id ? ideaButton(id) : scroller.current)); }} onSave={saveDetails} onFinish={finish} /> : null}
    </div>
    <div className="tree-toast-region" role="status">
      {toast ? <MoveToast key={`${toast.task.id}-${toast.previous}-${toast.task.revision}`} title={toast.task.title} disabled={!canMove} undoRef={undoRef}
        onUndo={() => undo(toast)} onExpire={() => setMoved(null)} onKeyDown={tabFromUndo} onLeave={leaveUndo} />
        : undoBlocked !== null ? <UndoBlockedToast title={undoBlocked} onExpire={() => setUndoBlocked(null)} /> : null}
    </div>
    <MoveDialog task={choosing} project={project} index={index} disabled={!canMove} finalFocus={menuButton} onClose={() => setChoosing(null)}
      onChoose={(task, parentId) => { setChoosing(null); void move(task, parentId); }} />
    <DeleteDialog idea={deleting} onClose={() => setDeleting(null)} onDelete={remove} finalFocus={menuButton} />
    {/* In the body, because the frosted panel would otherwise hold a fixed element inside itself. */}
    {dragged ? createPortal(<div ref={holdCard} className="tree-drag-card mindmap-drag-card" aria-hidden="true"><span>{dragged.title}</span>{dropWords ? <span className="mindmap-drop-words">{dropWords}</span> : null}</div>, document.body) : null}
  </div>;
}

/** What a task's node says and offers. */
function describe(task: Task, index: TaskIndex, planned: ReadonlySet<string>, today?: string): Item {
  const children = index.under.get(task.id) ?? [];
  const parent = task.parent_id ? index.byId.get(task.parent_id) : undefined;
  const canHold = (index.level.get(task.id) ?? 1) < MAX_TASK_LEVELS;
  const detail = children.length ? `${children.filter((child) => child.completed).length} of ${children.length} done`
    : task.completed ? "Done"
      : [task.deadline ? shortDate(task.deadline, today) : null, task.estimate_minutes ? formatEstimate(task.estimate_minutes) : null].filter(Boolean).join(" · ");
  return {
    id: task.id, parentId: task.parent_id, title: task.title, detail, done: task.completed && children.length === 0,
    label: [task.title, parent ? `subtask of ${parent.title}` : "main task", detail].filter(Boolean).join(", "),
    canMove: task.parent_id !== null || hasValidParent(index, task.id),
    canHold, canAdd: canHold && !task.completed && !planned.has(task.id),
  };
}

type NodeActions = {
  edit: (id: string) => void;
  addTask: (opener: HTMLElement | null) => void;
  addSubtask: (id: string) => void;
  chooseParent: (id: string) => void;
  startDrag: (event: ReactPointerEvent<HTMLElement>, id: string) => void;
  select: (id: string) => void;
  startRename: (id: string) => void;
  askDelete: (id: string) => void;
  saveTitle: (id: string, title: string) => Promise<void>;
  cancelTitle: (id: string, refocus: boolean) => void;
};

const placeOf = ({ x, y, width, height, lines }: Box) => ({ left: x, top: y, width, height, "--lines": lines }) as CSSProperties;

/** The "+" on the edge of a box. Not `disabled` while the page is locked, which would drop the focus it has. */
function AddButton({ label, side, locked, onAdd }: { label: string; side: "left" | "right" | "bottom"; locked: boolean; onAdd: (opener: HTMLElement) => void }) {
  return <button type="button" className="mindmap-add" data-side={side} aria-label={label} title={label} aria-haspopup="dialog" aria-disabled={locked || undefined}
    onPointerDown={(event) => event.stopPropagation() /* Or the box under it is dragged. */} onClick={(event) => { if (!locked) onAdd(event.currentTarget); }}>
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9" /></svg>
  </button>;
}

const ProjectNode = memo(function ProjectNode({ id, dropId, title, progress, box, locked, dropping, refused, act }: {
  id: string; dropId: string; title: string; progress: { completed: number; total: number }; box: Box; locked: boolean; dropping: boolean; refused: boolean; act: NodeActions;
}) {
  const menu = useRowMenu();
  const detail = progress.total ? `${progress.completed} of ${progress.total} done` : "No tasks yet";
  return <div id={id} className="mindmap-node" data-kind="project" data-drop-id={dropId} data-dropping={dropping || undefined} data-refused={refused || undefined} role="group" aria-label={`${title}, project, ${detail}`} style={placeOf(box)} onContextMenu={menu.onContextMenu}>
    <span className="mindmap-title" title={title}>{title}</span>
    <span className="mindmap-detail">{detail}</span>
    <RowMenu label={`More actions for ${title}`} items={[{ label: "Edit project", onSelect: () => act.edit(dropId) }]} open={menu.open} onOpenChange={menu.setOpen} />
    <AddButton label={`Add a task to ${title}`} side="bottom" locked={locked} onAdd={act.addTask} />
  </div>;
});

const TaskNode = memo(function TaskNode({ id, item, node, movable, dragged, dropping, refused, act }: {
  id: string; item: Item; node: MapNode; movable: boolean; dragged: boolean; dropping: boolean; refused: boolean; act: NodeActions;
}) {
  const menu = useRowMenu();
  const canMove = movable && item.canMove;
  return <li>
    <div id={id} className="mindmap-node" data-kind={node.level === 1 ? "main" : "task"} data-mark={markAt(node.branch)} data-drop-id={item.id} role="group" aria-label={item.label} style={placeOf(node)}
      data-movable={canMove || undefined} data-dragged={dragged || undefined} data-dropping={dropping || undefined} data-refused={refused || undefined}
      onContextMenu={menu.onContextMenu} onPointerDown={canMove ? (event) => act.startDrag(event, item.id) : undefined}>
      <span className="mindmap-title" title={item.title}>{node.level === 1 ? <span className="tree-mark" data-mark={markAt(node.branch)} aria-hidden="true" /> : null}<span>{item.title}</span></span>
      {item.detail ? <span className="mindmap-detail">{item.done ? <CheckIcon /> : null}{item.detail}</span> : null}
      <RowMenu label={`More actions for ${item.title}`} open={menu.open} onOpenChange={menu.setOpen} items={[
        { label: "Edit", onSelect: () => act.edit(item.id) },
        ...(item.canHold ? [{ label: "Add subtask", onSelect: () => act.addSubtask(item.id) }] : []),
        ...(canMove ? [{ label: "Move to…", onSelect: () => act.chooseParent(item.id) }] : []),
      ]} />
      {item.canAdd ? <AddButton label={`Add a subtask to ${item.title}`} side={node.side} locked={!movable} onAdd={() => act.addSubtask(item.id)} /> : null}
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
    <IdeaField initial={title} onSave={(next) => act.saveTitle(ideaId, next)} onCancel={(refocus) => act.cancelTitle(ideaId, refocus)} />
  </div></li>;
  return <li>
    <div id={id} className="mindmap-node" data-kind="idea" data-selected={selected || undefined} style={placeOf(box)} onContextMenu={menu.onContextMenu}>
      <button type="button" className="mindmap-idea-title" aria-label={`${title}, Needs details${selected ? ", Selected" : ""}`} aria-pressed={selected} onClick={() => act.select(ideaId)}>
        <span className="mindmap-title" title={title}><span>{title}</span></span>
        <span className="mindmap-detail"><AlertIcon />Needs details{selected ? " · Selected" : null}</span>
      </button>
      <RowMenu label={`More actions for ${title}`} open={menu.open} onOpenChange={menu.setOpen} items={[
        { label: "Rename", onSelect: () => act.startRename(ideaId) },
        { label: "Delete", onSelect: () => act.askDelete(ideaId) },
      ]} />
    </div>
  </li>;
});

/** An idea's title being written. Enter or leaving it saves; one that could not be saved stays, with "Try again". Escape leaves a rename, or a new idea that is still empty. */
function IdeaField({ initial, onSave, onCancel }: { initial: string; onSave: (title: string) => Promise<void>; onCancel: (refocus: boolean) => void }) {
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

  /** `refocus`: nothing else has the focus that this field had. */
  function leave(refocus: boolean) { over.current = true; onCancel(refocus); }
  async function save(refocus = true) {
    const next = title.trim();
    if (busy.current || over.current) return;
    if (!next) { leave(refocus); return; }
    busy.current = true;
    setError(null);
    try { await onSave(next); over.current = true; } catch (caught) { setError(errorMessage(caught)); } finally { busy.current = false; }
  }
  function onKeyDown(event: ReactKeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") { event.preventDefault(); void save(); }
    if (event.key === "Escape" && (initial || !title.trim())) { event.stopPropagation(); leave(true); }
  }
  return <>
    <input ref={input} type="text" aria-label={initial ? `Rename ${initial}` : "Idea"} placeholder="Write an idea" maxLength={TITLE_MAX_LENGTH} value={title}
      aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
      onChange={(event) => { setTitle(event.target.value); setError(null); }} onKeyDown={onKeyDown}
      onBlur={(event) => { if (!error && !(title === initial && performance.now() - opened.current < MENU_CLOSES_MS)) void save(!event.relatedTarget); }} />
    {error ? <div className="mindmap-field-error">
      <p id={errorId} className="error" role="alert">{error}</p>
      <button type="button" className="button-tertiary" onClick={() => { input.current?.focus(); void save(); }}>Try again</button>
    </div> : null}
  </>;
}

/** The room under the map for the zoom control and the saved line: atelier-mindmap.css. */
const footOf = (view: HTMLElement) => parseFloat(getComputedStyle(view).paddingBottom) || 0;

/** Moves the card that follows the pointer back inside the window. The margin also covers its corners, as it is a little turned. */
function keepInWindow(card: HTMLElement | null) {
  if (!card) return;
  const margin = 12;
  const [x = 0, y = 0] = card.style.translate.split(" ").map(parseFloat);
  const inside = (at: number, size: number, room: number) => Math.max(margin, Math.min(at, room - size - margin));
  card.style.translate = `${inside(x, card.offsetWidth, window.innerWidth)}px ${inside(y, card.offsetHeight, window.innerHeight)}px`;
}

/** Drags the canvas by its background. A finger scrolls it already. */
function startPan(event: ReactPointerEvent<HTMLDivElement>) {
  const view = event.currentTarget;
  if (event.button !== 0 || event.pointerType === "touch") return;
  const pressed = event.target as Element;
  // A menu's events reach the canvas through React although the menu is elsewhere on the page.
  if (!view.contains(pressed) || pressed.closest(".mindmap-node")) return;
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
  return { zoom, zoomBy: (step: number) => { anchor.current = null; set((current) => current + step); }, zoomTo: (next: number) => { anchor.current = null; set(() => next); } };
}

/** Why a task could not be moved. It goes after a while, as the Undo message does, but not while it is pointed at. */
function MoveProblem({ message, onExpire }: { message: string; onExpire: () => void }) {
  const [hovered, setHovered] = useState(false);
  useExpiry(hovered, onExpire);
  return <p className="error" role="alert" onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>{message}</p>;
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
