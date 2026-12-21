import type { ForestTree } from "./api";

/**
 * Fixed isometric forest. X runs across a plot, Z runs toward the viewer,
 * and Y is up. Slots are oldest-first and never move: a later planting
 * takes the next square. The land is a square n×n grid sized to the trees
 * (n = max(2, ceil(sqrt(trees)))); slots fill row by row, so while n stays
 * the same no tree moves, and when n grows the order stays row-major.
 */
export const MIN_GRID = 2;
export function gridSize(treeCount: number): number {
  return Math.max(MIN_GRID, Math.ceil(Math.sqrt(Math.max(0, treeCount))));
}
/** Screen scale of one ground step. Large enough that a seedling stays legible at 1:1. */
export const HALF_W = 116;
export const HALF_D = 58;
export const Y_UNIT = 72;
export const ART_W = 192;
export const ART_H = 216;
export const ART_VIEW_W = 160;
export const ART_VIEW_H = 180;
/** Trunk base in the new drawings' 160×180 viewBox. The filled trunks end at y=176. */
export const TRUNK_Y = 176;
const TOP_DEPTH = 0.42;
const SOIL_DEPTH = 0.78;
const PAD = 18;

export interface Point {
  sx: number;
  sy: number;
}

export interface ForestPlot {
  tree: ForestTree;
  slot: number;
  x: number;
  z: number;
  y: number;
  ground: Point;
}

export interface TerrainFace {
  key: string;
  d: string;
  className: string;
}

export interface ForestScene {
  viewBox: string;
  width: number;
  height: number;
  columns: number;
  rows: number;
  faces: TerrainFace[];
  grid: string;
}

export function stageHeight(stage: ForestTree["stage"]): number {
  if (stage === "mature") return 3;
  if (stage === "sapling") return 2;
  return 1;
}

/** 2:1 isometric. Screen Y grows downward, so world Y is subtracted. */
export function project(x: number, y: number, z: number): Point {
  return {
    sx: (x - z) * HALF_W,
    sy: (x + z) * HALF_D - y * Y_UNIT,
  };
}

export function artOrigin(ground: Point): Point {
  return {
    sx: ground.sx - (ART_W / ART_VIEW_W) * (ART_VIEW_W / 2),
    sy: ground.sy - (ART_H / ART_VIEW_H) * TRUNK_Y,
  };
}

export function placeForest(trees: ForestTree[]): ForestPlot[] {
  const ordered = [...trees].sort((a, b) => {
    const delta = Date.parse(a.started_at) - Date.parse(b.started_at);
    if (delta !== 0 && !Number.isNaN(delta)) return delta;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const size = gridSize(ordered.length);
  return ordered.map((tree, slot) => {
    const x = slot % size;
    const z = Math.floor(slot / size);
    const ground = project(x + 0.5, 0, z + 0.5);
    return { tree, slot, x, z, y: stageHeight(tree.stage), ground };
  });
}

/** Farther squares (smaller X+Z) paint first so nearer trunks overlap them. */
export function painterOrder(plots: ForestPlot[]): ForestPlot[] {
  return [...plots].sort((a, b) => a.x + a.z - (b.x + b.z) || a.z - b.z || a.x - b.x);
}

function poly(corners: Array<[number, number, number]>): string {
  return corners.map(([x, y, z], index) => {
    const point = project(x, y, z);
    return `${index === 0 ? "M" : "L"}${point.sx.toFixed(2)} ${point.sy.toFixed(2)}`;
  }).join("") + "Z";
}

function slab(yTop: number, yBottom: number, columns: number, rows: number, name: string): TerrainFace[] {
  return [
    { key: `${name}-right`, className: `forest-${name}-side`, d: poly([[columns, yTop, 0], [columns, yTop, rows], [columns, yBottom, rows], [columns, yBottom, 0]]) },
    { key: `${name}-front`, className: `forest-${name}-side`, d: poly([[0, yTop, rows], [columns, yTop, rows], [columns, yBottom, rows], [0, yBottom, rows]]) },
    { key: `${name}-top`, className: `forest-${name}-top`, d: poly([[0, yTop, 0], [columns, yTop, 0], [columns, yTop, rows], [0, yTop, rows]]) },
  ];
}

export function sceneLayout(plots: ForestPlot[]): ForestScene {
  const columns = gridSize(plots.length);
  const rows = columns;
  const soilTop = -TOP_DEPTH;
  const soilBottom = -(TOP_DEPTH + SOIL_DEPTH);
  const faces = [
    ...slab(soilTop, soilBottom, columns, rows, "soil"),
    ...slab(0, soilTop, columns, rows, "top"),
  ];
  const lines: string[] = [];
  for (let x = 1; x < columns; x += 1) {
    const from = project(x, 0, 0);
    const to = project(x, 0, rows);
    lines.push(`M${from.sx.toFixed(2)} ${from.sy.toFixed(2)}L${to.sx.toFixed(2)} ${to.sy.toFixed(2)}`);
  }
  for (let z = 1; z < rows; z += 1) {
    const from = project(0, 0, z);
    const to = project(columns, 0, z);
    lines.push(`M${from.sx.toFixed(2)} ${from.sy.toFixed(2)}L${to.sx.toFixed(2)} ${to.sy.toFixed(2)}`);
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const include = (sx: number, sy: number) => {
    minX = Math.min(minX, sx);
    minY = Math.min(minY, sy);
    maxX = Math.max(maxX, sx);
    maxY = Math.max(maxY, sy);
  };
  for (const x of [0, columns]) {
    for (const z of [0, rows]) {
      for (const y of [0, soilBottom]) {
        const point = project(x, y, z);
        include(point.sx, point.sy);
      }
    }
  }
  for (const plot of plots) {
    const origin = artOrigin(plot.ground);
    include(origin.sx, origin.sy);
    include(origin.sx + ART_W, origin.sy + ART_H);
  }
  minX -= PAD;
  minY -= PAD;
  maxX += PAD;
  maxY += PAD;
  const width = maxX - minX;
  const height = maxY - minY;
  return {
    viewBox: `${minX.toFixed(2)} ${minY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)}`,
    width,
    height,
    columns,
    rows,
    faces,
    grid: lines.join(""),
  };
}
