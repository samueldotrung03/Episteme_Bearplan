import { fitZoom, layoutMindmap, type Box, type MapItem, type MindmapLayout } from "./mindmapLayout";

const item = (id: string, parentId: string | null = null, title = id, detail = "Jan 18 · 1 h"): MapItem => ({ id, parentId, title, detail });
/** The approved picture's project. */
const essay = [
  item("research", null, "Research", "2 of 3 done"), item("sources", "research", "Find five sources"), item("library", "sources", "Library search"), item("ask", "sources", "Ask the TA"),
  item("notes", "research", "Read and take notes"), item("draft", null, "Draft", "0 of 3 done"), item("outline", "draft", "Outline"), item("intro", "draft", "Write introduction"),
  item("body", "draft", "Write body"), item("submit", null, "Submit"),
];
const ideas = [{ id: "one", title: "Compare two archives" }, { id: "two", title: "Ask a friend to read it" }];

/** `count` tasks: main tasks with four subtasks, each with two under it. */
function many(count: number): MapItem[] {
  const items: MapItem[] = [];
  for (let main = 0; items.length < count; main += 1) {
    items.push(item(`m${main}`, null, `Main task ${main} ${"with a longer name ".repeat(main % 3)}`));
    for (let sub = 0; sub < 4; sub += 1) {
      items.push(item(`m${main}s${sub}`, `m${main}`, `Subtask ${sub} ${"and more words ".repeat(sub)}`));
      for (let low = 0; low < 2; low += 1) items.push(item(`m${main}s${sub}l${low}`, `m${main}s${sub}`, `Step ${low}`, low ? "" : "Done"));
    }
  }
  return items.slice(0, count);
}

