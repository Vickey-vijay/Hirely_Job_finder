import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { Briefcase, ChatCircleDots, CreditCard, GearSix, House, ShieldCheck, Sparkle, SignOut, UserCircle } from "@phosphor-icons/react";
import Pet, { type PetMood } from "../design/Pet";
import { useAuth } from "../auth";
import { useAccount } from "../account";
import { api, fmtDate, type Credits } from "../api";
import { FeedbackButton } from "./launch";

/* ---------- Shared app state: toast, pet mood, credits ---------- */

type AppCtx = {
  toast: (msg: string) => void;
  say: (mood: PetMood, msg?: string) => void;
  credits: Credits | null;
  refreshCredits: () => Promise<void>;
};
const Ctx = createContext<AppCtx>(null!);
export const useApp = () => useContext(Ctx);

/** Pet mood and speech change only on real events (called from the pages). */
export function AppProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [msg, setMsg] = useState("");
  const [pet, setPet] = useState<{ mood: PetMood; message?: string }>({ mood: "idle" });
  const [credits, setCredits] = useState<Credits | null>(null);
  const toastTimer = useRef(0);
  const petTimer = useRef(0);

  const toast = useCallback((m: string) => {
    window.clearTimeout(toastTimer.current);
    setMsg(m);
    toastTimer.current = window.setTimeout(() => setMsg(""), 2600);
  }, []);
  const say = useCallback((mood: PetMood, m?: string) => {
    window.clearTimeout(petTimer.current);
    setPet({ mood, message: m });
    petTimer.current = window.setTimeout(() => setPet({ mood: "idle" }), 4000);
  }, []);
  const refreshCredits = useCallback(async () => {
    try { setCredits(await api.credits()); } catch { setCredits(null); }
  }, []);

  useEffect(() => { if (user) void refreshCredits(); else setCredits(null); }, [user, refreshCredits]);

  return (
    <Ctx.Provider value={{ toast, say, credits, refreshCredits }}>
      {children}
      {msg && <div className="hx-toast" role="status" aria-live="polite">{msg}</div>}
      <PetSlot mood={pet.mood} message={pet.message} />
    </Ctx.Provider>
  );
}

/** The pet is shown on signed-in pages only; clicking it opens Ask the team. */
function PetSlot({ mood, message }: { mood: PetMood; message?: string }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const { say } = useApp();
  if (!user) return null;
  return <Pet mood={mood} message={message} onOpen={() => { say("happy", "I am here. Ask me about your matches or your resume."); nav("/ask"); }} />;
}

/* ---------- Credits ring and bar (rail on desktop, AI page on phones) ---------- */

