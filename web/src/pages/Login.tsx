import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { GoogleLogin, GoogleOAuthProvider } from "@react-oauth/google";
import { useAuth } from "../auth";
import { useAccount } from "../account";
import { PublicFrame } from "../components/public";
import { ErrorLine } from "../components/app";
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
    if (!agreed) throw new Error("Tick the box to agree to the Terms and Privacy Policy first.");
    if (!credential) throw new Error("Google did not return a sign-in. Please try again.");
    await signInWithGoogle(credential);
    after();
  });

  const sendCode = (e?: FormEvent) => {
    e?.preventDefault();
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

  return (
    <PublicFrame>
      <div className="hx-sheet" style={{ maxWidth: 460, margin: "24px auto", width: "100%" }}>
        <div className="hx-stack">
          <h1 className="hx-h1">Sign in to Get Me Deployed</h1>
          <p className="hx-sub">No password to remember. Pick whichever is easier.</p>
        </div>

        <label className="hx-check">
          <input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setError(""); }} />
          <span>I agree to the <Link to="/terms" className="hx-link">Terms</Link> and <Link to="/privacy" className="hx-link">Privacy Policy</Link> (version {TERMS_VERSION}).</span>
        </label>
        <p className="hx-hint">
          We also record which features you use, linked to your account, to improve the product. We keep it 180 days and never sell it. You can turn it off any time in Settings. It is off if your browser asks not to be tracked.
        </p>

        {step === "choose" ? (
          <>
            {googleId && (
              <div style={{ display: "flex", justifyContent: "center", minHeight: 44, opacity: busy || !agreed ? 0.5 : 1, pointerEvents: busy || !agreed ? "none" : "auto" }}>
                <GoogleOAuthProvider clientId={googleId}>
                  <GoogleLogin
                    onSuccess={(r) => onGoogle(r.credential)}
                    onError={() => setError("Google sign-in was cancelled or blocked. Please try again.")}
                    theme="outline" shape="pill" size="large" text="continue_with" width="280"
                  />
                </GoogleOAuthProvider>
              </div>
            )}
            {googleId && emailLogin && <p className="hx-hint" style={{ textAlign: "center" }}>or</p>}
            {emailLogin && (
              <form onSubmit={sendCode} className="hx-stack">
                <label className="hx-field">
                  <span>Email address</span>
                  <input className="hx-input" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com"
                    value={email} onChange={(e) => setEmail(e.target.value)} required />
                </label>
                <button type="submit" className={`hx-press hx-pill block ${busy ? "is-busy" : ""}`} disabled={busy || !email || !agreed}>
                  {busy ? <span className="hx-spin" aria-hidden /> : null} {busy ? "Sending" : "Email me a code"}
                </button>
                {!agreed && <p className="hx-hint" style={{ textAlign: "center" }}>Tick the box above to continue.</p>}
              </form>
            )}
            {nothingOn && <p className="hx-notice">Sign-in is not switched on yet. The site owner needs to add a Google client ID or an email service.</p>}
          </>
        ) : (
          <form onSubmit={submitCode} className="hx-stack">
            <p className="hx-sub">We sent a 6-digit code to <b style={{ color: "var(--ink)" }}>{email}</b>. It expires in 10 minutes.</p>
            <label className="hx-field">
              <span>6-digit code</span>
              <input className="hx-input code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6}
                placeholder="------" value={code} autoFocus aria-invalid={!!error}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} required />
            </label>
            <button type="submit" className={`hx-press hx-pill block ${busy ? "is-busy" : ""}`} disabled={busy || code.length !== 6 || !agreed}>
              {busy ? <span className="hx-spin" aria-hidden /> : null} {busy ? "Checking" : "Sign in"}
            </button>
            <div className="hx-row">
              <button type="button" className="hx-press hx-link" onClick={() => { setStep("choose"); setError(""); }}>Use a different email</button>
              <button type="button" className="hx-press hx-link" disabled={cooldown > 0 || busy} onClick={() => sendCode()}>
                {cooldown > 0 ? `Send again in ${cooldown}s` : "Send again"}
              </button>
            </div>
          </form>
        )}
        <ErrorLine msg={error} />
      </div>
    </PublicFrame>
  );
}
