import { Link, useNavigate } from "react-router-dom";
import { useAccount } from "../account";
import { useAuth } from "../auth";
import { AppFrame, CreditsLine, useApp } from "../components/app";
import { FeedbackButton } from "../components/launch";
import { supportAddress } from "../components/public";

/** Everything that is not Home, Jobs, AI tools or Ask. */
export default function Account() {
  const { user, signOut } = useAuth();
  const { account, config } = useAccount();
  const { credits } = useApp();
  const nav = useNavigate();
  const sub = account?.subscription;
  const support = supportAddress(config);

  const rows: { to: string; title: string; hint: string; t: string }[] = [
    { to: "/profile", title: "Your profile", hint: account?.profile.roles.join(", ") || "Roles, resume, skills and places", t: "account-profile" },
    { to: "/plans", title: "Plans and payment", hint: sub ? `${sub.planName} plan` : "No plan yet", t: "account-plans" },
    { to: "/receipts", title: "Receipts", hint: "What you have paid", t: "account-receipts" },
    { to: "/settings", title: "Alerts and settings", hint: "Email, Telegram, privacy, delete account", t: "account-settings" },
    // The admin link shows here only when there is no separate admin site.
    ...(user?.isAdmin && !config?.site?.adminHostConfigured ? [{ to: "/admin", title: "Admin", hint: "Owner screens", t: "account-admin" }] : []),
    { to: "/contact", title: "Help and contact", hint: support, t: "account-help" },
  ];

  return (
    <AppFrame labelledBy="acc-title">
      <div className="page-head">
        <h1 id="acc-title">Account</h1>
        <p className="hx-sub">{user?.name}, {user?.email}</p>
        <CreditsLine credits={credits} />
      </div>
      <ul className="rows">
        {rows.map((r) => (
          <li key={r.to}>
            <Link to={r.to} className="item" data-t={r.t}>
              <span><b>{r.title}</b></span>
              <span className="hx-sub">{r.hint}</span>
              <span className="end" aria-hidden>&rsaquo;</span>
            </Link>
          </li>
        ))}
        <li>
          <Link to="/dashboard?tour=1" className="item" data-t="account-tour"><span><b>Show me around</b></span><span className="hx-sub">A one-minute tour with Sprout</span><span className="end" aria-hidden>&rsaquo;</span></Link>
        </li>
        <li>
          <FeedbackButton className="item" label={<><span><b>Tell us what was hard</b></span><span className="hx-sub">A few words is enough</span><span className="end" aria-hidden>&rsaquo;</span></>} />
        </li>
      </ul>
      <div><button type="button" className="hx-pill quiet" onClick={async () => { await signOut(); nav("/", { replace: true }); }} data-t="account-signout">Sign out</button></div>
    </AppFrame>
  );
}
