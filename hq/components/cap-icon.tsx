/** The little cap drawing in a cap's own color (same drawing as the old /inventory page). */
export function CapIcon({ color, size = 28 }: { color: string; size?: number }) {
  const c = /^#[0-9a-f]{6}$/i.test(color) ? color : "#23427D";
  return (
    <svg width={size} height={Math.round(size * 0.66)} viewBox="-36 -30 76 50" aria-hidden className="shrink-0 drop-shadow-[2px_2px_0_#000]">
      <ellipse cx="12" cy="11" rx="28" ry="7" fill={c} stroke="#070707" strokeWidth="3" />
      <path d="M-30 12 C-30 -28 20 -28 20 12 Z" fill={c} stroke="#070707" strokeWidth="3" strokeLinejoin="round" />
      <path d="M-5 -18 Q-8 -4 -5 11" fill="none" stroke="#070707" strokeWidth="2.5" />
      <circle cx="-5" cy="-18" r="3.5" fill={c} stroke="#070707" strokeWidth="2.5" />
    </svg>
  );
}
