"use client";
import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** "Install app" for Chrome/Android/desktop; step-by-step tip for iPhone Safari. Hidden once installed. */
export function InstallApp({ className = "" }: { className?: string }) {
  const [evt, setEvt] = useState<PromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [installed, setInstalled] = useState(true);
  const [tip, setTip] = useState(false);

  useEffect(() => {
    const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const ua = navigator.userAgent;
    const iPhone = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInstalled(standalone); setIos(iPhone);
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as PromptEvent); };
    const onDone = () => { setInstalled(true); setEvt(null); };
    addEventListener("beforeinstallprompt", onPrompt);
    addEventListener("appinstalled", onDone);
    return () => { removeEventListener("beforeinstallprompt", onPrompt); removeEventListener("appinstalled", onDone); };
  }, []);

  if (installed || (!evt && !ios)) return null;

  const base = "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold text-yellow hover:bg-white/5 cursor-pointer";
  if (evt)
    return (
      <button type="button" className={`${base} ${className}`} onClick={async () => { await evt.prompt(); const r = await evt.userChoice; if (r.outcome === "accepted") setInstalled(true); setEvt(null); }}>
        <Download size={17} /> Install HQ app
      </button>
    );
  return (
    <div className={className}>
      <button type="button" className={base} onClick={() => setTip(t => !t)} aria-expanded={tip}>
        <Download size={17} /> Install HQ app
      </button>
      {tip && (
        <div role="note" className="relative mt-1 rounded-xl border-2 border-line bg-ink p-3 text-sm leading-relaxed text-white/90">
          <button type="button" onClick={() => setTip(false)} className="absolute right-2 top-2 p-1 text-muted" aria-label="Close"><X size={15} /></button>
          <b className="text-yellow">On iPhone (Safari):</b>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5">
            <li>Tap <Share size={14} className="inline -mt-0.5" aria-label="Share" /> Share at the bottom.</li>
            <li>Tap <b>Add to Home Screen</b>.</li>
            <li>Tap <b>Add</b>. HQ opens full screen from its icon.</li>
          </ol>
        </div>
      )}
    </div>
  );
}
