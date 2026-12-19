import { cn } from "@/lib/utils";

const base = "w-full rounded-xl border-2 border-line bg-panel-2 px-3 text-white placeholder:text-muted/70 outline-none focus:border-light";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input className={cn(base, "h-11", className)} {...props} />;
}
export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(base, "py-2 min-h-20", className)} {...props} />;
}
export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return <select className={cn(base, "h-11", className)} {...props} />;
}
export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label className={cn("mb-1.5 mt-3 block text-sm font-bold text-light", className)} {...props} />;
}
