import { useEffect, useRef, useState } from "react";

/**
 * The mascot as a small companion on the home pages. Its eyes follow the pointer, a click makes it happy, and it can be
 * dragged anywhere and dropped. Decorative only: hidden from screen readers, never needed to use the site, and
 * its position is remembered on this device only. With "reduce motion" on it stays still but its eyes still look.
 */
const KEY = "hirely-pet";
type Mood = "idle" | "happy" | "drag";
const SIZE = 84;

export default function PetCompanion() {
  const box = useRef<HTMLDivElement>(null);
  const eyes = useRef<SVGGElement>(null);
  const drag = useRef<{ dx: number; dy: number; moved: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [mood, setMood] = useState<Mood>("idle");
  const [blink, setBlink] = useState(false);

  // Start bottom right, or where the person left it.
  useEffect(() => {
    let saved: { x: number; y: number } | null = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* storage can throw; use the default spot */ }
    const w = window.innerWidth, h = window.innerHeight;
    const fit = (p: { x: number; y: number }) => ({ x: Math.min(Math.max(8, p.x), w - SIZE - 8), y: Math.min(Math.max(8, p.y), h - SIZE - 8) });
    setPos(fit(saved ?? { x: w - SIZE - 20, y: h - SIZE - 24 }));
    const onResize = () => setPos((p) => (p ? fit(p) : p));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // The eyes look at the pointer.
  useEffect(() => {
    const look = (e: PointerEvent) => {
      const el = box.current, g = eyes.current;
      if (!el || !g) return;
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 160) * 3.2; // up to 3.2 units of the 100-unit drawing
      g.setAttribute("transform", `translate(${((dx / d) * k).toFixed(2)} ${((dy / d) * k).toFixed(2)})`);
    };
    window.addEventListener("pointermove", look, { passive: true });
    return () => window.removeEventListener("pointermove", look);
  }, []);

  // A blink now and then.
  useEffect(() => {
    const id = window.setInterval(() => { setBlink(true); window.setTimeout(() => setBlink(false), 140); }, 3800);
    return () => window.clearInterval(id);
  }, []);

  const down = (e: React.PointerEvent) => {
    if (!pos) return;
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, moved: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const x = Math.min(Math.max(8, e.clientX - d.dx), window.innerWidth - SIZE - 8);
    const y = Math.min(Math.max(8, e.clientY - d.dy), window.innerHeight - SIZE - 8);
    d.moved += Math.abs(x - (pos?.x ?? x)) + Math.abs(y - (pos?.y ?? y));
    if (d.moved > 6 && mood !== "drag") setMood("drag");
    setPos({ x, y });
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved > 6) {
      try { if (pos) localStorage.setItem(KEY, JSON.stringify(pos)); } catch { /* not saved; fine */ }
      setMood("idle");
    } else {
      setMood("happy"); // a click
      window.setTimeout(() => setMood("idle"), 900);
    }
  };

  if (!pos) return null;
  return (
    <div
      ref={box}
      className={`pet-companion ${mood}`}
      style={{ left: pos.x, top: pos.y, width: SIZE, height: SIZE }}
      aria-hidden="true"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
    >
      <svg viewBox="0 0 100 100" width={SIZE} height={SIZE} focusable="false">
        <g className="pet-body">
          <path d="M50 25 C50 18 51 14 54 11" fill="none" stroke="#7fb47f" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M54 12 C58 2 72 2 76 7 C71 16 60 18 54 12 Z" fill="#9ccb8f" />
          <path d="M50 22 C73 22 86 43 86 63 C86 82 71 89 50 89 C29 89 14 82 14 63 C14 43 27 22 50 22 Z" fill="#a9d3b6" />
          <ellipse cx="34" cy="41" rx="9" ry="6" fill="#fff" opacity=".45" transform="rotate(-30 34 41)" />
          <ellipse cx="28" cy="68" rx="6" ry="3.6" fill="#f0b3b5" opacity={mood === "happy" ? 1 : 0.8} />
          <ellipse cx="72" cy="68" rx="6" ry="3.6" fill="#f0b3b5" opacity={mood === "happy" ? 1 : 0.8} />
          <g ref={eyes}>
            {mood === "happy" ? (
              <>
                <path d="M32 61 Q37.5 52 43 61" fill="none" stroke="#232b26" strokeWidth="3.6" strokeLinecap="round" />
                <path d="M57 61 Q62.5 52 68 61" fill="none" stroke="#232b26" strokeWidth="3.6" strokeLinecap="round" />
              </>
            ) : mood === "drag" ? (
              <>
                <ellipse cx="37.5" cy="58" rx="6" ry="8" fill="#232b26" /><circle cx="39" cy="55" r="2" fill="#fff" />
                <ellipse cx="62.5" cy="58" rx="6" ry="8" fill="#232b26" /><circle cx="64" cy="55" r="2" fill="#fff" />
              </>
            ) : (
              <>
                <rect x="33" y={blink ? 58 : 52} width="9" height={blink ? 3 : 13} rx="4.5" fill="#232b26" />
                <rect x="58" y={blink ? 58 : 52} width="9" height={blink ? 3 : 13} rx="4.5" fill="#232b26" />
              </>
            )}
          </g>
          {mood === "drag"
            ? <ellipse cx="50" cy="75" rx="4.5" ry="5.5" fill="#232b26" />
            : <path d="M43 71 Q50 80 57 71" fill="none" stroke="#232b26" strokeWidth="3.6" strokeLinecap="round" />}
        </g>
      </svg>
    </div>
  );
}
