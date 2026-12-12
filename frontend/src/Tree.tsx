import type { TreeProgress, TreeSpecies } from "./api";
import { ART_H, ART_VIEW_H, ART_VIEW_W, ART_W } from "./forestScene";
import { birchFigure } from "./trees/birch";
import { cherryFigure } from "./trees/cherry";
import { oakFigure } from "./trees/oak";
import { pineFigure } from "./trees/pine";
import { variantForTreeId } from "./trees/variant";

export const speciesName = (species: TreeSpecies) => ({ pine: "Pine", birch: "Birch", oak: "Oak", cherry: "Cherry" })[species];

const figures = { pine: pineFigure, birch: birchFigure, oak: oakFigure, cherry: cherryFigure };

export interface ForestArtPlacement {
  x: number;
  y: number;
  slot: number;
  groundX: number;
  groundZ: number;
  heightY: number;
}

/** Forest placements are selectable. Session and shop art stay decorative pictures. */
export interface ForestTreeControl {
  name: string;
  expanded: boolean;
  controls: string;
  onSelect: () => void;
}

/** Artwork and labels reflect saved backend progress, never browser timer ticks. */
export function TreeArtwork({ tree, decorative = false, placement, control }: { tree: TreeProgress; decorative?: boolean; placement?: ForestArtPlacement; control?: ForestTreeControl }) {
  const variant = variantForTreeId(tree.id);
  const growth = tree.outcome ?? "growing";
  const label = `${speciesName(tree.species)} ${tree.stage}`;
  const className = `tree-art tree-${tree.species} tree-${tree.stage} tree-${variant} tree-${growth}`;
  const artwork = <>
    <ellipse cx="80" cy="174" rx="48" ry="5" className="tree-ground" />
    {figures[tree.species](tree.stage, variant)}
  </>;
  if (placement) {
    const scaleX = ART_W / ART_VIEW_W;
    const scaleY = ART_H / ART_VIEW_H;
    const select = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      event.preventDefault();
      event.stopPropagation();
      control?.onSelect();
    };
    return <g
      className={className}
      transform={`translate(${placement.x} ${placement.y}) scale(${scaleX} ${scaleY})`}
      role={control ? "button" : "img"}
      tabIndex={control ? 0 : undefined}
      aria-label={control ? control.name : label}
      aria-expanded={control ? control.expanded : undefined}
      aria-controls={control?.expanded ? control.controls : undefined}
      data-slot={placement.slot}
      data-x={placement.groundX}
      data-z={placement.groundZ}
      data-y={placement.heightY}
      data-tree-id={tree.id}
      data-variant={variant}
      onClick={control ? select : undefined}
      onKeyDown={control ? (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        select(event);
      } : undefined}
    >
      <rect className="tree-focus" x="8" y="4" width="144" height="170" rx="12" />
      {artwork}
    </g>;
  }
  return <svg className={className} viewBox="0 0 160 180" role="img" aria-hidden={decorative || undefined} aria-label={label} data-variant={variant}>{artwork}</svg>;
}

/** `art={false}` leaves the picture out where it is drawn elsewhere (Track's dial). */
export function SessionTree({ tree, state, art = true }: { tree: TreeProgress; state: "running" | "paused" | "needs_review" | "finished"; art?: boolean }) {
  const percent = Math.floor(Math.min(1, Math.max(0, tree.progress)) * 100);
  const name = speciesName(tree.species);
  return <section className="session-tree" aria-label="Session tree">
    {art ? <TreeArtwork tree={tree} /> : null}
    <div>
      <h4>{tree.outcome === "mature" ? `Mature ${name}` : tree.outcome === "unfinished" ? `Unfinished ${name}` : `${name} · ${tree.stage}`}</h4>
      <p>{percent}% of your countdown confirmed</p>
      <progress max={1} value={tree.progress} aria-label="Confirmed tree growth" />
      <p className="muted">{tree.outcome === "mature" ? "Your completed tree is saved in your forest."
        : tree.outcome === "unfinished" ? "Your work and unfinished tree are saved in your forest."
        : state === "needs_review" ? "Growth is frozen at confirmed time. Uncertain time cannot grow this tree."
        : state === "paused" ? "Growth is preserved while paused."
        : "Grows with confirmed active time. A fully completed countdown plants a mature tree."}</p>
    </div>
  </section>;
}
