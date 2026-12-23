import type { ReactNode } from "react";
import { GlassButton, type GlassButtonProps } from "@/components/liquid-glass";
import { GLASS_ACCENT, GLASS_ACCENT_PALE, GLASS_INK } from "./glassTheme";

/* Figma Components 1:3 "Settings row" (92:1522) and its grouping pattern: an optional
   Label/sm header, a surface Rows card with inset hairlines, and an optional Body/sm footer.
   Accessory meaning stays fixed: chevron opens a pane, check toggles in place, a button
   runs an action now, nothing means a read-only fact. Danger rows sit alone in a group. */

export type SettingsIcon = "calendar" | "book" | "sparkle" | "folder" | "link" | "mail" | "appearance" | "profile" | "keyboard";

export function Tile({ icon }: { icon: SettingsIcon }) {
  return <span className="settings-tile" aria-hidden="true"><span className={`icon settings-icon-${icon}`} /></span>;
}

export function SettingsGroup({ label, footer, actions, children }: { label?: ReactNode; footer?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <div className="settings-group">
    {label ? <h4 className="settings-group-label">{label}</h4> : null}
    {children}
    {footer ? <p className="settings-group-footer">{footer}</p> : null}
    {actions ? <div className="settings-actions">{actions}</div> : null}
  </div>;
}

export function Rows({ children, label }: { children: ReactNode; label?: string }) {
  return <ul className="settings-rows" aria-label={label}>{children}</ul>;
}

export function RowText({ title, detail }: { title: ReactNode; detail?: ReactNode }) {
  return <span className="settings-row-text">
    <span className="settings-row-title">{title}</span>
    {/* The space keeps the accessible name readable: "Google Calendar Connected". */}
    {detail ? <>{" "}<span className="settings-row-detail">{detail}</span></> : null}
  </span>;
}

export function Row({ icon, title, detail, children }: { icon?: SettingsIcon; title: ReactNode; detail?: ReactNode; children?: ReactNode }) {
  return <li className="settings-row">
    {icon ? <Tile icon={icon} /> : null}
    <RowText title={title} detail={detail} />
    {children ? <span className="settings-row-accessory">{children}</span> : null}
  </li>;
}

/** A row whose whole surface toggles one item in place (Figma Checkbox 5:120). */
export function CheckRow({ title, detail, checked, onChange, disabled }: {
  title: ReactNode; detail?: ReactNode; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean;
}) {
  return <li className="settings-row-item">
    <label className="settings-row settings-row-check">
      <RowText title={title} detail={detail} />
      <span className="settings-check-target">
        <input type="checkbox" className="settings-check-input" checked={checked} disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.checked)} />
        <span className="settings-check" aria-hidden="true"><span className="icon settings-icon-check" /></span>
      </span>
    </label>
  </li>;
}

const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const dated = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** "09:12" today, "Nov 26, 09:12" on another day. */
export function syncedAt(iso: string, now = new Date()) {
  const when = new Date(iso);
  return when.toDateString() === now.toDateString() ? clock.format(when) : dated.format(when);
}


/** Settings buttons as the prototype draws them: the quiet ones pale accent, the one main action solid accent. */
export function SettingsButton({ tone = "surface", className = "", ...props }: Omit<GlassButtonProps, "material"> & { tone?: "accent" | "ink" | "surface" }) {
  const tint = tone === "accent" ? GLASS_ACCENT : tone === "ink" ? GLASS_INK : GLASS_ACCENT_PALE;
  return <GlassButton material="tinted" className={`${tint} ${className}`.trim()} {...props} />;
}
