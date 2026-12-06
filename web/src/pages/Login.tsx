import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { GoogleLogin, GoogleOAuthProvider } from "@react-oauth/google";
import { useAuth } from "../auth";
import { useAccount } from "../account";
import { PublicFrame } from "../components/public";
import { ErrorLine, More } from "../components/app";
import { usage } from "../telemetry";
import { TERMS_VERSION } from "../terms";

const COOLDOWN = 30;

export default function Login() {
  const { user, signInWithGoogle, requestEmailCode, verifyEmailCode } = useAuth();
  const { config } = useAccount();
  const nav = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const googleId = config?.googleClientId ?? "";
  const emailLogin = config?.emailLogin ?? false;
  const [step, setStep] = useState<"choose" | "code">("choose");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [agreed, setAgreed] = useState(false); // Terms and Privacy: recorded at sign-in, never pre-ticked

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (user) return <Navigate to={from && from.startsWith("/") ? from : "/dashboard"} replace />;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const after = () => nav(from && from.startsWith("/") ? from : "/dashboard", { replace: true });

  const onGoogle = (credential?: string) => run(async () => {
    if (!agreed) throw new Error("Tick the box first: 18 or older, and you agree to the Terms and Privacy Policy.");
    usage("signup_start", "login-google");
    if (!credential) throw new Error("Google did not return a sign-in. Please try again.");
    await signInWithGoogle(credential);
    after();
  });

  const sendCode = (e?: FormEvent) => {
    e?.preventDefault();
    usage("signup_start", "login-email");
    return run(async () => {
      await requestEmailCode(email.trim());
      setStep("code");
      setCode("");
      setCooldown(COOLDOWN);
    });
  };

  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => {
      await verifyEmailCode(email.trim(), code);
      after();
    });
  };

  const nothingOn = config && !googleId && !emailLogin;

  // Google draws its own button. Use Google's dark style when the page is dark, so it does not sit on the page as a white box.
  const readDark = () => {
    const t = document.documentElement.getAttribute("data-theme");
    return t ? t === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  };
  const [dark, setDark] = useState(readDark);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => setDark(readDark());
    mq.addEventListener("change", on);
    const mo = new MutationObserver(on);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => { mq.removeEventListener("change", on); mo.disconnect(); };
  }, []);

  return (
    <PublicFrame>
      <div className="page-head">
        <h1>Sign in</h1>
        <p className="lead">No password. New here? The same steps create your account.</p>
      </div>

      <div className="hx-stack">
        {step === "choose" ? (
          <>
            <label className="hx-check">
              <input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setError(""); }} />
              <span>I am 18 or older, and I agree to the <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link> (version {TERMS_VERSION}).</span>
            </label>
            {emailLogin && (
              <form onSubmit={sendCode} className="hx-stack">
                <label className="hx-field">
                  <span>Email address</span>
                  <input className="hx-input" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com"
                    value={email} onChange={(e) => setEmail(e.target.value)} required />
                </label>
                <button type="submit" className="hx-pill block" disabled={busy || !email || !agreed} data-t="login-send-code">
                  {busy ? <span className="hx-spin" aria-hidden /> : null} {busy ? "Sending" : "Email me a code"}
                </button>
                {!agreed && <p className="hx-hint">Tick the box above to continue.</p>}
              </form>
            )}
            {googleId && emailLogin && <p className="hx-hint">or</p>}
            {googleId && (
              <div style={{ minHeight: 44, opacity: busy || !agreed ? 0.5 : 1, pointerEvents: busy || !agreed ? "none" : "auto" }}>
                <GoogleOAuthProvider clientId={googleId}>
                  <GoogleLogin
                    key={dark ? "dark" : "light"}
                    onSuccess={(r) => onGoogle(r.credential)}
                    onError={() => setError("Google sign-in was cancelled or blocked. Please try again.")}
                    theme={dark ? "filled_black" : "outline"} size="large" text="continue_with" shape="rectangular" logo_alignment="left" width={String(Math.min(360, Math.max(200, window.innerWidth - 56)))}
                  />
                </GoogleOAuthProvider>
              </div>
            )}
            {nothingOn && <p className="hx-notice">Sign-in is not switched on yet. Please try again later.</p>}
          </>
        ) : (
          <form onSubmit={submitCode} className="hx-stack">
            <p>We sent a 6-digit code to <b>{email}</b>. It expires in 10 minutes.</p>
            <label className="hx-field">
              <span>6-digit code</span>
              <input className="hx-input code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6}
                value={code} autoFocus aria-invalid={!!error}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} required />
            </label>
            <button type="submit" className="hx-pill block" disabled={busy || code.length !== 6 || !agreed} data-t="login-verify">
              {busy ? <span className="hx-spin" aria-hidden /> : null} {busy ? "Checking" : "Sign in"}
            </button>
            <div className="hx-row between">
              <button type="button" className="hx-link" onClick={() => { setStep("choose"); setError(""); }}>Use a different email</button>
              <button type="button" className="hx-link" disabled={cooldown > 0 || busy} onClick={() => sendCode()}>
                {cooldown > 0 ? `Send again in ${cooldown}s` : "Send again"}
              </button>
            </div>
          </form>
        )}
        <ErrorLine msg={error} />
      </div>

      <div className="more-list">
        <More title="What we record when you use the site">
          <p>Which pages you open and which buttons you press, never what you type. For security we also keep a log of sign-ins, with the time and IP address.
            You can switch usage records off in Account, and they are off if your browser asks not to be tracked. <Link to="/privacy">Privacy Policy</Link></p>
        </More>
      </div>
    </PublicFrame>
  );
}
