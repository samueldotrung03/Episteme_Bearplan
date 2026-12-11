import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { duration, longDate, TODAY, type FocusSession } from "../data";
import { TreeArt, stageOf, speciesOf, treeName, treeOf, type Tree } from "../trees";

/** The session running now, which grows its tree while you watch. */
export type GrowingSession = { title: string; course: string; seconds: number; planned: number; treeKey: string };

type Planted = { id: string; session: FocusSession; tree: Tree; growing: boolean };

const minutes = (seconds: number) => Math.round(seconds / 60);

/** Each focus session plants a tree; rows recede toward the back, newest in front. */
export function Forest({ sessions, growing }: { sessions: FocusSession[]; growing: GrowingSession | null }) {
  const planted: Planted[] = [...sessions]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .map((session) => ({ id: session.id, session, tree: treeOf(session), growing: false }));
  if (growing) {
    const progress = Math.min(1, growing.seconds / growing.planned);
    planted.push({
      id: "growing",
      session: { id: "growing", title: growing.title, course: growing.course, date: TODAY, seconds: growing.seconds, planned: growing.planned },
      tree: { species: speciesOf(growing.treeKey), stage: stageOf(progress), unfinished: false, progress },
      growing: true,
    });
  }

  const [selected, setSelected] = useState<string | null>(null);
  const [focusIndex, setFocusIndex] = useState(Math.max(0, planted.length - 1));
  const [width, setWidth] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);
  const chosen = planted.find((item) => item.id === selected) ?? null;
  const mature = planted.filter((item) => !item.growing && !item.tree.unfinished).length;
  const unfinished = planted.filter((item) => item.tree.unfinished).length;

  useLayoutEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const measure = () => setWidth(scene.clientWidth - 24);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scene);
    return () => observer.disconnect();
  }, []);

  // Newest trees stand in front, at the bottom: start the view there.
  useLayoutEffect(() => {
    const scene = sceneRef.current;
    if (scene) scene.scrollTop = scene.scrollHeight;
  }, [width, sessions.length]);

  // Fewer trees are drawn larger. Rows overlap, and each row further back is a little smaller.
  const few = planted.length <= 24;
  const treeW = few ? (width < 500 ? 60 : 84) : 40;
  const treeH = treeW * 1.2;
  const perRow = Math.max(4, Math.floor(width / (treeW * (few ? 1.25 : 0.9))) || 4);
  const rows = Math.ceil(planted.length / perRow);
  const rowGap = treeH * (few ? 0.72 : 0.5);
  const cell = width / perRow;
  const place = planted.map((_, index) => {
    const row = Math.floor(index / perRow);
    const col = index % perRow;
    const seed = ((index * 73 + 37) % 97) / 97;
    const depth = rows > 1 ? row / (rows - 1) : 1;
    return {
      left: 12 + col * cell + (cell - treeW) / 2 + (seed - 0.5) * cell * 0.36,
      top: 18 + row * rowGap + ((seed * 53) % 1) * treeH * 0.12,
      scale: 0.78 + depth * 0.22,
      z: row * 10 + 1,
    };
  });
  const height = 18 + (rows - 1) * rowGap + treeH + 28;

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: perRow, ArrowUp: -perRow }[event.key];
    let next = focusIndex;
    if (step) next = Math.min(planted.length - 1, Math.max(0, focusIndex + step));
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = planted.length - 1;
    else return;
    event.preventDefault();
    setFocusIndex(next);
    sceneRef.current?.querySelectorAll<HTMLButtonElement>(".tree")[next]?.focus();
  };

  return (
    <section className="panel" aria-labelledby="stats-forest">
      <div className="panel-head">
        <h2 id="stats-forest">Forest</h2>
        <span className="count">
          {planted.length} {planted.length === 1 ? "tree" : "trees"}
        </span>
      </div>
      <p className="forest-tally">
        {mature} mature · {unfinished} unfinished{growing ? " · 1 growing now" : ""}
      </p>

      <div ref={sceneRef} className={`forest-scene${few ? " is-few" : ""}`}>
        <div className="grove" role="group" aria-label="Trees, oldest first. Use the arrow keys to move between them" onKeyDown={moveFocus} style={{ height }}>
          {width > 0
            ? planted.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  className={`tree${item.growing ? " is-growing" : ""}`}
                  style={{ left: place[index].left, top: place[index].top, width: treeW, height: treeH, scale: String(place[index].scale), zIndex: place[index].z }}
                  tabIndex={index === focusIndex ? 0 : -1}
                  aria-pressed={item.id === selected}
                  aria-label={`${item.growing ? "Growing now, " : ""}${treeName(item.tree)}, ${item.session.title}, ${longDate(item.session.date)}`}
                  onClick={() => {
                    setSelected(item.id === selected ? null : item.id);
                    setFocusIndex(index);
                  }}
                >
                  <TreeArt tree={item.tree} />
                </button>
              ))
            : null}
        </div>
      </div>

      <div className="tree-details" aria-live="polite">
        {chosen ? (
          <>
            <TreeArt tree={chosen.tree} />
            <div className="row-main">
              <div className="row-title">{chosen.session.title}</div>
              <div className="row-meta">
                {chosen.session.course} · {longDate(chosen.session.date)}
              </div>
              <div className="row-meta">
                {chosen.growing
                  ? `Growing now · ${treeName(chosen.tree)} · ${minutes(chosen.session.seconds)} of ${minutes(chosen.session.planned!)} min`
                  : chosen.tree.unfinished
                    ? `${treeName(chosen.tree)} · ${minutes(chosen.session.seconds)} of ${minutes(chosen.session.planned!)} min`
                    : `${treeName(chosen.tree)} · ${duration(chosen.session.seconds)} of focus`}
              </div>
            </div>
          </>
        ) : (
          <p className="note stats-caption">select a tree to read its session</p>
        )}
      </div>
      <p className="note stats-caption">a tree grows while you focus and is mature at the planned time; stopping early leaves it unfinished</p>
    </section>
  );
}