const R = 52, C = 2 * Math.PI * R;
export function CreditRing({ remaining, granted, used }: { remaining: number; granted: number; used: number }) {
  const usedLen = granted > 0 ? (used / granted) * C : 0;
  return (
    <div className="hx-ring" role="img" aria-label={`${remaining} AI credits left of ${granted}`}>
      <svg width="116" height="116" viewBox="0 0 116 116" style={{ transform: "rotate(-90deg)" }} aria-hidden>
        <circle cx="58" cy="58" r={R} fill="none" stroke="rgba(128,128,128,.22)" strokeWidth="10" />
        {usedLen > 0 && <circle cx="58" cy="58" r={R} fill="none" stroke="var(--sand)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${Math.max(usedLen - 6, 0.1)} ${C}`} />}
      </svg>
      <b>{remaining}<small>credits left</small></b>
    </div>
  );
}

/** Used / remaining bar and expiry, from /api/credits. Nothing is shown when there are no credits. */
export function CreditsSummary({ credits, onRail = false }: { credits: Credits; onRail?: boolean }) {
  const used = credits.used;
  const pct = credits.granted > 0 ? Math.min(100, (used / credits.granted) * 100) : 0;
  return (
    <div>
      <div className="hx-barline" style={{ marginTop: onRail ? 10 : 0, color: onRail ? undefined : "var(--soft)" }}>
        <span>{used} used of {credits.granted}</span>
        <span>{credits.nearestExpiry ? `Ends ${fmtDate(credits.nearestExpiry)}` : ""}</span>
      </div>
      <div className="hx-bar" role="progressbar" aria-valuemin={0} aria-valuemax={credits.granted} aria-valuenow={used} aria-label="AI credits used" style={{ marginTop: 6 }}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/* ---------- The shared frame: rail on desktop, bottom bar on phones ---------- */

const NAV = [
  { to: "/dashboard", label: "Home", Icon: House },
  { to: "/jobs", label: "Jobs", Icon: Briefcase },
  { to: "/ai", label: "AI Resume", Icon: Sparkle },
  { to: "/ask", label: "Ask the team", Icon: ChatCircleDots },
  { to: "/profile", label: "Profile", Icon: UserCircle },
  { to: "/plans", label: "Plans", Icon: CreditCard },
  { to: "/settings", label: "Settings", Icon: GearSix },
] as const;

export function AppFrame({ variant = "wide", children }: { variant?: "jobs" | "wide"; children: ReactNode }) {
  const { user, signOut } = useAuth();
  const { account, config } = useAccount();
  const { credits } = useApp();
  const nav = useNavigate();
  const first = (user?.name || "there").split(/\s+/)[0];
  const sub = account?.subscription;
  const newCount = account?.matches.total ?? 0;

  const doSignOut = async () => {
    await signOut();
    nav("/", { replace: true });
  };

  // The admin link shows here only when ADMIN_HOST is not set. With a separate admin site, the main site has no admin link.
  const items = user?.isAdmin && !config?.site?.adminHostConfigured ? [...NAV, { to: "/admin", label: "Admin", Icon: ShieldCheck } as const] : NAV;

  return (
    <div className="hx">
      <div className={`hx-window ${variant}`}>
        <aside className="hx-rail" aria-label="Account and navigation">
          <div className="hx-me">
            <NavLink to="/profile" className="hx-press hx-avatar" aria-label="Open your profile">
              {user?.picture ? <img src={user.picture} alt="" referrerPolicy="no-referrer" /> : first.slice(0, 1).toUpperCase()}
            </NavLink>
            <h2>Hi, {first}!</h2>
            <p>{sub ? `${sub.planName} plan` : "No plan yet"} &middot; {newCount} new {newCount === 1 ? "match" : "matches"}</p>
          </div>
          <nav className="hx-nav" aria-label="Main">
            {items.map(({ to, label, Icon }) => (
              <NavLink key={to} to={to} className={`hx-press ${to === "/plans" || to === "/admin" ? "nav-extra" : ""}`}>
                <Icon size={20} weight="fill" aria-hidden />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
          <FeedbackButton />
          <div className="hx-credits">
            {credits && credits.granted > 0 ? (
              <>
                <CreditRing remaining={credits.remaining} granted={credits.granted} used={credits.used} />
                <CreditsSummary credits={credits} onRail />
                <button type="button" className="hx-press hx-pill" onClick={() => nav("/plans")}>Top up credits</button>
              </>
            ) : (
              <button type="button" className="hx-press hx-pill quiet" style={{ width: "100%", color: "#fff", background: "transparent", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.3)" }} onClick={() => nav("/plans")}>
                {sub ? "Get AI credits" : "Choose a plan"}
              </button>
            )}
            <div className="hx-logout">
              <button type="button" className="hx-press" onClick={doSignOut} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 16, background: "transparent", font: "700 14px Nunito, sans-serif", width: "100%" }}>
                <SignOut size={20} weight="fill" aria-hidden />Log out
              </button>
            </div>
          </div>
        </aside>
        {children}
      </div>
    </div>
  );
}

/** The admin site (ADMIN_HOST): only the admin screens, no member navigation and no feedback button. */
export function AdminFrame({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  const doSignOut = async () => { await signOut(); nav("/login", { replace: true }); };
  return (
    <div className="hx hx-adminhost">
      <div className="hx-admin-window">
        <header className="hx-admin-bar">
          <span className="hx-brand"><i aria-hidden />Get Me Deployed admin</span>
          <span className="hx-hint">{user?.email}</span>
          {user && <button type="button" className="hx-press hx-pill quiet small" onClick={doSignOut}>Sign out</button>}
        </header>
        {children}
      </div>
    </div>
  );
}

/* ---------- Dialog for destructive or money actions ---------- */

export function ConfirmDialog({ title, body, confirmLabel, danger = false, busy = false, onConfirm, onCancel }: {
  title: string; body: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <div className="hx-scrim" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}>
      <div className="hx-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title" className="hx-h2">{title}</h2>
        <div className="hx-sub">{body}</div>
        <div className="hx-row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="hx-press hx-pill quiet small" onClick={onCancel} disabled={busy}>Keep it</button>
          <button type="button" className={`hx-press hx-pill small ${danger ? "danger" : ""}`} onClick={onConfirm} disabled={busy}>
            {busy ? <span className="hx-spin" aria-hidden /> : null} {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Small shared helpers ---------- */

export function Loading({ label = "Loading" }: { label?: string }) {
  return <div className="hx-spinner" role="status"><span className="hx-spin" aria-hidden />{label}</div>;
}

export function ErrorLine({ msg }: { msg: string }) {
  return msg ? <p className="hx-error" role="alert">{msg}</p> : null;
}
