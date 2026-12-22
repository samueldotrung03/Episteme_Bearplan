import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ApiError, getForest, type ForestTree } from "./api";
import { formatActive, formatStamp } from "./Countdown";
import { GlassButton } from "@/components/liquid-glass";
import { GLASS_ACCENT_PALE } from "./glassTheme";
import { EmptyState } from "./EmptyState";
import { artOrigin, painterOrder, placeForest, sceneLayout } from "./forestScene";
import { speciesName, TreeArtwork } from "./Tree";

const POPUP_ID = "forest-tree-details";

function treeControlName(tree: ForestTree) {
  return `${tree.task_title}, ${speciesName(tree.species)} ${tree.stage}`;
}

function anchorFor(id: string): HTMLElement | null {
  const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(id) : id;
  return document.querySelector<HTMLElement>(`.forest-scene [data-tree-id="${escaped}"]`);
}

function captureScroll(anchor: Element | null) {
  const frame = (anchor?.closest(".forest-scene-frame") ?? document.querySelector(".forest-scene-frame")) as HTMLElement | null;
  return { x: window.scrollX, y: window.scrollY, frame, left: frame?.scrollLeft ?? 0, top: frame?.scrollTop ?? 0 };
}

function restoreScroll(saved: ReturnType<typeof captureScroll>) {
  if (window.scrollX !== saved.x || window.scrollY !== saved.y) window.scrollTo(saved.x, saved.y);
  if (saved.frame && (saved.frame.scrollLeft !== saved.left || saved.frame.scrollTop !== saved.top)) {
    saved.frame.scrollLeft = saved.left;
    saved.frame.scrollTop = saved.top;
  }
}

/** Keep the popup beside the tree, or inside the viewport when that point is off-screen. */
function placePopup(popup: HTMLElement, anchor: Element | null) {
  const margin = 8;
  // The Mac window's 52 px bar covers the top of the page (atelier-frame.css).
  const topEdge = document.documentElement.dataset.window === "mac" ? 52 + margin : margin;
  const gap = 8;
  const width = popup.offsetWidth;
  const height = popup.offsetHeight;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const rect = anchor?.getBoundingClientRect();
  const visible = rect != null && rect.width > 0 && rect.height > 0
    && rect.bottom > topEdge && rect.right > margin && rect.top < viewportHeight - margin && rect.left < viewportWidth - margin;
  let top = topEdge;
  let left = Math.max(margin, viewportWidth - width - margin);
  if (visible && rect) {
    const below = rect.bottom + gap;
    const above = rect.top - gap - height;
    if (below + height <= viewportHeight - margin) top = below;
    else if (above >= topEdge) top = above;
    else top = Math.max(topEdge, Math.min(below, viewportHeight - margin - height));
    left = rect.left;
  }
  const maxLeft = Math.max(margin, viewportWidth - width - margin);
  const maxTop = Math.max(topEdge, viewportHeight - height - margin);
  const wantLeft = Math.min(Math.max(left, margin), maxLeft);
  const wantTop = Math.min(Math.max(top, topEdge), maxTop);
  popup.style.left = `${wantLeft}px`;
  popup.style.top = `${wantTop}px`;
  // A frosted ancestor (backdrop-filter) becomes the box `position: fixed` is measured from, so the
  // popup can land offset from the window. Measure where it went and take the offset back out.
  const placed = popup.getBoundingClientRect();
  const laidOut = placed.width > 0 && placed.height > 0;
  if (laidOut && Math.abs(placed.left - wantLeft) > 0.5) popup.style.left = `${wantLeft - (placed.left - wantLeft)}px`;
  if (laidOut && Math.abs(placed.top - wantTop) > 0.5) popup.style.top = `${wantTop - (placed.top - wantTop)}px`;
  popup.dataset.placed = "true";
}

