import { render, screen } from "@testing-library/react";
import type { TreeProgress } from "../api";
import { TreeArtwork } from "../Tree";

const tree = (over: Partial<TreeProgress> = {}): TreeProgress => ({
  id: "tree-1", species: "pine", stage: "mature", progress: 1, outcome: "mature", ...over,
});

const needles = (art: Element) => art.querySelector("path.tree-needles")?.getAttribute("d");

test("the accessible name is the species and stage, and the pose comes from the id", () => {
  const { rerender } = render(<TreeArtwork tree={tree()} />);
  const art = screen.getByRole("img", { name: "Pine mature" });
  const matureNeedles = needles(art);
  expect(art).toHaveAttribute("data-variant", "broad");
  expect(art).toHaveClass("tree-pine", "tree-mature", "tree-broad");
  expect(art.querySelector(".tree-ground")).not.toBeNull();
  expect(matureNeedles).toBeTruthy();

  rerender(<TreeArtwork tree={tree({ stage: "seedling", outcome: "unfinished", progress: 0.2 })} />);
  const younger = screen.getByRole("img", { name: "Pine seedling" });
  expect(younger).toHaveAttribute("data-variant", "broad");
  expect(younger).toHaveClass("tree-unfinished", "tree-seedling");
  expect(needles(younger)).not.toBe(matureNeedles);
});

test("shop previews stay decorative and use the shop id pose", () => {
  const { container } = render(<TreeArtwork decorative tree={tree({ id: "shop-birch", species: "birch", stage: "mature", outcome: "mature" })} />);
  const art = container.querySelector("svg");
  expect(art).not.toBeNull();
  expect(art).toHaveAttribute("aria-hidden", "true");
  expect(art).toHaveAttribute("aria-label", "Birch mature");
  expect(art).toHaveAttribute("data-variant", "narrow");
  expect(art?.querySelector("path.tree-leaves")).not.toBeNull();
  expect(screen.queryByRole("img", { name: "Birch mature" })).not.toBeInTheDocument();
});
