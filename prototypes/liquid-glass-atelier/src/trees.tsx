/*
 * The tree library and how a tree grows, after the system in Forest Focus (github.com/Sriram-Nambiar/forest-productivity):
 * a tree grows with the share of the planned time a person focuses, seed → sprout → sapling → mature,
 * at a third, two thirds and the end. Stopping early leaves the tree unfinished: bare and faded at the stage
 * it reached. Canopies are layered back to front (dark, middle, light) with a soft highlight, as theirs are.
 * The drawings and code are our own; the four species are the live BearPlans app's.
 */
import type { ReactNode } from "react";
import type { FocusSession } from "./data";

export type Species = "pine" | "oak" | "birch" | "cherry";
export type Stage = "seed" | "sprout" | "sapling" | "mature";
export const SPECIES: Species[] = ["oak", "pine", "birch", "cherry"];
export const SPECIES_NAME: Record<Species, string> = { pine: "Pine", oak: "Oak", birch: "Birch", cherry: "Cherry" };

/** Seed under a third of the planned time, sprout under two thirds, sapling until the end, then mature. */
export function stageOf(progress: number): Stage {
  if (progress >= 1) return "mature";
  if (progress >= 2 / 3) return "sapling";
  if (progress >= 1 / 3) return "sprout";
  return "seed";
}

function hashOf(key: string) {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  // Mix the bits, so neighbouring ids (s1, s2, …) don't cycle through the species in order.
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
}
/** The live app lets a person pick the tree when they start; the sample picks one from the task, steadily. */
export const speciesOf = (key: string): Species => SPECIES[hashOf(key) % SPECIES.length];

export type Tree = { species: Species; stage: Stage; unfinished: boolean; progress: number };
export function treeOf(session: FocusSession): Tree {
  const planned = session.planned ?? session.seconds;
  const progress = planned ? Math.min(1, session.seconds / planned) : 1;
  const unfinished = session.outcome === "unfinished";
  // An unfinished tree never reaches mature, however close it came.
  const stage = unfinished ? (progress >= 2 / 3 ? "sapling" : stageOf(progress)) : "mature";
  return { species: speciesOf(session.treeKey ?? session.id), stage, unfinished, progress };
}

export function treeName(tree: Tree) {
  return tree.unfinished ? `${SPECIES_NAME[tree.species]}, unfinished ${tree.stage}` : `${SPECIES_NAME[tree.species]}, ${tree.stage}`;
}

/* ---- Drawings, on a 60 × 72 sheet standing on y = 66 ---- */

const LEAVES: Record<Species, { back: string; mid: string; front: string }> = {
  oak: { back: "#58784f", mid: "#779a65", front: "#a2bd8a" },
  pine: { back: "#3d6247", mid: "#557c5b", front: "#7f9f7c" },
  birch: { back: "#879a4d", mid: "#a7b964", front: "#cbd58c" },
  cherry: { back: "#c07a8a", mid: "#d79ca7", front: "#efc4ca" },
};
const TRUNK = "#7a5a3e";
const BRANCH = "#8b6b4a";
const BARE = "#7f6c5a";
const HIGHLIGHT = "rgb(255 255 255 / 0.24)";

const MATURE: Record<Species, ReactNode> = {
  oak: (
    <>
      <path fill={TRUNK} d="M27 66h6l-1.4-28h-3.2z" />
      <g stroke={BRANCH} strokeWidth="2" strokeLinecap="round">
        <path d="M30 50 21 40M30 46l9-9" />
      </g>
      <circle cx="30" cy="28" r="17" fill={LEAVES.oak.back} />
      <circle cx="21" cy="32" r="12" fill={LEAVES.oak.mid} />
      <circle cx="39" cy="31" r="12" fill={LEAVES.oak.mid} />
      <circle cx="30" cy="21" r="11.5" fill={LEAVES.oak.front} />
      <circle cx="23" cy="25" r="7.5" fill={LEAVES.oak.front} opacity="0.8" />
      <circle cx="25" cy="17" r="4" fill={HIGHLIGHT} />
    </>
  ),
  pine: (
    <>
      <rect x="28.4" y="54" width="3.2" height="12" rx="1" fill={TRUNK} />
      <path fill={LEAVES.pine.back} d="M30 30 9 57h42z" />
      <path fill={LEAVES.pine.mid} d="M30 17 12 45h36z" />
      <path fill={LEAVES.pine.front} d="M30 5 16 31h28z" />
      {/* Light from the upper left: the right half of each tier sits in shade. */}
      <path fill="rgb(20 30 20 / 0.14)" d="M30 30v27h21zM30 17v28h18zM30 5v26h14z" />
      <path fill={HIGHLIGHT} d="M30 9 21.5 25l4 .5z" />
    </>
  ),
  birch: (
    <>
      <rect x="28.3" y="34" width="3.4" height="32" rx="1.2" fill="#f4f0e6" stroke="#9b8b7b" strokeWidth="0.6" />
      <path stroke="#3b3a36" strokeWidth="1.1" strokeLinecap="round" d="M28.6 49h1.8M29.8 55h1.6M28.6 60.5h1.4" />
      <ellipse cx="30" cy="26" rx="13" ry="20" fill={LEAVES.birch.back} />
      <ellipse cx="25" cy="30" rx="9" ry="14" fill={LEAVES.birch.mid} />
      <ellipse cx="35" cy="27" rx="9" ry="14" fill={LEAVES.birch.mid} />
      <ellipse cx="30" cy="19" rx="8" ry="12" fill={LEAVES.birch.front} />
      <circle cx="27" cy="14" r="3" fill={HIGHLIGHT} />
    </>
  ),
  cherry: (
    <>
      <path fill={TRUNK} d="M27.5 66h5l-1.2-20h-2.6z" />
      <g stroke={BRANCH} strokeWidth="2" strokeLinecap="round">
        <path d="M30 48 20 38M30 46l11-9" />
      </g>
      <circle cx="19" cy="31" r="11" fill={LEAVES.cherry.back} />
      <circle cx="41" cy="31" r="11" fill={LEAVES.cherry.back} />
      <circle cx="30" cy="25" r="14" fill={LEAVES.cherry.back} />
      <circle cx="23" cy="28" r="9" fill={LEAVES.cherry.mid} />
      <circle cx="37" cy="27" r="9" fill={LEAVES.cherry.mid} />
      <circle cx="30" cy="33" r="8" fill={LEAVES.cherry.mid} />
      <circle cx="30" cy="20" r="8" fill={LEAVES.cherry.front} />
      <circle cx="21" cy="23" r="5.5" fill={LEAVES.cherry.front} opacity="0.85" />
      <g fill="rgb(255 255 255 / 0.75)">
        <circle cx="16" cy="30" r="1.1" />
        <circle cx="26" cy="31" r="1.1" />
        <circle cx="36" cy="22" r="1.1" />
        <circle cx="42" cy="32" r="1.1" />
        <circle cx="33" cy="35" r="1.1" />
      </g>
      <circle cx="26" cy="16" r="3.5" fill={HIGHLIGHT} />
    </>
  ),
};

