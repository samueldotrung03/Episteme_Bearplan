import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import pages from "virtual:walkthrough-pages";
import { TintedButton } from "@/TintedButton";
import "@/glass.css";
import { SettingsWalkthrough } from "./settings";

const screens = [["week-wrap-up", "Week wrap-up"], ["stats-forest", "Forest"], ["assistant", "Assistant"], ["settings", "Settings"]];
const entry = screens.find(([slug]) => location.pathname.endsWith(slug + ".html"))[0];
let active = entry;
const cached = new Map();
const pageStyle = [...document.querySelectorAll("style")].find(el => !el.textContent.startsWith("@layer"));
const pageFromUrl = () => Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : entry;
let roots = [];
function switchPage(slug) {
  if (slug === active) return;
  const current = document.querySelector("main");
  cached.set(active, {main: current, roots});
  const previous = cached.get(slug);
  const page = pages[slug];
  const next = previous?.main ?? document.createRange().createContextualFragment(page.main).firstElementChild;
  current.replaceWith(next);
  roots = previous?.roots ?? [];
  active = slug;
  pageStyle.textContent = page.css;
  document.title = page.title;
  document.querySelector("header small").textContent = page.caption;
  if (!previous) {
    if (slug === "settings") createRoot(next.querySelector("#settings-demo")).render(<SettingsWalkthrough />);
    else page.start({clearActions, mountActions});
  }
  window.scrollTo(0, 0);
}

// The labels are painted above the lens. Sampling them again produces reflected lettering.
const navigationOptics = {
  reflection: 0.12, mirror: 0, caustic: 0, fresnel: 0.35,
  rim: 0.75, rimWidth: 0.65, refraction: 0.22, clearBlur: 0,
  clearBlurEdge: 0.35, inner: 0.2, shadow: 0.18, cursorLight: false
};

function Navigation() {
  const [selected, setSelected] = React.useState(entry);
  const press = React.useRef(null);
  const track = React.useRef(null);
  const lens = React.useRef(null);
  const blockClick = React.useRef(false);
  function position(left, width) {
    lens.current.style.left = left + "px";
    lens.current.style.width = width + "px";
  }
  function align() {
    const tab = track.current.querySelector('[aria-selected="true"]');
    position(tab.offsetLeft, tab.offsetWidth);
  }
  React.useLayoutEffect(() => {
    align();
    const resize = new ResizeObserver(() => { if (!press.current) align(); });
    resize.observe(track.current);
    return () => resize.disconnect();
  }, [selected]);
  function select(slug, push = true) {
    if (push && slug !== active) history.pushState(null, "", "#" + slug);
    switchPage(slug);
    setSelected(slug);
  }
  React.useEffect(() => {
    const sync = () => select(pageFromUrl(), false);
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);
  function keyboard(event, index) {
    const count = screens.length;
    const next = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.currentTarget.parentElement.querySelectorAll('[role="tab"]')[next].focus();
    select(screens[next][0]);
  }
  function begin(event) {
    const tab = event.target.closest("[data-destination]");
    if (!tab || event.button !== 0 || !event.isPrimary) return;
    blockClick.current = false;
    const glass = lens.current.getBoundingClientRect();
    const grabbedGlass = event.clientX >= glass.left && event.clientX <= glass.right;
    const bounds = grabbedGlass ? glass : tab.getBoundingClientRect();
    press.current = {
      id: event.pointerId, x: event.clientX, width: bounds.width,
      grabOffset: event.clientX - bounds.left, moved: false
    };
    tab.setPointerCapture(event.pointerId);
  }
  function follow(event) {
    const gesture = press.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    if (!gesture.moved && Math.abs(event.clientX - gesture.x) < 2) return;
    gesture.moved = true;
    const bar = track.current;
    bar.dataset.dragging = "";
    const tabs = bar.querySelectorAll("[data-destination]");
    const first = tabs[0], last = tabs[tabs.length - 1];
    const left = event.clientX - bar.getBoundingClientRect().left - bar.clientLeft - gesture.grabOffset;
    position(Math.max(first.offsetLeft, Math.min(left, last.offsetLeft + last.offsetWidth - gesture.width)), gesture.width);
  }
  function finish(event, cancelled = false) {
    const gesture = press.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    press.current = null;
    delete track.current.dataset.dragging;
    if (!gesture.moved) return;
    blockClick.current = true;
    const tab = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-destination]");
    if (!cancelled && tab && track.current.contains(tab)) {
      tab.focus({preventScroll:true});
      select(tab.dataset.destination);
      position(tab.offsetLeft, tab.offsetWidth);
    } else align();
  }
  return <div ref={track} className="walkthrough-track" role="tablist" aria-label="Walkthrough pages"
    onPointerDown={begin} onPointerMove={follow} onPointerUp={event => finish(event)}
    onLostPointerCapture={event => finish(event, true)} onPointerCancel={event => finish(event, true)}>
    <span ref={lens} className="walkthrough-glass" data-glass-host="" aria-hidden="true">
      <GlassLayer material="clear" tint={0.025} optics={navigationOptics} pull={false} swell={false}
        backdrop=".walkthrough-track" except="[data-destination]" slack={{x:400}} />
    </span>
    {screens.map(([slug,label], index) => <a key={slug} role="tab" href={"#" + slug} draggable={false}
      data-destination={slug} tabIndex={slug === selected ? 0 : -1} aria-selected={slug === selected}
      onKeyDown={event => keyboard(event, index)} onClick={event => {
        event.preventDefault();
        if (!blockClick.current || event.detail === 0) select(slug);
        blockClick.current = false;
      }}>
      <span className="walkthrough-label">{label}</span>
    </a>)}
  </div>;
}
const nav = document.createElement("nav");
nav.setAttribute("aria-label", "Design walkthroughs");
document.querySelector("header").after(nav);
const settingsRoot = document.querySelector("#settings-demo");
if (settingsRoot) createRoot(settingsRoot).render(<SettingsWalkthrough />);
window.addEventListener("DOMContentLoaded", () => createRoot(nav).render(<Navigation />), {once:true});

export function clearActions() {
  roots.forEach(root => root.unmount());
  roots = [];
}
export function mountActions(container) {
  for (const original of container.querySelectorAll("button:not(.tree)")) {
    const host = document.createElement("span");
    original.replaceWith(host);
    const root = createRoot(host);
    roots.push(root);
    const action = original.dataset.action;
    const tone = original.classList.contains("quiet") ? "surface" : action === "ask" ? "ink" : "accent";
    flushSync(() => root.render(
      <TintedButton data-action={action} type={original.type} tone={tone} disabled={original.disabled}>
        {original.textContent}
      </TintedButton>
    ));
  }
}
