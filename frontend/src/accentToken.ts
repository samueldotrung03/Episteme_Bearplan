/** The kit draws the switch track in WebGL, which cannot read a CSS variable: hand it the token's current value. */
export function accentToken() {
  return getComputedStyle(document.documentElement).getPropertyValue("--color-accent").trim() || "#1f4fb8";
}
