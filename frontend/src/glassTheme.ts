// Atelier colours for the Liquid Glass kit (see src/glass.css). Tailwind scans this
// file, so the class strings must stay literal. The kit's own files stay unedited.

/** Resting pill under the selected tab; the moving lens takes its colour. */
export const GLASS_HIGHLIGHT = "bg-[var(--glass-pill)]";
/** Tinted secondary action and button groups: raised Atelier surface with ink text. */
export const GLASS_SURFACE = "bg-[var(--color-surface-raised)] text-[var(--color-ink)]";
/** The screen's one GlassActionButton: Atelier pine green. */
export const GLASS_ACCENT = "bg-[var(--color-accent)] text-[var(--color-on-accent)]";
/** The quieter accent: pale accent fill, accent text (secondary forward actions, Retry). */
export const GLASS_ACCENT_PALE = "bg-[var(--color-accent-pale)] text-[var(--color-accent-ink)]";
/** Tinted primary action: the glass takes the Atelier ink. */
export const GLASS_INK = "bg-[var(--color-ink)] text-[var(--color-ink-inverse)]";
