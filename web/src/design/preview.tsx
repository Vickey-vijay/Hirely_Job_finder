import ReactDOM from "react-dom/client";
import DashboardView, { type ViewJob } from "./DashboardView";

// Sample data for the design preview only. These companies are made up.
const mk = (id: string, title: string, company: string, mode: string, score: number, tags: string[]): ViewJob => ({
  id, title, company, mode, score, tags, location: tags[0], kind: /Intern/.test(title) ? "internship" : "job", url: "https://example.com", status: "new",
  why: ["The role title matches the job you want", "You have 6 of the 7 skills the posting asks for", "It is in a place you chose, or open to remote", "The experience it asks for fits your 3 years"],
  about: "Sample description. In the product this shows a short extract of the employer's posting, with the full text on the company's own page.",
});
const JOBS = [
  mk("1", "Frontend Developer", "Northwind Labs", "Remote", 9, ["India", "Bengaluru", "React"]),
  mk("2", "JavaScript Engineer", "Blue Harbor", "Hybrid", 8, ["India", "Pune", "TypeScript"]),
  mk("3", "UI Engineer", "Cedar Works", "On site", 8, ["Germany", "Berlin", "CSS"]),
  mk("4", "Full Stack Developer", "Lumen Pay", "Remote", 7, ["Worldwide", "Node.js"]),
  mk("5", "React Developer", "Orbit Health", "Hybrid", 6, ["India", "Chennai", "React"]),
  mk("6", "Web Developer", "Paper Kite", "Remote", 6, ["Canada", "Toronto", "Vue"]),
  mk("7", "Software Engineering Intern", "Northwind Labs", "Hybrid", 9, ["India", "Bengaluru", "Java"]),
  mk("8", "Frontend Intern", "Blue Harbor", "Remote", 8, ["India", "React"]),
];

ReactDOM.createRoot(document.getElementById("root")!).render(
  <DashboardView name="Arun" jobs={JOBS} credits={{ remaining: 428, total: 500, expires: "27 Feb 2027", spent: [{ label: "Chat", used: 41 }, { label: "Resume", used: 19 }, { label: "Picks", used: 12 }] }} />
);