function TreePopup({ tree, onClose }: { tree: ForestTree; onClose: () => void }) {
  const popupRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const context = [tree.project_name, tree.parent_title].filter(Boolean).join(" / ");
  const onCloseRef = useRef(onClose);
  const treeIdRef = useRef(tree.id);
  onCloseRef.current = onClose;
  treeIdRef.current = tree.id;

  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!popup) return;
    const anchor = anchorFor(tree.id);
    const saved = captureScroll(anchor);
    placePopup(popup, anchor);
    closeRef.current?.focus({ preventScroll: true });
    restoreScroll(saved);
    const frame = requestAnimationFrame(() => {
      placePopup(popup, anchorFor(tree.id));
      restoreScroll(saved);
    });
    const place = () => placePopup(popup, anchorFor(tree.id));
    const scene = anchor?.closest(".forest-scene-frame");
    scene?.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    // Panels are frosted in the dark look only, which changes what `position: fixed` is measured from.
    const scheme = window.matchMedia?.("(prefers-color-scheme: dark)");
    scheme?.addEventListener?.("change", place);
    return () => {
      cancelAnimationFrame(frame);
      scheme?.removeEventListener?.("change", place);
      scene?.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [tree.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };
    const targetElement = (target: EventTarget | null) => target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
    const onPointerDown = (event: PointerEvent) => {
      const element = targetElement(event.target);
      if (element?.closest(".forest-tree-popup")) return;
      const control = element?.closest("[data-tree-id]");
      // This popup unmounts before the tree's click, which would select the same tree again.
      if (control?.getAttribute("data-tree-id") === treeIdRef.current) {
        let timer = 0;
        const stopClick = (click: MouseEvent) => {
          const clickElement = targetElement(click.target);
          if (clickElement && control.contains(clickElement)) {
            click.preventDefault();
            click.stopPropagation();
          }
          removeFollowUp();
        };
        const removeFollowUp = () => {
          window.clearTimeout(timer);
          document.removeEventListener("click", stopClick, true);
          document.removeEventListener("pointercancel", removeFollowUp, true);
        };
        document.addEventListener("click", stopClick, true);
        document.addEventListener("pointercancel", removeFollowUp, true);
        timer = window.setTimeout(removeFollowUp, 1000);
      }
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  return <div
    ref={popupRef}
    id={POPUP_ID}
    className="forest-tree-popup"
    role="dialog"
    aria-labelledby="forest-tree-details-title"
    data-placed="false"
    data-session-id={tree.session_id}
  >
    <button ref={closeRef} type="button" className="text-link forest-popup-close" onClick={onClose}>Close</button>
    <p className="tree-outcome">{tree.outcome === "mature" ? "Mature" : "Unfinished"} {speciesName(tree.species)}</p>
    <h4 id="forest-tree-details-title">{tree.task_title}</h4>
    <p className="muted">{context}</p>
    <p>{formatActive(tree.active_seconds)} confirmed active time · {tree.duration_minutes} minute countdown</p>
    <p className="muted">Started <time dateTime={tree.started_at}>{formatStamp(tree.started_at)}</time><br />Saved <time dateTime={tree.finished_at}>{formatStamp(tree.finished_at)}</time></p>
  </div>;
}

const SKY_HEIGHT = 150;

function skyTransform(viewBox: string): string {
  const [minX, minY, width] = viewBox.split(" ").map(Number);
  return `translate(${(minX + width - 64).toFixed(2)} ${(minY - 78).toFixed(2)})`;
}

function sceneViewBox(viewBox: string): string {
  const [minX, minY, width, height] = viewBox.split(" ").map(Number);
  const sky = SKY_HEIGHT;
  return `${minX.toFixed(2)} ${(minY - sky).toFixed(2)} ${width.toFixed(2)} ${(height + sky).toFixed(2)}`;
}

function ForestScene({ trees, selectedId, onSelect }: { trees: ForestTree[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const placed = placeForest(trees);
  const layout = sceneLayout(placed);
  const skyKey = useId().replace(/[^A-Za-z0-9_-]/g, "");
  const sunGlow = `forest-sun-glow-${skyKey}`;
  const moonShade = `forest-moon-shade-${skyKey}`;
  const moonGlow = `forest-moon-glow-${skyKey}`;
  const moon = "M12.5,-15.61 A20,20 0 1 0 12.5,15.61 A16,16 0 1 1 12.5,-15.61 Z";
  return <div className="forest-scene-frame" style={{ "--forest-scene-width": Math.ceil(layout.width), "--forest-scene-height": Math.ceil(layout.height + SKY_HEIGHT) } as CSSProperties}>
    <svg className="forest-scene" viewBox={sceneViewBox(layout.viewBox)} role="group" aria-label="Isometric forest">
      <g className="forest-sky" aria-hidden="true" transform={skyTransform(layout.viewBox)}>
        <defs>
          <filter id={sunGlow} x="-70%" y="-70%" width="240%" height="240%" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation="5" />
          </filter>
          <filter id={moonGlow} x="-40%" y="-40%" width="180%" height="180%" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation="2.4" />
          </filter>
          <linearGradient id={moonShade} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff5d4" />
            <stop offset="0.42" stopColor="#f7e3aa" />
            <stop offset="1" stopColor="#eec978" />
          </linearGradient>
        </defs>
        <g className="forest-sun">
          <circle className="forest-sun-glow" r="22" filter={`url(#${sunGlow})`} />
          <path className="forest-sun-rays" d="M0,-16 V-34 M0,16 V34 M16,0 H34 M-16,0 H-34 M11.3,-11.3 L24,-24 M11.3,11.3 L24,24 M-11.3,-11.3 L-24,-24 M-11.3,11.3 L-24,24" />
          <circle r="22" />
          <circle className="forest-sun-highlight" cx="-6" cy="-6" r="8" />
        </g>
        <g className="forest-moon">
          <path className="forest-moon-glow" d={moon} filter={`url(#${moonGlow})`} />
          <path fill={`url(#${moonShade})`} d={moon} />
        </g>
      </g>
      {layout.faces.map((face) => <path key={face.key} d={face.d} className={face.className} />)}
      <path className="forest-gridline" d={layout.grid} />
      {painterOrder(placed).map((plot) => {
        const origin = artOrigin(plot.ground);
        return <TreeArtwork key={plot.tree.id} tree={plot.tree} placement={{
          x: origin.sx, y: origin.sy, slot: plot.slot, groundX: plot.x, groundZ: plot.z, heightY: plot.y,
        }} control={{
          name: treeControlName(plot.tree),
          expanded: plot.tree.id === selectedId,
          controls: POPUP_ID,
          onSelect: () => onSelect(plot.tree.id),
        }} />;
      })}
    </svg>
  </div>;
}

export function ForestCollection({ visible, lastSessionId, include }: {
  visible: boolean; lastSessionId: string | null; include?: (tree: ForestTree) => boolean;
}) {
  const [trees, setTrees] = useState<ForestTree[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const generation = useRef(0);
  const selectedIdRef = useRef(selectedId);
  const restoreFocusTo = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    void getForest(controller.signal).then((loaded) => {
      if (controller.signal.aborted || current !== generation.current) return;
      const currentId = selectedIdRef.current;
      if (currentId && !loaded.some((item) => item.id === currentId)) {
        const active = document.activeElement;
        if (active instanceof Element && active.closest(`#${POPUP_ID}`)) restoreFocusTo.current = "heading";
      }
      setTrees(loaded);
      setSelectedId((id) => id && loaded.some((item) => item.id === id) ? id : null);
    }).catch((caught: unknown) => {
      if (!controller.signal.aborted && current === generation.current) setError(caught instanceof ApiError ? caught.message : "Could not load your forest. Try again.");
    }).finally(() => {
      if (!controller.signal.aborted && current === generation.current) setLoading(false);
    });
    return () => controller.abort();
  }, [visible, lastSessionId, refresh]);

  useEffect(() => {
    if (!visible) { setSelectedId(null); return; }
    const recheck = () => { if (document.visibilityState !== "hidden") setRefresh((value) => value + 1); };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => { window.removeEventListener("focus", recheck); document.removeEventListener("visibilitychange", recheck); };
  }, [visible]);

  const closePopup = useCallback(() => {
    const id = selectedIdRef.current;
    if (id) restoreFocusTo.current = id;
    setSelectedId(null);
  }, []);

  const selectTree = useCallback((id: string) => {
    if (selectedIdRef.current === id) {
      restoreFocusTo.current = id;
      setSelectedId(null);
      return;
    }
    setSelectedId(id);
  }, []);

  useEffect(() => {
    const target = restoreFocusTo.current;
    if (!target || selectedId !== null) return;
    restoreFocusTo.current = null;
    const anchor = target === "heading" ? null : anchorFor(target);
    const saved = captureScroll(anchor);
    const fallback = document.querySelector<HTMLElement>(".ins-forest .panel-head h2");
    (anchor ?? fallback)?.focus({ preventScroll: true });
    restoreScroll(saved);
    const frame = requestAnimationFrame(() => restoreScroll(saved));
    return () => cancelAnimationFrame(frame);
  }, [selectedId]);

  const shown = trees ? trees.filter((tree) => include?.(tree) ?? true) : null;
  const shownKey = shown?.map((tree) => tree.id).join("\n") ?? "";
  useEffect(() => {
    if (selectedId && shown && !shown.some((tree) => tree.id === selectedId)) setSelectedId(null);
  }, [selectedId, shownKey]);
  const selected = shown?.find((tree) => tree.id === selectedId) ?? null;

  return <section className="panel ins-forest" aria-label="Forest collection" aria-busy={loading}>
    <div className="panel-head">
      <h2 tabIndex={-1}>Forest</h2>
      {shown && shown.length > 0 ? <span className="count" title={`${shown.filter((tree) => tree.outcome === "mature").length} mature`}>{shown.length} {shown.length === 1 ? "tree" : "trees"}</span> : null}
    </div>
    {loading && !trees ? <p className="muted" role="status">Loading forest…</p> : null}
    {error ? <p className="error-line" role="alert"><span>{error}</span>
      <GlassButton material="tinted" className={GLASS_ACCENT_PALE} disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Retry</GlassButton></p> : null}
    {trees?.length === 0 && !loading && !error ? <>
      <EmptyState hint="Finish a focus session to grow your first tree." />
      <p className="note ins-caption">Pine is your free species. Trees begin with new countdowns started after this feature was installed; earlier sessions stay unchanged.</p>
    </> : null}
    {shown && shown.length === 0 && trees && trees.length > 0 && !loading && !error ? <ForestScene trees={[]} selectedId={null} onSelect={() => undefined} /> : null}
    {shown && shown.length > 0 ? <>
      <ForestScene trees={shown} selectedId={selected?.id ?? null} onSelect={selectTree} />
      {selected ? <TreePopup tree={selected} onClose={closePopup} /> : null}
    </> : null}
  </section>;
}
