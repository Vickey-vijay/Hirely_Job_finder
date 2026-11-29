import { useEffect, useRef, useState } from "react";
import "./pet.css";

/**
 * Get Me Deployed's own buddy: a small sage-green seed with a leaf sprout. It watches the pointer, blinks,
 * reacts to real events (mood prop) and opens "Ask the team" when clicked. `inline` shows it in a chat line.
 */
export type PetMood = "idle" | "happy" | "cheer" | "think" | "sleep";

export default function Pet({ mood = "idle", message, onOpen, inline = false, size }: {
  mood?: PetMood; message?: string; onOpen?: () => void; inline?: boolean; size?: number;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [poked, setPoked] = useState(false);
  const [asleep, setAsleep] = useState(false);

  useEffect(() => {
    if (inline) return;
    let idle = 0;
    const wake = () => { setAsleep(false); window.clearTimeout(idle); idle = window.setTimeout(() => setAsleep(true), 45000); };
    const move = (e: PointerEvent) => {
      wake();
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      const dx = e.clientX - (box.left + box.width / 2), dy = e.clientY - (box.top + box.height / 2);
      const len = Math.hypot(dx, dy) || 1, reach = Math.min(1, len / 180);
      setLook({ x: (dx / len) * 5 * reach, y: (dy / len) * 3.5 * reach });
    };
    wake();
    window.addEventListener("pointermove", move);
    window.addEventListener("keydown", wake);
    return () => { window.clearTimeout(idle); window.removeEventListener("pointermove", move); window.removeEventListener("keydown", wake); };
  }, [inline]);

  const state: PetMood = poked ? "happy" : mood !== "idle" ? mood : asleep ? "sleep" : "idle";
  const eyes = state === "sleep" ? "closed" : state === "happy" || state === "cheer" ? "smile" : "open";
  const w = size ?? (inline ? 44 : 84);
  const h = Math.round(w * 0.96);

  const body = (
    <button ref={ref} type="button" className={`pet pet-${state}`} aria-label="Ask the Get Me Deployed team"
      onClick={() => { setPoked(true); window.setTimeout(() => setPoked(false), 900); onOpen?.(); }}>
      <svg viewBox="0 0 100 96" width={w} height={h} aria-hidden>
        <ellipse className="pet-shadow" cx="50" cy="91" rx="27" ry="4" />
        <g className="pet-body">
          <g className="pet-sprout">
            <path className="pet-stem" d="M50 25 C50 18 51 14 54 11" />
            <path className="pet-leaf" d="M54 12 C58 2 72 2 76 7 C71 16 60 18 54 12 Z" />
          </g>
          <path className="pet-skin" d="M50 22 C73 22 86 43 86 63 C86 82 71 89 50 89 C29 89 14 82 14 63 C14 43 27 22 50 22 Z" />
          <ellipse className="pet-shine" cx="34" cy="41" rx="9" ry="6" transform="rotate(-30 34 41)" />
          <ellipse className="pet-cheek" cx="28" cy="68" rx="6" ry="3.6" />
          <ellipse className="pet-cheek" cx="72" cy="68" rx="6" ry="3.6" />
          <g transform={`translate(${eyes === "open" ? look.x : 0} ${eyes === "open" ? look.y : 0})`}>
            {eyes === "open" && <g className="pet-blink"><rect className="pet-eye" x="33" y="52" width="9" height="13" rx="4.5" /><rect className="pet-eye" x="58" y="52" width="9" height="13" rx="4.5" /></g>}
            {eyes === "smile" && <><path className="pet-line" d="M32 61 Q37.5 52 43 61" /><path className="pet-line" d="M57 61 Q62.5 52 68 61" /></>}
            {eyes === "closed" && <><path className="pet-line" d="M32 58 Q37.5 62 43 58" /><path className="pet-line" d="M57 58 Q62.5 62 68 58" /></>}
            <path className="pet-line" d={state === "cheer" || state === "happy" ? "M43 71 Q50 80 57 71" : state === "think" ? "M46 74 L54 74" : "M45 72 Q50 76 55 72"} />
          </g>
        </g>
        {state === "cheer" && <g className="pet-sparks"><circle cx="14" cy="26" r="3.5" fill="#f0c3c4" /><circle cx="88" cy="30" r="3" fill="#e4cf9f" /><circle cx="80" cy="14" r="2.5" fill="#d5e1f0" /></g>}
        {state === "sleep" && <text className="pet-zzz" x="76" y="24">z</text>}
      </svg>
    </button>
  );

  if (inline) return <span className="pet-inline">{body}</span>;
  return (
    <div className="pet-wrap">
      {message && <div className="pet-say" role="status" aria-live="polite">{message}</div>}
      {body}
    </div>
  );
}
