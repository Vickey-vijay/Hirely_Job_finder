import { BackBar, FinderButton, ScrollTop } from "./Finder";
import Tour from "./Tour";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { Briefcase, ChatCircle, House, Sparkle, UserCircle } from "@phosphor-icons/react";
import { useAuth } from "../auth";
import { api, fmtDate, type Credits } from "../api";
import { setUsageConsent, usage } from "../telemetry";

/* ---------- Shared app state: toast, credits, usage consent ---------- */

type AppCtx = {
  toast: (msg: string) => void;
  credits: Credits | null;
  refreshCredits: () => Promise<void>;
};
const Ctx = createContext<AppCtx>(null!);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const [msg, setMsg] = useState("");
  const [credits, setCredits] = useState<Credits | null>(null);
  const toastTimer = useRef(0);
  const { pathname } = useLocation();

  const toast = useCallback((m: string) => {
    window.clearTimeout(toastTimer.current);
    setMsg(m);
    toastTimer.current = window.setTimeout(() => setMsg(""), 4000);
  }, []);
  const refreshCredits = useCallback(async () => {
    try { setCredits(await api.credits()); } catch { setCredits(null); }
  }, []);

  useEffect(() => { if (user) void refreshCredits(); else setCredits(null); }, [user, refreshCredits]);

  // Usage events: signed out, only the browser setting applies. Signed in, wait for the account's own switch.
  useEffect(() => {
    if (loading) return;
    if (!user) { setUsageConsent(true); return; }
    setUsageConsent(null);
    let live = true;
    api.launch.analyticsSettings().then((r) => { if (live) setUsageConsent(r.enabled); }).catch(() => { if (live) setUsageConsent(false); });
    return () => { live = false; };
  }, [user, loading]);

  useEffect(() => {
    usage("page_view");
    if (pathname === "/ai" || pathname === "/ask") usage("ai_open", pathname.slice(1));
    if (pathname === "/plans" || pathname === "/pricing") usage("plan_view", pathname.slice(1));
    document.getElementById("main")?.focus({ preventScroll: true });
    if (!window.location.hash) window.scrollTo(0, 0); // a link to a section (#coupon) keeps its place
  }, [pathname]);

  return (
    <Ctx.Provider value={{ toast, credits, refreshCredits }}>
      {children}
      <div role="status" aria-live="polite">{msg && <div className="hx-toast">{msg}</div>}</div>
    </Ctx.Provider>
  );
}

/** "50 AI credits left, until 5 Jan 2027." in one line. Nothing when there are no credits. */
export function CreditsLine({ credits }: { credits: Credits | null }) {
  if (!credits || credits.granted <= 0) return null;
  return <p className="hx-hint">{credits.remaining} AI credits left{credits.nearestExpiry ? `, until ${fmtDate(credits.nearestExpiry)}` : ""}.</p>;
}

/* ---------- The shared frame: five places, bottom tabs on phones ---------- */

const NAV = [
  { to: "/dashboard", label: "Home", Icon: House, also: [] as string[] },
  { to: "/jobs", label: "Jobs", Icon: Briefcase, also: [] },
  { to: "/ai", label: "AI tools", Icon: Sparkle, also: [] },
  { to: "/ask", label: "Ask", Icon: ChatCircle, also: [] },
  { to: "/account", label: "Account", Icon: UserCircle, also: ["/profile", "/plans", "/settings", "/receipts", "/admin"] },
];

export function Brand({ to, children = "Get Me Deployed" }: { to: string; children?: ReactNode }) {
  return <Link to={to} className="brand" data-t="nav-brand"><i aria-hidden />{children}</Link>;
}

export function AppFrame({ wide = false, labelledBy, children }: { wide?: boolean; labelledBy?: string; children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <header className="top">
        <Brand to="/dashboard" />
        <FinderButton />
        <nav className="nav app-nav" aria-label="Main">
          {NAV.map(({ to, label, Icon, also }) => {
            const inside = also.some((a) => pathname === a || pathname.startsWith(`${a}/`));
            return (
              <NavLink key={to} to={to} aria-current={inside ? "page" : undefined} data-t={`nav-${to.slice(1)}`}>
                <Icon size={24} weight={inside || pathname === to ? "fill" : "regular"} aria-hidden />
                <span>{label}</span>
              </NavLink>
            );
          })}
        </nav>
      </header>
      <BackBar />
      <main id="main" tabIndex={-1} className={`hx-main ${wide ? "wide" : ""}`} aria-labelledby={labelledBy}>{children}</main>
      <ScrollTop />
      <Tour />
    </>
  );
}

/** The admin site (ADMIN_HOST): only the admin screens, no member navigation. */
export function AdminFrame({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  const doSignOut = async () => { await signOut(); nav("/login", { replace: true }); };
  return (
    <>
      <header className="top">
        <span className="brand"><i aria-hidden />Get Me Deployed admin</span>
        <div className="hx-row">
          <span className="hx-hint">{user?.email}</span>
          {user && <button type="button" className="hx-pill quiet small" onClick={doSignOut}>Sign out</button>}
        </div>
      </header>
      <main id="main" tabIndex={-1} className="hx-main wide">{children}</main>
    </>
  );
}

/* ---------- Dialog for destructive or money actions ---------- */

/** Keeps focus on the dialog, closes it with Escape and gives focus back when it closes. */
export function Dialog({ labelledBy, onClose, wide = false, children }: { labelledBy: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
      if (e.key !== "Tab" || !ref.current) return;
      const items = [...ref.current.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], input:not(:disabled), textarea, select, summary")];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); before?.focus(); };
  }, []);
  return (
    <div className="hx-scrim" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} tabIndex={-1} className={`hx-dialog ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>{children}</div>
    </div>
  );
}

export function ConfirmDialog({ title, body, confirmLabel, danger = false, busy = false, onConfirm, onCancel }: {
  title: string; body: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Dialog labelledBy="confirm-title" onClose={() => { if (!busy) onCancel(); }}>
      <h2 id="confirm-title">{title}</h2>
      <div className="hx-sub">{body}</div>
      <div className="hx-row end">
        <button type="button" className="hx-pill quiet small" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className={`hx-pill small ${danger ? "danger" : ""}`} onClick={onConfirm} disabled={busy}>
          {busy ? <span className="hx-spin" aria-hidden /> : null} {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

/* ---------- Small shared helpers ---------- */

export function Loading({ label = "Loading" }: { label?: string }) {
  return <div className="hx-spinner" role="status"><span className="hx-spin" aria-hidden />{label}</div>;
}

export function ErrorLine({ msg }: { msg: string }) {
  return msg ? <p className="hx-error" role="alert">{msg}</p> : null;
}

/** One "show more" line. `hint` says what is inside, so people need not open it to know. */
export function More({ title, hint, open, id, t, children }: { title: string; hint?: ReactNode; open?: boolean; id?: string; t?: string; children: ReactNode }) {
  const { hash } = useLocation();
  const ref = useRef<HTMLDetailsElement>(null);
  // Arriving from "Find anything" with #id: open this section and bring it into view.
  useEffect(() => {
    if (id && hash === `#${id}` && ref.current) { ref.current.open = true; ref.current.scrollIntoView({ block: "start" }); }
  }, [hash, id]);
  return (
    <details className="more" id={id} open={open} ref={ref}>
      <summary onClick={() => { if (t) usage("click", t); }}><span>{title}{hint ? <small>{hint}</small> : null}</span></summary>
      <div className="body">{children}</div>
    </details>
  );
}
