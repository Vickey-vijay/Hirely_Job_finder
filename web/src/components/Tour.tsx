import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import Pet from "../design/Pet";
import { usage } from "../telemetry";

/**
 * A first-visit tour on the home screen: the mascot walks the person through the few things they need, one spotlight at a
 * time. It shows once per device, can be skipped at any step, and can be replayed from Account or "Find anything".
 */
const KEY = "hirely-tour-done";
type Step = { target: string | null; title: string; text: string };
const STEPS: Step[] = [
  { target: null, title: "Welcome! I am Sprout", text: "I will show you around in under a minute. You can skip any time." },
  { target: '[data-t="home-open-jobs"]', title: "Your jobs", text: "This is the main one. Tap here to see the jobs that fit you, best first, each with a score out of 10." },
  { target: '[data-t="home-roles"]', title: "Change what you want", text: "Want a different role or city? Change it here, and your matches follow." },
  { target: '[data-t="home-alerts"]', title: "Alerts and email", text: "Choose how we tell you about new jobs. You can pause alerts here too." },
  { target: '[data-t="nav-find"]', title: "Lost? Search", text: "Type what you want, like \"change phone\" or \"stop emails\", and I will take you there." },
  { target: '[data-t="nav-account"]', title: "Your account", text: "Plans, receipts, settings and your profile all live here." },
];

export const replayTour = () => { try { localStorage.removeItem(KEY); } catch { /* storage can throw */ } window.dispatchEvent(new Event("hirely:tour")); };

export default function Tour() {
  const { pathname } = useLocation();
  const [on, setOn] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const finish = useCallback((how: "done" | "skip") => {
    try { localStorage.setItem(KEY, "1"); } catch { /* not remembered; fine */ }
    usage("click", how === "done" ? "tour-done" : "tour-skip");
    setOn(false);
  }, []);

  // Start once on the home screen, after its tiles have appeared.
  useEffect(() => {
    if (pathname !== "/dashboard") { setOn(false); return; }
    let seen = false;
    try { seen = localStorage.getItem(KEY) === "1"; } catch { seen = true; }
    const start = () => {
      const t = window.setInterval(() => { if (document.querySelector('[data-t="home-open-jobs"]')) { window.clearInterval(t); setI(0); setOn(true); } }, 300);
      window.setTimeout(() => window.clearInterval(t), 6000);
      return t;
    };
    let timer: number | undefined;
    if (!seen) timer = start();
    const again = () => { timer = start(); };
    window.addEventListener("hirely:tour", again);
    return () => { window.removeEventListener("hirely:tour", again); if (timer) window.clearInterval(timer); };
  }, [pathname]);

  const step = STEPS[i];
  const measure = useCallback(() => {
    if (!on) return;
    const el = step.target ? document.querySelector<HTMLElement>(step.target) : null;
    if (el) { el.scrollIntoView({ block: "center", behavior: "auto" }); setRect(el.getBoundingClientRect()); } else setRect(null);
  }, [on, step]);
  useLayoutEffect(() => { measure(); }, [measure]);
  useEffect(() => {
    if (!on) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") finish("skip"); };
    document.addEventListener("keydown", k);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure); document.removeEventListener("keydown", k); };
  }, [on, measure, finish]);

  // Put the bubble below the spotlight, or above it when there is no room; keep it on screen.
  useLayoutEffect(() => {
    if (!on || !bubble.current) return;
    const b = bubble.current.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    if (!rect) { setPos({ top: Math.max(16, (vh - b.height) / 2), left: Math.max(12, (vw - b.width) / 2) }); return; }
    const below = rect.bottom + 14 + b.height < vh;
    const top = below ? rect.bottom + 14 : Math.max(12, rect.top - 14 - b.height);
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - b.width / 2), vw - b.width - 12);
    setPos({ top, left });
  }, [on, rect, i]);

  if (!on) return null;
  const last = i === STEPS.length - 1;
  const pad = 6;
  return (
    <div className="tour" role="dialog" aria-label="Guided tour" aria-live="polite">
      {rect
        ? <div className="tour-spot" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
        : <div className="tour-dim" />}
      <div className="tour-bubble" ref={bubble} style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden" }}>
        <div className="tour-head"><Pet size={52} /><b>{step.title}</b></div>
        <p>{step.text}</p>
        <div className="hx-row between">
          <span className="hx-hint">{i + 1} of {STEPS.length}</span>
          <span className="hx-row">
            <button type="button" className="hx-pill quiet small" onClick={() => finish("skip")} data-t="tour-skip">Skip</button>
            {i > 0 && <button type="button" className="hx-pill quiet small" onClick={() => setI(i - 1)}>Back</button>}
            <button type="button" className="hx-pill small" autoFocus onClick={() => (last ? finish("done") : setI(i + 1))} data-t="tour-next">{last ? "Got it" : i === 0 ? "Show me" : "Next"}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
