import { Link } from "react-router-dom";
import { useAccount } from "../account";
import { PublicFrame, supportAddress } from "../components/public";

/** About the service and who runs it. Business details come only from the server settings; nothing is invented here. */
export default function About() {
  const { config } = useAccount();
  const b = config?.business;
  const email = supportAddress(config);
  return (
    <PublicFrame>
      <article className="hx-doc hx-stack">
        <h1>About Get Me Deployed</h1>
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
          <div><dt>Business</dt><dd>{b?.name || "Get Me Deployed"}</dd></div>
          {b?.address && <div><dt>Address</dt><dd>{b.address}</dd></div>}
          <div><dt>Contact email</dt><dd><a href={`mailto:${email}`}>{email}</a></dd></div>
          {b?.grievanceName && <div><dt>Grievance officer</dt><dd>{b.grievanceName}</dd></div>}
        </dl>
        <p>Read our <Link to="/pricing">Pricing</Link>, <Link to="/terms">Terms</Link>, <Link to="/privacy">Privacy Policy</Link>, <Link to="/refunds">Refund policy</Link>, or <Link to="/contact">contact us</Link>.</p>
      </article>
    </PublicFrame>
  );
}
