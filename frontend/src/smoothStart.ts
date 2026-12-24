/** Frames in a row that must arrive on time before an effect moves, and the longest it may wait for them. */
const SMOOTH_FRAMES = 4;
const LATE = 34;
const LONGEST_WAIT = 1200;
/** A gap this long is a frozen screen, not a slow frame. */
const FROZEN = 60;

/** Plays the parts of one effect together, without jumping when the screen freezes.
 *
 *  The first time a page or an effect is drawn, the graphics process prepares it, which can freeze the
 *  screen for about 200 ms several times over (measured in the Mac app, Dec 23). An animation's clock
 *  runs on through that, so the effect skipped ahead. Two things prevent it: every part is put just past
 *  its start, where it is already drawn the way it will be while moving, and held there until frames
 *  arrive on time (normally four frames); and a later freeze winds the parts back to where they stopped.
 *  Returns a function that stops watching; it leaves the animations to the caller. */
export function playSmoothly(animations: Animation[]): () => void {
  animations.forEach((animation) => { animation.pause(); animation.currentTime = 1; });
  let frame = 0;
  let good = 0;
  let last = performance.now();
  const stop = () => { cancelAnimationFrame(frame); window.clearTimeout(limit); };
  const watch = () => {
    const running = animations.filter((animation) => animation.playState === "running");
    if (!running.length) return;
    const now = performance.now();
    const gap = now - last;
    last = now;
    if (gap >= FROZEN && !document.hidden) running.forEach((animation) => { animation.currentTime = Math.max(1, Number(animation.currentTime) - gap); });
    frame = requestAnimationFrame(watch);
  };
  const play = () => {
    stop();
    animations.forEach((animation) => animation.play());
    last = performance.now();
    frame = requestAnimationFrame(watch);
  };
  // Also covers a hidden window, which draws no frames at all.
  const limit = window.setTimeout(play, LONGEST_WAIT);
  const hold = () => {
    const now = performance.now();
    good = now - last < LATE ? good + 1 : 0;
    last = now;
    if (good >= SMOOTH_FRAMES) play();
    else frame = requestAnimationFrame(hold);
  };
  frame = requestAnimationFrame(hold);
  return stop;
}