const boxes = (layout: MindmapLayout): Box[] => [layout.root, ...layout.nodes.values(), ...layout.ideas.values()];
const overlapping = (all: Box[]) => all.flatMap((a, at) => all.slice(at + 1).filter((b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));

test("no two nodes overlap, and all are inside the drawing", () => {
  for (const items of [[], essay, many(200)]) {
    const layout = layoutMindmap({ title: "History seminar essay", items, ideas });
    expect(layout.nodes.size).toBe(items.length);
    expect(overlapping(boxes(layout))).toEqual([]);
    for (const box of boxes(layout)) {
      expect(Math.min(box.x, box.y)).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(layout.width);
      expect(box.y + box.height).toBeLessThanOrEqual(layout.height);
    }
  }
});

test("the example goes where the picture has it: Research and Submit right, Draft left, further levels further out", () => {
  const { nodes, root, lines } = layoutMindmap({ title: "History seminar essay", items: essay, ideas: [] });
  expect(["research", "submit", "draft"].map((id) => nodes.get(id)!.side)).toEqual(["right", "right", "left"]);
  expect(["library", "outline", "submit"].map((id) => nodes.get(id)!.branch)).toEqual([0, 1, 2]);
  expect(["research", "sources", "library"].map((id) => nodes.get(id)!.level)).toEqual([1, 2, 3]);
  const x = (id: string) => nodes.get(id)!.x;
  expect(root.x).toBeLessThan(x("research"));
  expect(x("research")).toBeLessThan(x("sources"));
  expect(x("sources")).toBeLessThan(x("library"));
  expect(x("outline")).toBeLessThan(x("draft"));
  expect(x("draft")).toBeLessThan(root.x);
  expect(lines).toHaveLength(essay.length);
});

/** Where each task's box is from the project's, whatever the drawing around them measures. */
const fromProject = ({ root, nodes }: MindmapLayout) => [...nodes].map(([id, { x, y, side }]) => [id, side, Math.round(x - root.x), Math.round(y - root.y)]);
/** The main tasks of each side, from the top down. */
const order = ({ nodes }: MindmapLayout) => ["right", "left"].map((side) =>
  [...nodes].filter(([, node]) => node.level === 1 && node.side === side).sort(([, a], [, b]) => a.y - b.y).map(([id]) => id));

test("adding or removing an idea moves no task box", () => {
  for (const items of [essay, [item("only")], many(200)]) {
    const layout = (count: number) => fromProject(layoutMindmap({ title: "Essay", items, ideas: Array.from({ length: count }, (_, at) => ({ id: `i${at}`, title: "An idea" })) }));
    for (const count of [1, 2, 3, 9]) expect(layout(count)).toEqual(layout(0));
  }
});

test("main tasks keep their side and order whatever is added under one of them, or after them", () => {
  const before = order(layoutMindmap({ title: "Essay", items: essay, ideas }));
  expect(before).toEqual([["research", "submit"], ["draft"]]);
  // An idea that is finished becomes one of these.
  for (const parent of ["research", "sources", "draft", "submit"]) {
    const more = Array.from({ length: 6 }, (_, at) => item(`new${at}`, parent));
    expect(order(layoutMindmap({ title: "Essay", items: [...essay, ...more], ideas }))).toEqual(before);
  }
  expect(order(layoutMindmap({ title: "Essay", items: [...essay, item("new")], ideas }))).toEqual([["research", "submit"], ["draft", "new"]]);
});

test("the third level hangs under its parent", () => {
  const { nodes } = layoutMindmap({ title: "Essay", items: essay, ideas: [] });
  const [parent, child] = [nodes.get("sources")!, nodes.get("library")!];
  expect(child.x).toBe(parent.x + 36);
  expect(child.y).toBeGreaterThanOrEqual(parent.y + parent.height);
});

test("ideas go under the tasks and wrap into rows", () => {
  const some = Array.from({ length: 9 }, (_, at) => ({ id: `i${at}`, title: "An idea" }));
  const layout = layoutMindmap({ title: "Essay", items: essay, ideas: some });
  const lowest = Math.max(...[...layout.nodes.values()].map((box) => box.y + box.height));
  expect(Math.min(...[...layout.ideas.values()].map((box) => box.y))).toBeGreaterThan(lowest);
  expect(new Set([...layout.ideas.values()].map((box) => box.y)).size).toBeGreaterThan(1);
});

test("long titles get up to three lines, and the node grows with them", () => {
  const { nodes } = layoutMindmap({ title: "Essay", items: [item("a", null, "Short"), item("b", null, "word ".repeat(40))], ideas: [] });
  expect(nodes.get("a")!.lines).toBe(1);
  expect(nodes.get("b")!.lines).toBe(3);
  expect(nodes.get("b")!.height).toBe(nodes.get("a")!.height + 40);
});

/** What is beside a main task's name: padding, border, and its mark with the space after it. */
const BESIDE_MAIN = 50;
// "Experiments" is about 92 px wide in the box's semibold 15 px text, and "Commitments" about 105.
test.each([["Experiments", 94], ["Commitments", 107]])("a main task's box is wide enough for the one word %s", (title, needed) => {
  const items = [item("before", null, "Literature review"), item("word", null, title), item("under", "word", `${title}: summarise`), item("low", "under", title)];
  const layout = layoutMindmap({ title: "Essay", items, ideas });
  const box = layout.nodes.get("word")!;
  expect(box.width - BESIDE_MAIN).toBeGreaterThanOrEqual(needed);
  expect(box.lines).toBe(1);
  expect(overlapping(boxes(layout))).toEqual([]);
  // Its line ends on the box's near side.
  expect(box.side).toBe("left");
  expect(layout.lines.find((line) => line.id === "word")!.path).toMatch(new RegExp(` ${box.x + box.width},[\\d.]+$`));
});

test("a word longer than the widest box does not widen it, and a name that just fits takes one line", () => {
  const { nodes } = layoutMindmap({ title: "Essay", items: [item("long", null, "x".repeat(60)), item("review", null, "Literature review")], ideas: [] });
  expect(nodes.get("long")!.width).toBe(200);
  expect(nodes.get("review")!.lines).toBe(1);
});

test.each([
  ["a small map stays at its own size", { width: 400, height: 300 }, 1],
  ["a map that just fits stays at its own size", { width: 1000, height: 600 }, 1],
  ["a wide map goes by its width", { width: 1250, height: 300 }, 0.8],
  ["a tall map goes by its height", { width: 500, height: 800 }, 0.75],
  ["part of a percent is left off, so that the edge is not", { width: 1003, height: 300 }, 0.99],
  ["a huge map stops at 60%", { width: 9000, height: 9000 }, 0.6],
])("fitting: %s", (_, map, zoom) => {
  expect(fitZoom(map, { width: 1000, height: 600 })).toBe(zoom);
});

test("fitting: a canvas that is not on screen gives 100%", () => {
  expect(fitZoom({ width: 1250, height: 300 }, { width: 0, height: 0 })).toBe(1);
});

test("200 tasks are laid out in under 50 ms", () => {
  const items = many(200);
  layoutMindmap({ title: "Essay", items, ideas }); // The first run also compiles the code.
  const started = performance.now();
  layoutMindmap({ title: "Essay", items, ideas });
  expect(performance.now() - started).toBeLessThan(50);
});
