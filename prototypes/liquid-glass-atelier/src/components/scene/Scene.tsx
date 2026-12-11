import type { ReactNode } from "react";

/**
 * The cinematic layer behind the glass. Fixed behind the page, never takes clicks.
 * Back to front: the scene (children, or the default daylight gradient), the warm light
 * from the upper left, the grain, and an optional scrim behind long text.
 * It drifts over --scene-drift and stops on a still frame under reduced motion (styles.css).
 */
export function Scene({ children, scrim = false }: { children?: ReactNode; scrim?: boolean }) {
  return (
    <div className="scene" aria-hidden="true">
      <div className="scene-layer">{children ?? <div className="scene-default" />}</div>
      <div className="scene-light" />
      <div className="scene-grain" />
      {scrim ? <div className="scene-scrim" /> : null}
    </div>
  );
}
