import { useCallback, useState, type MouseEvent } from "react";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";

export type RowMenuItem = { label: string; onSelect: () => void; disabled?: boolean; separatorBefore?: boolean };

/** Places that keep the browser's own right-click menu. */
const OWN_MENU = "a[href], input, textarea, select, [contenteditable='true'], [role='menu']";

/** A row's actions behind one "…" button.
 * The kit's GlassDropdownMenu only draws itself out of a glass control, which here would mean one glass canvas per row,
 * so this is the same menu underneath (UI SDK) on a plain button, with the app's frosted panel (atelier-rows.css). */
export function RowMenu({ label, items, disabled = false, open, onOpenChange }: {
  label: string; items: RowMenuItem[]; disabled?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void;
}) {
  return <Menu open={open} onOpenChange={onOpenChange}>
    {/* Still focusable while its row saves, so the closing menu can give focus back to it. */}
    <MenuTrigger className="row-menu" aria-label={label} title="More actions" disabled={disabled} focusableWhenDisabled>
      <span className="icon icon-more" aria-hidden="true" />
    </MenuTrigger>
    <MenuContent align="end" sideOffset={6} className="row-menu-list">
      {items.flatMap((item) => [
        item.separatorBefore ? <MenuSeparator className="row-menu-line" key={`${item.label}-line`} /> : null,
        <MenuItem className="row-menu-item" key={item.label} disabled={item.disabled} onSelect={item.onSelect}>{item.label}</MenuItem>,
      ])}
    </MenuContent>
  </Menu>;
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
