"use client";
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Bottom sheet on phones, centered panel on desktop (native <dialog>, so focus and Esc just work). */
export function Sheet({
  open, onClose, title, children, className,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cn(
        "m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border-2 border-b-0 border-line bg-panel p-0 text-white",
        "sm:m-auto sm:max-w-lg sm:rounded-3xl sm:border-b-2",
        className,
      )}
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b-2 border-line bg-panel px-5 py-4">
        <h2 className="font-head text-xl">{title}</h2>
        <button type="button" onClick={onClose} className="rounded-full p-2 text-muted hover:bg-white/5 hover:text-white" aria-label="Close">
          <X size={20} />
        </button>
      </div>
      <div className="px-5 pb-6 pt-2">{open && children}</div>
    </dialog>
  );
}
