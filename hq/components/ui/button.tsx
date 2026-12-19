import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-xl font-extrabold transition active:translate-y-px disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow cursor-pointer",
  {
    variants: {
      variant: {
        primary: "bg-yellow text-ink shadow-[3px_3px_0_#000] hover:brightness-95",
        blue: "bg-light text-ink shadow-[3px_3px_0_#000] hover:brightness-95",
        ghost: "bg-transparent text-white hover:bg-white/5",
        outline: "border-2 border-line bg-panel-2 text-white hover:border-muted",
        danger: "bg-bad text-ink shadow-[3px_3px_0_#000] hover:brightness-95",
      },
      size: { sm: "h-9 px-3 text-sm", md: "h-11 px-4 text-[15px]", lg: "h-14 px-5 text-lg font-head", icon: "h-10 w-10" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export function Button({
  className, variant, size, ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
