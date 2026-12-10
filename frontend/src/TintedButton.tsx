import { GlassButton, type GlassButtonProps } from "@/components/liquid-glass";
import { GLASS_ACCENT, GLASS_INK, GLASS_SURFACE } from "./glassTheme";

// The app's three button tones as Liquid Glass (tinted material, per the kit's rule for glass
// over flat panels): accent = the old .button-primary, surface = .button-secondary, ink = .button-ink.
export type GlassTone = "accent" | "ink" | "surface";
const TONES: Record<GlassTone, string> = { accent: GLASS_ACCENT, ink: GLASS_INK, surface: GLASS_SURFACE };

export function TintedButton({ tone = "accent", className = "", ...props }: Omit<GlassButtonProps, "material"> & { tone?: GlassTone }) {
  return <GlassButton material="tinted" className={`${TONES[tone]} ${className}`.trim()} {...props} />;
}
