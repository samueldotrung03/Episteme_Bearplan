import { useRef, type ComponentProps } from "react";
import { GlassLayer } from "./components/liquid-glass/glass-layer";

type Props = Omit<ComponentProps<"input">, "value" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
  clearLabel: string;
};

/** Keep task and project drafts in React while the decorative layer draws independently. */
export function GlassTextField({ value, onValueChange, clearLabel, className, ref, ...props }: Props) {
  const input = useRef<HTMLInputElement | null>(null);
  return <div className={`app-text-field ${className ?? ""}`} data-glass-host="">
    <GlassLayer material="tinted" swell={false} pull={false} />
    <input {...props} ref={node => {
      input.current = node;
      if (typeof ref === "function") return ref(node);
      if (ref) ref.current = node;
    }} value={value} onChange={event => onValueChange(event.currentTarget.value)} />
    {value && !props.disabled && !props.readOnly && <button type="button" className="app-text-clear"
      aria-label={clearLabel} onClick={() => { onValueChange(""); input.current?.focus(); }}>×</button>}
  </div>;
}