const BARE_TREE = (
  <>
    <path fill={BARE} d="M27.6 66h4.8l-1.2-28h-2.4z" />
    <g stroke={BARE} strokeLinecap="round" fill="none">
      <path strokeWidth="2" d="M30 48 19 36M30 44l11-11M30 38V24" />
      <path strokeWidth="1.4" d="M19 36l-3-6M41 33l3-6M30 40l-5-11M30 40l5-13M30 24l-4-4" />
    </g>
  </>
);

/** A sapling is the grown tree at about three fifths of its size. */
const sapling = (art: ReactNode) => <g transform="translate(30 66) scale(0.6) translate(-30 -66)">{art}</g>;

function body(tree: Pick<Tree, "species" | "stage" | "unfinished">): ReactNode {
  const { species, stage, unfinished } = tree;
  const green = LEAVES[species === "cherry" ? "oak" : species];
  if (stage === "seed") {
    return (
      <>
        <ellipse cx="30" cy="66.2" rx="9" ry="3" fill={unfinished ? "#b3a593" : "#b79c7e"} />
        <ellipse cx="30" cy="63.6" rx="3" ry="2.2" fill={unfinished ? "#8e8172" : BRANCH} />
        {unfinished ? null : <path d="M30.6 61.8q.6-2.2 2.6-2.8" stroke={green.mid} strokeWidth="1.3" strokeLinecap="round" fill="none" />}
      </>
    );
  }
  if (stage === "sprout") {
    return unfinished ? (
      <>
        <path d="M30 66q0-8 3.5-11" stroke="#9c8a72" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        <ellipse cx="35.5" cy="57.5" rx="4.6" ry="2.2" transform="rotate(60 35.5 57.5)" fill="#b39a78" />
        <ellipse cx="31" cy="59" rx="4.2" ry="2" transform="rotate(115 31 59)" fill="#a88e6c" />
      </>
    ) : (
      <>
        <path d="M30 66V51" stroke={green.mid} strokeWidth="1.8" strokeLinecap="round" />
        <ellipse cx="25.4" cy="52.5" rx="5.2" ry="2.6" transform="rotate(-28 25.4 52.5)" fill={green.mid} />
        <ellipse cx="34.6" cy="50" rx="5.2" ry="2.6" transform="rotate(28 34.6 50)" fill={green.front} />
      </>
    );
  }
  if (unfinished) return <g transform="rotate(5 30 66)" opacity="0.7">{sapling(BARE_TREE)}</g>;
  return stage === "sapling" ? sapling(MATURE[species]) : MATURE[species];
}

const SHADOW: Record<Stage, number> = { seed: 0, sprout: 7, sapling: 10, mature: 15 };

/** One tree, drawn for its species and stage; decorative, so name it where it is used. */
export function TreeArt({ tree, className }: { tree: Pick<Tree, "species" | "stage" | "unfinished">; className?: string }) {
  return (
    <svg viewBox="0 0 60 72" className={className} aria-hidden="true" focusable="false">
      {SHADOW[tree.stage] ? <ellipse cx="30" cy="66.6" rx={SHADOW[tree.stage]} ry="2.6" fill="rgb(60 45 30 / 0.16)" /> : null}
      {body(tree)}
    </svg>
  );
}
