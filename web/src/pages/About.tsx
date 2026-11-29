import { Link } from "react-router-dom";
import { useAccount } from "../account";
import { PublicFrame } from "../components/public";

/** About the service and who runs it. Business details come only from the server settings; nothing is invented here. */
export default function About() {
  const { config } = useAccount();
  const b = config?.business;
  const TBA = "To be published before launch";
  return (
    <PublicFrame>
      <div className="hx-sheet hx-doc">
        <h1 className="hx-h1">About Get Me Deployed</h1>
        <p>Get Me Deployed helps job seekers in India and abroad see the openings that fit their resume, without scrolling every board every day. We read your resume once, check company career boards for your niche, and score each new job from 1 to 10 with the reasons.</p>
        <h2>What we do not do</h2>
        <ul>
          <li>We are not an employer, a recruiter or a placement agency.</li>
          <li>We do not guarantee interviews or jobs. The score is our estimate.</li>
          <li>We do not apply to jobs for you. You apply on the company's own site.</li>
          <li>We do not charge you to apply, and we never ask for a fee for a job.</li>
        </ul>
        <h2>Where the jobs come from</h2>
        <p>Company career boards that we are connected to. We show the job, the company and a link to the original listing. Coverage grows as we add boards, and we say so when a niche is new to us.</p>
        <h2>Who runs Get Me Deployed</h2>
        <dl className="hx-dl">
          <div><dt><span>Business</span></dt><dd><span>{b?.name || "Get Me Deployed"}</span></dd></div>
          <div><dt><span>Address</span></dt><dd><span>{b?.address || TBA}</span></dd></div>
          <div><dt><span>Contact email</span></dt><dd><span>{b?.contactEmail || config?.supportEmail || TBA}</span></dd></div>
          <div><dt><span>Grievance officer</span></dt><dd><span>{b?.grievanceName || TBA}</span></dd></div>
        </dl>
        <p>Read our <Link to="/terms">Terms</Link>, <Link to="/privacy">Privacy Policy</Link>, <Link to="/refunds">Refund policy</Link>, or <Link to="/contact">contact us</Link>.</p>
      </div>
    </PublicFrame>
  );
}
