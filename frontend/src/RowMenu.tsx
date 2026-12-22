import { useCallback, useState, type MouseEvent } from "react";
import {
  GlassDropdownMenu, GlassDropdownMenuContent, GlassDropdownMenuItem, GlassDropdownMenuSeparator, GlassDropdownMenuTrigger,
} from "@/components/liquid-glass/glass-dropdown-menu";

export type RowMenuItem = { label: string; onSelect: () => void; disabled?: boolean; separatorBefore?: boolean };

/** Places that keep the browser's own right-click menu. */
const OWN_MENU = "a[href], input, textarea, select, [contenteditable='true'], [role='menu']";

/** A row's actions behind one "…" button. The button is plain, not glass: a long list would otherwise hold one WebGL surface per row. */
export function RowMenu({ label, items, disabled = false, open, onOpenChange }: {
  label: string; items: RowMenuItem[]; disabled?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void;
}) {
  return <GlassDropdownMenu open={open} onOpenChange={onOpenChange} tempo="quick">
    <GlassDropdownMenuTrigger asChild>
      <button type="button" className="row-menu" aria-label={label} title="More actions" disabled={disabled}>
        <span className="icon icon-more" aria-hidden="true" />
      </button>
    </GlassDropdownMenuTrigger>
    <GlassDropdownMenuContent align="end" sideOffset={6} className="row-menu-list">
      {items.flatMap((item) => [
        item.separatorBefore ? <GlassDropdownMenuSeparator key={`${item.label}-line`} /> : null,
        <GlassDropdownMenuItem key={item.label} disabled={item.disabled} onSelect={item.onSelect}>{item.label}</GlassDropdownMenuItem>,
      ])}
    </GlassDropdownMenuContent>
  </GlassDropdownMenu>;
}

/** Opens the row's menu on right-click. Text fields, links and selected text keep the browser's own menu. */
export function useRowMenu(): { open: boolean; setOpen: (open: boolean) => void; onContextMenu: (event: MouseEvent) => void } {
  const [open, setOpen] = useState(false);
  const onContextMenu = useCallback((event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest(OWN_MENU)) return;
    if (window.getSelection()?.toString()) return;
    event.preventDefault();
    setOpen(true);
  }, []);
  return { open, setOpen, onContextMenu };
}
