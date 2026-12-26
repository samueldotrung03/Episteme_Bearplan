/** Where everything on the mindmap goes. Pure: sizes are worked out from the text, so nothing is measured on the page. */

export type MapItem = {
  id: string;
  /** Null for a main task. */
  parentId: string | null;
  title: string;
  /** The line under the title; empty for none. */
  detail: string;
};
export type MapIdea = { id: string; title: string; /** Set while its title is being written. */ height?: number };
export type Box = { x: number; y: number; width: number; height: number; /** Lines the title may take. */ lines: number };
export type MapNode = Box & {
  /** 1 for a main task. */
  level: number;
  side: "left" | "right";
  /** The place of its main task among the main tasks. */
  branch: number;
};
export type MapLine = { id: string; branch: number; path: string };
export type MindmapLayout = {
  width: number;
  height: number;
  root: Box;
  nodes: ReadonlyMap<string, MapNode>;
  ideas: ReadonlyMap<string, Box>;
  lines: readonly MapLine[];
};

/** Room around the drawing. */
const PAD = 32;
const COLUMN_GAP = 36;
/** Between nodes under the same parent, by their level. */
const ROW_GAP = [0, 40, 24, 16];
const ROOT_WIDTH = 196;
/** Narrowest and widest node of each level. */
const WIDTHS = [[0, 0], [112, 200], [160, 204], [136, 184]];
const TEXT_LINE = 20;
/** Padding and border, both sides together. */
const NODE_PAD_X = 32;
const NODE_PAD_Y = 22;
/** A main task's mark and the space after it. */
const MARK = 18;
const MAX_LINES = 3;
/** A little wider than the letters of a semibold title, so that text is given room rather than cut and no word is broken. */
const [NARROW, LETTER, CAPITAL, WIDE] = [6.2, 9.7, 12, 16];
const DETAIL_CHAR = 7.4;
/** A third-level node hangs under its parent, this far in. */
const INDENT = 36;
const IDEA_WIDTH = 230;
const IDEA_GAP = 40;
const IDEAS_ABOVE = 64;
const IDEAS_MIN_WIDTH = 760;

