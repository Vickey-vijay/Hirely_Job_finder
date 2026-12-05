import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./auth";
import { useAccount } from "./account";
import { AdminFrame, Loading } from "./components/app";
import Landing from "./pages/Landing";
import Pricing from "./pages/Pricing";
import Account from "./pages/Account";
import Login from "./pages/Login";
import Onboarding from "./pages/Onboarding";
import Jobs from "./pages/Jobs";
import Home from "./pages/Home";
import AiResume from "./pages/AiResume";
import Ask from "./pages/Ask";
import Profile from "./pages/Profile";
import Plans from "./pages/Plans";
import { ReceiptList, ReceiptView } from "./pages/Receipts";
import Settings from "./pages/Settings";
import Admin from "./pages/Admin";
import About from "./pages/About";
import { Contact, Privacy, Refunds, Terms } from "./pages/Legal";

/**
 * Signed-in pages. Anyone who has not finished onboarding is sent to it first (except settings and plans).
 * On the admin site a signed-in person who is not an admin sees a short notice, not a redirect (that would loop).
 */
function Private({ children, onboarded = true, admin = false }: { children: JSX.Element; onboarded?: boolean; admin?: boolean }) {
  const { user, loading, signOut } = useAuth();
  const { account, loading: accLoading, config } = useAccount();
  const location = useLocation();
  const nav = useNavigate();
  if (loading || (user && accLoading)) return <Loading label="Opening Get Me Deployed" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (admin && !user.isAdmin) {
    if (config?.site?.onAdminHost) {
      return <AdminFrame><p className="hx-notice warn">This account is not an admin. Sign in with the owner's email to use this site.</p>
        <div><button type="button" className="hx-pill quiet" onClick={async () => { await signOut(); nav("/login", { replace: true }); }}>Sign out</button></div></AdminFrame>;
    }
    return <Navigate to="/dashboard" replace />;
  }
  if (onboarded && account && !account.profile.onboardedAt) return <Navigate to="/welcome" replace />;
  return children;
}

export default function App() {
  const { config, configReady } = useAccount();
  if (!configReady) return <Loading label="Opening Get Me Deployed" />;

  // The admin site (ADMIN_HOST): only sign-in and the admin screens. Anything else goes to the admin screens.
  if (config?.site?.onAdminHost) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/admin" element={<Private admin onboarded={false}><Admin /></Private>} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    );
  }

  // The main site. When ADMIN_HOST is set, the admin screens are not here at all: /admin goes to the home page.
  const adminOnOtherHost = !!config?.site?.adminHostConfigured;
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/about" element={<About />} />
      <Route path="/pricing" element={<Pricing />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/refunds" element={<Refunds />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/welcome" element={<Private onboarded={false}><Onboarding /></Private>} />
      <Route path="/profile" element={<Private><Profile /></Private>} />
      <Route path="/dashboard" element={<Private><Home /></Private>} />
      <Route path="/jobs" element={<Private><Jobs /></Private>} />
      <Route path="/ai" element={<Private><AiResume /></Private>} />
      <Route path="/ask" element={<Private><Ask /></Private>} />
      <Route path="/plans" element={<Private onboarded={false}><Plans /></Private>} />
      <Route path="/receipts" element={<Private onboarded={false}><ReceiptList /></Private>} />
      <Route path="/receipts/:id" element={<Private onboarded={false}><ReceiptView /></Private>} />
      <Route path="/account" element={<Private onboarded={false}><Account /></Private>} />
      <Route path="/settings" element={<Private onboarded={false}><Settings /></Private>} />
      <Route path="/admin" element={adminOnOtherHost ? <Navigate to="/" replace /> : <Private admin><Admin /></Private>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
