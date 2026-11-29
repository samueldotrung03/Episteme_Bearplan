import { describe, expect, test } from "vitest";
import type { ForestTree } from "./api";
import { ART_H, ART_VIEW_H, ART_W, artOrigin, FOREST_COLUMNS, painterOrder, placeForest, project, sceneLayout, stageHeight, TRUNK_Y } from "./forestScene";

const tree = (over: Partial<ForestTree> = {}): ForestTree => ({
  id: "tree-1", species: "pine", stage: "mature", progress: 1, outcome: "mature",
  session_id: "session-1", task_title: "Plot", project_name: "Lab", parent_title: null,
  started_at: "2026-10-12T14:00:00.000000Z", finished_at: "2026-10-12T14:40:00.000000Z",
  duration_minutes: 40, active_seconds: 2400,
  ...over,
});

describe("forest ground", () => {
  test("oldest plantings keep their squares and a new tree appends", () => {
    const newestFirst = [
      tree({ id: "new", started_at: "2026-10-27T08:10:00.000000Z", stage: "seedling", outcome: "unfinished" }),
      tree({ id: "mid", started_at: "2026-10-18T16:00:00.000000Z", species: "birch", stage: "sapling", outcome: "unfinished" }),
      tree({ id: "old", started_at: "2026-10-12T14:00:00.000000Z" }),
    ];
    const placed = placeForest(newestFirst);
    expect(placed.map((plot) => [plot.tree.id, plot.slot, plot.x, plot.z, plot.y])).toEqual([
      ["old", 0, 0, 0, 3],
      ["mid", 1, 1, 0, 2],
      ["new", 2, 2, 0, 1],
    ]);
    const withSeventh = placeForest([
      ...newestFirst,
      tree({ id: "extra-a", started_at: "2026-10-28T01:00:00.000000Z" }),
      tree({ id: "extra-b", started_at: "2026-10-28T02:00:00.000000Z" }),
      tree({ id: "extra-c", started_at: "2026-10-28T03:00:00.000000Z" }),
      tree({ id: "extra-d", started_at: "2026-10-28T04:00:00.000000Z" }),
    ]);
    expect(withSeventh.find((plot) => plot.tree.id === "old")).toMatchObject({ slot: 0, x: 0, z: 0 });
    expect(withSeventh.find((plot) => plot.tree.id === "extra-d")).toMatchObject({ slot: 6, x: 2, z: 1 });
    expect(withSeventh.map((plot) => plot.slot)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  test("a tie on started time uses the tree id and does not reshuffle later", () => {
    const placed = placeForest([
      tree({ id: "b", started_at: "2026-10-01T00:00:00.000000Z" }),
      tree({ id: "a", started_at: "2026-10-01T00:00:00.000000Z" }),
    ]);
    expect(placed.map((plot) => plot.tree.id)).toEqual(["a", "b"]);
  });

  test("twenty-four trees keep distinct readable squares on one rectangle", () => {
    const trees = Array.from({ length: 24 }, (_, index) => tree({
      id: `dense-${index}`,
      started_at: `2026-10-${String((index % 27) + 1).padStart(2, "0")}T${String(index % 24).padStart(2, "0")}:00:00.000000Z`,
      stage: index % 3 === 0 ? "mature" : index % 3 === 1 ? "sapling" : "seedling",
    }));
    const placed = placeForest(trees);
    const scene = sceneLayout(placed);
    expect(placed).toHaveLength(24);
    expect(new Set(placed.map((plot) => `${plot.x},${plot.z}`)).size).toBe(24);
    expect(scene.columns).toBe(FOREST_COLUMNS);
    expect(scene.rows).toBe(6);
    expect(scene.faces.map((face) => face.key)).toEqual([
      "soil-right", "soil-front", "soil-top", "top-right", "top-front", "top-top",
    ]);
    expect(scene.grid.length).toBeGreaterThan(0);
    for (const plot of placed) {
      const origin = artOrigin(plot.ground);
      const base = project(plot.x + 0.5, 0, plot.z + 0.5);
      expect(origin.sy + ART_H * (TRUNK_Y / ART_VIEW_H)).toBeCloseTo(base.sy, 5);
      expect(origin.sx + ART_W / 2).toBeCloseTo(base.sx, 5);
      expect(plot.y).toBe(stageHeight(plot.tree.stage));
    }
    const painted = painterOrder(placed);
    const depths = painted.map((plot) => plot.x + plot.z);
    expect(depths).toEqual([...depths].sort((a, b) => a - b));
  });

  test("projection uses X, Z, and Y", () => {
    expect(project(1, 0, 0).sx).toBeGreaterThan(project(0, 0, 0).sx);
    expect(project(0, 0, 1).sx).toBeLessThan(project(0, 0, 0).sx);
    expect(project(0, 1, 0).sy).toBeLessThan(project(0, 0, 0).sy);
  });
});
