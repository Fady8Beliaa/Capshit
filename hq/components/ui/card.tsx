import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("rounded-2xl border-2 border-line bg-panel p-4", className)} {...props} />;
}
export function CardTitle({ className, ...props }: React.ComponentProps<"h3">) {
  return <h3 className={cn("mb-3 text-sm font-extrabold uppercase tracking-wide text-muted", className)} {...props} />;
}
export function Badge({ className, color, ...props }: React.ComponentProps<"span"> & { color?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-extrabold", className)}
      style={color ? { background: color + "33", color: "#fff", boxShadow: `inset 0 0 0 1.5px ${color}` } : undefined}
      {...props}
    />
  );
}
