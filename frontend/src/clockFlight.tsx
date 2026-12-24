import { Component } from "react";
import { playSmoothly } from "./smoothStart";

/** Where Track's clock was, and a copy of it, taken just before its page went away. */
export interface ClockOrigin { dial: DOMRect; time: DOMRect; timeSize: number; copy: HTMLElement }

/** Reads the clock before React changes the page: afterwards Track is hidden and has no size. */
export class ClockWatcher extends Component<{ hidden: boolean; onLeave: (origin: ClockOrigin | null) => void }> {
  getSnapshotBeforeUpdate(before: { hidden: boolean }) {
    if (before.hidden && !this.props.hidden) this.props.onLeave(readClock());
    return null;
  }
  componentDidUpdate() { /* React requires this beside getSnapshotBeforeUpdate. */ }
  render() { return null; }
}

function readClock(): ClockOrigin | null {
  const clock = document.querySelector<HTMLElement>(".dial");
  const words = clock?.querySelector<HTMLElement>(".dial-time");
  if (!clock || !words) return null;
  const dial = clock.getBoundingClientRect();
  if (!dial.width || dial.bottom <= 0 || dial.top >= window.innerHeight) return null;
  const copy = clock.cloneNode(true) as HTMLElement;
  const timeSize = parseFloat(getComputedStyle(words).fontSize) || 44;
  const gap = copy.querySelector<HTMLElement>(".dial-time"); // The time travels on its own; its space keeps the label in place.
  if (gap) Object.assign(gap.style, { visibility: "hidden", margin: "0", lineHeight: "1", fontSize: `${timeSize}px` });
  copy.querySelectorAll("[role], [aria-label]").forEach((node) => { node.removeAttribute("role"); node.removeAttribute("aria-label"); });
  return { dial, time: words.getBoundingClientRect(), timeSize, copy };
}

/** The clock's circle stretches into the bar while its time shrinks into the bar's time. The copy sits
 *  inside the bar's own holder, so it lands on the bar even if the page scrolls meanwhile. */
export function flyClock(bar: HTMLElement, from: ClockOrigin, duration: number, text: string) {
  const holder = bar.parentElement!;
  const time = bar.querySelector<HTMLElement>(".live-time");
  if (!time) return null;
  const base = holder.getBoundingClientRect();
  const to = bar.getBoundingClientRect();
  const end = time.getBoundingClientRect();
  const box = (rect: DOMRect) => ({ left: `${rect.left - base.left}px`, top: `${rect.top - base.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, borderRadius: `${rect.height / 2}px` });
  const middle = (rect: DOMRect, scale: number) =>
    `translate(${rect.left + rect.width / 2 - base.left}px, ${rect.top + rect.height / 2 - base.top}px) translate(-50%, -50%) scale(${scale})`;

  const flight = document.createElement("div");
  flight.className = "clock-flight";
  flight.setAttribute("aria-hidden", "true");
  const shape = document.createElement("div");
  shape.className = "clock-flight-shape";
  shape.append(from.copy);
  const words = document.createElement("span");
  words.className = "clock-flight-time";
  words.style.fontSize = `${from.timeSize}px`;
  words.textContent = text;
  flight.append(shape, words);
  holder.append(flight);

  const easing = "cubic-bezier(0.45, 0, 0.15, 1)";
  const small = (parseFloat(getComputedStyle(time).fontSize) || 16) / from.timeSize;
  const move = shape.animate([box(from.dial), box(to)], { duration, easing, fill: "forwards" });
  const animations = [move,
    words.animate([{ transform: middle(from.time, 1) }, { transform: middle(end, small) }], { duration, easing, fill: "forwards" }),
    from.copy.animate([{ opacity: 1, transform: "translate(-50%, -50%) scale(1)" }, { opacity: 0, transform: "translate(-50%, -50%) scale(0.5)" }], { duration: duration * 0.45, easing: "ease-in", fill: "forwards" }),
    // The real bar takes over at the end, when the copy already has its shape.
    bar.animate([{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 1 }], { duration }),
    flight.animate([{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration, fill: "forwards" })];
  const stopWaiting = playSmoothly(animations);
  move.onfinish = () => flight.remove();
  return {
    say: (now: string) => { words.textContent = now; },
    stop: () => { stopWaiting(); move.onfinish = null; animations.forEach((animation) => animation.cancel()); flight.remove(); },
  };
}
