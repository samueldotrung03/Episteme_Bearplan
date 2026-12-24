import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { GlassLayer } from "./components/liquid-glass/glass-layer";
import { OPAQUE_GLASS, useReducedTransparency } from "./materialPreference";

const optics = {
  reflection: 0.12, mirror: 0, caustic: 0, fresnel: 0.35,
  rim: 0.75, rimWidth: 0.65, refraction: 0.22, clearBlur: 0,
  clearBlurEdge: 0.35, inner: 0.2, shadow: 0.18, cursorLight: false,
};
const opaqueOptics = { ...optics, ...OPAQUE_GLASS.optics };

export function NavigationTrack({ current, children }: { current: string | null; children: ReactNode }) {
  const reduceTransparency = useReducedTransparency();
  const track = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLSpanElement>(null);
  const gesture = useRef<{ id: number; x: number; offset: number; width: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  function position(left: number, width: number) {
    if (!lens.current) return;
    lens.current.style.left = left + "px";
    lens.current.style.width = width + "px";
  }
  // Tabs hidden by the layout (the phone bar shows only four sections).
  const shown = (tab: HTMLAnchorElement) => getComputedStyle(tab).display !== "none";
  function tabs(root: ParentNode | null) {
    return Array.from(root?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? []).filter(shown);
  }
  function align() {
    const visible = tabs(track.current);
    const last = visible[visible.length - 1];
    if (track.current) {
      const overflowing = last && last.offsetLeft + last.offsetWidth > track.current.clientWidth + 1;
      track.current.toggleAttribute("data-overflowing", Boolean(overflowing));
    }
    const tab = visible.find(link => link.getAttribute("aria-current") === "page");
    if (lens.current) lens.current.hidden = !tab;
    if (tab) position(tab.offsetLeft, tab.offsetWidth);
    // Large text can make the row wider than the bar: bring the whole current label into view.
    if (tab && track.current?.hasAttribute("data-overflowing")) {
      const edge = 4;
      const left = tab.offsetLeft - edge;
      const right = tab.offsetLeft + tab.offsetWidth + edge - track.current.clientWidth;
      track.current.scrollLeft = Math.min(left, Math.max(right, track.current.scrollLeft));
    }
  }
  useLayoutEffect(() => {
    align();
    const observer = new ResizeObserver(() => { if (!gesture.current) align(); });
    if (track.current) {
      observer.observe(track.current);
      tabs(track.current).forEach(tab => observer.observe(tab));
    }
    return () => observer.disconnect();
  }, [current]);

  function begin(e: PointerEvent<HTMLDivElement>) {
    const tab = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
    if (!tab || !e.isPrimary || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    suppressClick.current = false;
    // In large text / small windows let the label row scroll normally. Test the
    // links, not scrollWidth: the decorative canvas may extend beyond the row.
    const visible = tabs(e.currentTarget);
    const last = visible[visible.length - 1];
    if (last && last.offsetLeft + last.offsetWidth > e.currentTarget.clientWidth + 1) return;
    const box = lens.current?.getBoundingClientRect();
    const grab = box && box.width && e.clientX >= box.left && e.clientX <= box.right ? box : tab.getBoundingClientRect();
    gesture.current = { id: e.pointerId, x: e.clientX, offset: e.clientX - grab.left, width: grab.width, moved: false };
    tab.setPointerCapture?.(e.pointerId);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== e.pointerId || (!drag.moved && Math.abs(e.clientX - drag.x) < 2)) return;
    drag.moved = true;
    const bar = e.currentTarget;
    bar.dataset.dragging = "";
    const visible = tabs(bar);
    const last = visible[visible.length - 1];
    const left = e.clientX - bar.getBoundingClientRect().left - bar.clientLeft - drag.offset;
    position(Math.max(visible[0].offsetLeft, Math.min(left, last.offsetLeft + last.offsetWidth - drag.width)), drag.width);
  }
  function finish(e: PointerEvent<HTMLDivElement>, cancelled = false) {
    const drag = gesture.current;
    if (!drag || drag.id !== e.pointerId) return;
    gesture.current = null;
    delete e.currentTarget.dataset.dragging;
    if (!drag.moved) return;
    suppressClick.current = true;
    const tab = !cancelled && document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLAnchorElement>('a[href]');
    if (tab && e.currentTarget.contains(tab)) {
      position(tab.offsetLeft, tab.offsetWidth);
      tab.focus({preventScroll: true});
      tab.click();
    } else align();
  }
  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    const links = tabs(e.currentTarget);
    const index = links.indexOf(e.target as HTMLAnchorElement);
    if (index < 0) return;
    const destinations: Record<string, number> = {
      ArrowRight: (index + 1) % links.length, ArrowLeft: (index + links.length - 1) % links.length,
      Home: 0, End: links.length - 1,
    };
    const next = destinations[e.key];
    if (next === undefined) return;
    e.preventDefault();
    links[next].focus();
    links[next].click();
  }
  return <div ref={track} className="main-navigation-track"
    onPointerDown={begin} onPointerMove={move} onPointerUp={finish}
    onLostPointerCapture={e => finish(e, true)} onPointerCancel={e => finish(e, true)} onKeyDown={keyboard}
    onClickCapture={e => {
      if (suppressClick.current && e.detail !== 0) { e.stopPropagation(); e.preventDefault(); }
      if (e.detail !== 0) suppressClick.current = false;
    }}>
    <span ref={lens} className="app-navigation-glass" data-glass-host="" aria-hidden="true" hidden={!current}>
      <GlassLayer material="clear" optics={reduceTransparency ? opaqueOptics : optics} tint={reduceTransparency ? 1 : 0.025} swell={false} pull={false}
        backdrop=".main-navigation-track" except=".main-navigation-tab" slack={{x: 400}} />
    </span>
    {children}
  </div>;
}