const isFullWidth = (char: string) => char.codePointAt(0)! >= 0x2e80;
function titleChar(char: string): number {
  if (isFullWidth(char) || /[mwMW@%]/.test(char)) return WIDE;
  if (/[\sfijlrtI.,:;'’!|()[\]]/.test(char)) return NARROW;
  return /[\p{Lu}\u0250-\uffff]/u.test(char) ? CAPITAL : LETTER;
}
const widthOf = (text: string, charWidth: (char: string) => number): number => {
  let width = 0;
  for (const char of text) width += charWidth(char);
  return width;
};
const titleWidth = (title: string) => widthOf(title, titleChar);
const detailWidth = (detail: string) => widthOf(detail, (char) => (isFullWidth(char) ? DETAIL_CHAR * 2 : DETAIL_CHAR));
/** How many lines a title takes. Words do not fill a line to its end, so a title of several lines gets some to spare. */
const linesIn = (title: string, room: number): number => {
  const needed = titleWidth(title) / room;
  return needed <= 1 ? 1 : Math.min(MAX_LINES, Math.max(2, Math.ceil(needed * 1.15)));
};

function sizeOf(item: MapItem, level: number): Pick<Box, "width" | "height" | "lines"> {
  const [narrowest, widest] = WIDTHS[Math.min(level, 3)];
  const around = NODE_PAD_X + (level === 1 ? MARK : 0);
  const wanted = Math.max(titleWidth(item.title) + around, detailWidth(item.detail) + NODE_PAD_X + MARK);
  // Up, because a part of a pixel too little would break the last word.
  const width = Math.ceil(Math.min(widest, Math.max(narrowest, wanted)));
  const lines = linesIn(item.title, width - around);
  return { width, lines, height: NODE_PAD_Y + TEXT_LINE * (lines + (item.detail ? 1 : 0)) };
}

/** A node, everything under it, and the height they need together. */
type Branch = { item: MapItem; level: number; size: ReturnType<typeof sizeOf>; children: Branch[]; block: number; childrenBlock: number };

/**
 * The project in the middle, main tasks to its right and left, their subtasks further out with the third level hanging under them,
 * and ideas in rows underneath. It knows nothing of the canvas, so that nothing changes place when the canvas does.
 */
export function layoutMindmap({ title, items, ideas }: { title: string; items: readonly MapItem[]; ideas: readonly MapIdea[] }): MindmapLayout {
  const under = new Map<string | null, MapItem[]>();
  for (const item of items) {
    const siblings = under.get(item.parentId);
    if (siblings) siblings.push(item);
    else under.set(item.parentId, [item]);
  }
  const hangs = (level: number) => level >= 3;

  function build(item: MapItem, level: number): Branch {
    const size = sizeOf(item, level);
    const children = (under.get(item.id) ?? []).map((child) => build(child, level + 1));
    const gap = ROW_GAP[Math.min(level + 1, 3)];
    const childrenBlock = children.reduce((sum, child) => sum + child.block, 0) + gap * Math.max(0, children.length - 1);
    const block = children.length === 0 ? size.height : hangs(level + 1) ? size.height + gap + childrenBlock : Math.max(size.height, childrenBlock);
    return { item, level, size, children, block, childrenBlock };
  }

  // Right and left in turn, by the order of the tasks alone: what is under a main task must not send another one across.
  const sides = { right: { branches: [] as { branch: Branch; index: number }[], height: 0 }, left: { branches: [] as { branch: Branch; index: number }[], height: 0 } };
  (under.get(null) ?? []).forEach((item, index) => {
    const branch = build(item, 1);
    const side = index % 2 ? sides.left : sides.right;
    side.height += branch.block + (side.branches.length ? ROW_GAP[1] : 0);
    side.branches.push({ branch, index });
  });

  const rootLines = linesIn(title, ROOT_WIDTH - 40);
  const root: Box = { width: ROOT_WIDTH, height: 28 + TEXT_LINE * (rootLines + 1), lines: rootLines, x: -ROOT_WIDTH / 2, y: 0 };
  root.y = -root.height / 2;
  const nodes = new Map<string, MapNode>();
  const lines: MapLine[] = [];

  for (const side of ["right", "left"] as const) {
    const { branches, height } = sides[side];
    const away = side === "right" ? 1 : -1;
    // How wide each column is, then where it starts, counted outwards from the middle.
    const widths = [0, 0, 0];
    const measure = ({ level, size, children }: Branch) => {
      const column = hangs(level) ? 2 : level;
      widths[column] = Math.max(widths[column], size.width + (hangs(level) ? INDENT * (level - 2) : 0));
      children.forEach(measure);
    };
    branches.forEach(({ branch }) => measure(branch));
    const first = ROOT_WIDTH / 2 + COLUMN_GAP;
    const starts = [0, first, first + widths[1] + COLUMN_GAP];

    const place = ({ item, level, size, children, block, childrenBlock }: Branch, top: number, index: number, parent: Box) => {
      const start = hangs(level) ? starts[2] + INDENT * (level - 2) : starts[level];
      const box: MapNode = {
        ...size, level, side, branch: index,
        x: away > 0 ? start : -start - size.width,
        y: hangs(level + 1) && children.length ? top : top + (block - size.height) / 2,
      };
      nodes.set(item.id, box);
      lines.push({ id: item.id, branch: index, path: hangs(level) ? elbow(parent, box, away) : curve(parent, box, away) });
      let next = hangs(level + 1) ? top + size.height + ROW_GAP[3] : top + (block - childrenBlock) / 2;
      for (const child of children) {
        place(child, next, index, box);
        next += child.block + ROW_GAP[Math.min(child.level, 3)];
      }
    };
    let top = -height / 2;
    for (const { branch, index } of branches) {
      place(branch, top, index, root);
      top += branch.block + ROW_GAP[1];
    }
  }

  const ideaBoxes = new Map<string, Box>();
  const drawn = [root, ...nodes.values()];
  let left = Math.min(...drawn.map((box) => box.x));
  let right = Math.max(...drawn.map((box) => box.x + box.width));
  const top = Math.min(...drawn.map((box) => box.y));
  let bottom = Math.max(...drawn.map((box) => box.y + box.height));
  if (ideas.length) {
    const middle = (left + right) / 2;
    const perRow = Math.max(1, Math.floor((Math.max(right - left, IDEAS_MIN_WIDTH) + IDEA_GAP) / (IDEA_WIDTH + IDEA_GAP)));
    let y = bottom + IDEAS_ABOVE;
    for (let first = 0; first < ideas.length; first += perRow) {
      const row = ideas.slice(first, first + perRow).map((idea) => {
        const titleLines = linesIn(idea.title, IDEA_WIDTH - NODE_PAD_X);
        return { id: idea.id, lines: titleLines, height: idea.height ?? NODE_PAD_Y + TEXT_LINE * (titleLines + 1) };
      });
      const rowWidth = row.length * IDEA_WIDTH + (row.length - 1) * IDEA_GAP;
      row.forEach(({ id, lines: titleLines, height }, column) => {
        ideaBoxes.set(id, { x: middle - rowWidth / 2 + column * (IDEA_WIDTH + IDEA_GAP), y, width: IDEA_WIDTH, height, lines: titleLines });
      });
      left = Math.min(left, middle - rowWidth / 2);
      right = Math.max(right, middle + rowWidth / 2);
      bottom = y + Math.max(...row.map((idea) => idea.height));
      y = bottom + IDEA_GAP / 2;
    }
  }

  // Everything so far is counted from the middle of the project; the page counts from the top left corner.
  const [dx, dy] = [PAD - left, PAD - top];
  const shift = <T extends Box>(box: T): T => ({ ...box, x: round(box.x + dx), y: round(box.y + dy) });
  return {
    width: Math.ceil(right - left + PAD * 2), height: Math.ceil(bottom - top + PAD * 2),
    root: shift(root),
    nodes: new Map([...nodes].map(([id, box]) => [id, shift(box)])),
    ideas: new Map([...ideaBoxes].map(([id, box]) => [id, shift(box)])),
    lines: lines.map((line) => ({ ...line, path: movePath(line.path, dx, dy) })),
  };
}

/** The zoom that shows a whole map when it opens: never larger than life, and never too small to read. */
const [FIT_MIN, FIT_MAX] = [0.6, 1];
export function fitZoom(map: { width: number; height: number }, room: { width: number; height: number }): number {
  if (room.width <= 0 || room.height <= 0) return FIT_MAX; // Not on screen, so there is nothing to fit it to.
  // Down to a whole percent, because rounding up would cut the edge off.
  const whole = Math.floor(Math.min(room.width / map.width, room.height / map.height) * 100) / 100;
  return Math.min(FIT_MAX, Math.max(FIT_MIN, whole));
}

const round = (value: number) => Math.round(value * 10) / 10;
/** Rounded, because movePath does not read the "1e-14" that a sum near zero can leave. */
const point = (x: number, y: number) => `${round(x)},${round(y)}`;

/** From the side of the parent to the near side of the child. */
function curve(parent: Box, child: Box, away: number): string {
  const [fromX, fromY] = [away > 0 ? parent.x + parent.width : parent.x, parent.y + parent.height / 2];
  const [toX, toY] = [away > 0 ? child.x : child.x + child.width, child.y + child.height / 2];
  const middle = (fromX + toX) / 2;
  return `M${point(fromX, fromY)} C${point(middle, fromY)} ${point(middle, toY)} ${point(toX, toY)}`;
}
/** Down from under the parent, then across to the child. */
function elbow(parent: Box, child: Box, away: number): string {
  const x = away > 0 ? parent.x + INDENT / 2 : parent.x + parent.width - INDENT / 2;
  const y = child.y + child.height / 2;
  return `M${point(x, parent.y + parent.height)} L${point(x, y)} L${point(away > 0 ? child.x : child.x + child.width, y)}`;
}
const movePath = (path: string, dx: number, dy: number) =>
  path.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x: string, y: string) => `${round(Number(x) + dx)},${round(Number(y) + dy)}`);
