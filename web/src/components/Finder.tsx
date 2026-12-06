import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowUp, Bell, BookmarkSimple, Briefcase, ChatCircle, CheckCircle, CreditCard, FileText, Gear, MagnifyingGlass, MapPin, Receipt, ShieldCheck, Sparkle, Target, Ticket, UserCircle } from "@phosphor-icons/react";
import { findPlaces, PLACES } from "../finder";
import { Dialog } from "./app";

const ICONS: Record<string, typeof Bell> = {
  briefcase: Briefcase, bookmark: BookmarkSimple, check: CheckCircle, target: Target, file: FileText, pin: MapPin, user: UserCircle, bell: Bell,
  card: CreditCard, ticket: Ticket, spark: Sparkle, receipt: Receipt, chat: ChatCircle, gear: Gear, shield: ShieldCheck,
};
const POPULAR = ["jobs", "roles", "resume", "alerts-on", "plans", "mobile"].map((id) => PLACES.find((p) => p.id === id)!);

/** The magnifier in the header. Opens "Find anything": type what you want to do, in your own words, and go straight there. */
export function FinderButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = /input|textarea|select/i.test((e.target as HTMLElement)?.tagName ?? "");
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) { e.preventDefault(); setOpen(true); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <>
      <button type="button" className="finder-btn" onClick={() => setOpen(true)} aria-label="Find anything" data-t="nav-find">
        <MagnifyingGlass size={22} aria-hidden /><span>Find</span>
      </button>
      {open && <FinderDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function FinderDialog({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const nav = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const results = q.trim() ? findPlaces(q) : POPULAR;
  useEffect(() => { input.current?.focus(); }, []);
  const go = (to: string) => { onClose(); nav(to); };
  return (
    <Dialog labelledBy="finder-title" onClose={onClose} wide>
      <h2 id="finder-title">Find anything</h2>
      <p className="hx-hint">Type what you want to do, like "stop emails", "change phone" or "upload CV".</p>
      <input ref={input} className="hx-input" type="search" value={q} placeholder="What do you need?" aria-label="What do you need?" autoComplete="off"
        onChange={(e) => { setQ(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(a + 1, results.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && results[at]) { e.preventDefault(); go(results[at].to); }
        }} />
      <p className="hx-hint" role="status">{q.trim() ? (results.length ? `${results.length} found` : "Nothing found. Try another word, or open Contact for help.") : "Popular"}</p>
      <ul className="rows finder-list">
        {results.map((p, i) => {
          const Icon = ICONS[p.icon] ?? Gear;
          return (
            <li key={p.id}>
              <button type="button" className="item" aria-current={i === at ? "true" : undefined} onClick={() => go(p.to)} data-t="find-go">
                <span className="finder-row"><Icon size={26} aria-hidden /><span><b>{p.title}</b><br /><span className="hx-sub">{p.where}</span></span></span>
                <span className="end" aria-hidden>&rsaquo;</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!q.trim() && <p className="hx-hint">Tip: press / or Ctrl+K anywhere to open this.</p>}
    </Dialog>
  );
}

/** Back button for inner pages, and a button that jumps to the top after you have scrolled down. */
export function BackBar() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const root = ["/dashboard", "/jobs", "/ai", "/ask", "/account"].includes(pathname);
  if (root) return null;
  return (
    <div className="backbar">
      <button type="button" className="hx-pill quiet small" onClick={() => (window.history.length > 1 ? nav(-1) : nav("/account"))} data-t="nav-back">
        <ArrowLeft size={18} aria-hidden /> Back
      </button>
    </div>
  );
}

export function ScrollTop() {
  const [show, setShow] = useState(false);
  const { pathname, hash } = useLocation();
  // A new page starts at the top; a link with #section goes to that section.
  useEffect(() => {
    if (hash) { const t = window.setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" }), 60); return () => window.clearTimeout(t); }
    window.scrollTo({ top: 0 });
  }, [pathname, hash]);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 500);
    window.addEventListener("scroll", on, { passive: true });
    on();
    return () => window.removeEventListener("scroll", on);
  }, []);
  if (!show) return null;
  return (
    <button type="button" className="scroll-top" aria-label="Back to the top" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}>
      <ArrowUp size={22} weight="bold" aria-hidden />
    </button>
  );
}
