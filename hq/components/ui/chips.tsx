"use client";
import { cn } from "@/lib/utils";

type Opt = { value: string; label: React.ReactNode; color?: string };

/** Tap-to-pick chips (single or multi). Big enough for thumbs at a busy stand. */
export function Chips({
  options, value, onChange, multi = false, className, size = "md",
}: {
  options: Opt[];
  value: string | string[];
  onChange: (v: string | string[]) => void;
  multi?: boolean;
  className?: string;
  size?: "sm" | "md";
}) {
  const sel = Array.isArray(value) ? value : value ? [value] : [];
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => {
        const on = sel.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(multi ? (on ? sel.filter((s) => s !== o.value) : [...sel, o.value]) : on && !multi ? "" : o.value)}
            className={cn(
              "inline-flex items-center gap-2 rounded-full border-2 font-extrabold transition cursor-pointer",
              size === "sm" ? "px-3 py-1 text-xs" : "px-3.5 py-2 text-sm",
              on ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2 text-white hover:border-muted",
            )}
          >
            {o.color && <span className="h-2.5 w-2.5 rounded-full" style={{ background: o.color, boxShadow: "0 0 0 1.5px #000" }} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
