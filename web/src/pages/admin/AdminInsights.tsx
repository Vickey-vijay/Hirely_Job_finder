import { useEffect, useState } from "react";
import { api, errorText, fmtDate } from "../../api";
import { ErrorLine, Loading } from "../../components/app";
import { DataTable, Generic } from "./shared";

/** Feedback from users. Comments can hold personal data: they are shown only here, and deleted with the account. */
export function AdminFeedback() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.admin.feedback>>["rows"] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.admin.feedback(100).then((r) => setRows(r.rows)).catch((e) => setError(errorText(e))); }, []);
  const rated = rows ? rows.filter((r) => r.rating !== null) : [];
  const avg = rated.length ? (rated.reduce((s, r) => s + (r.rating ?? 0), 0) / rated.length).toFixed(1) : "-";
  return (
    <section className="hx-stack" aria-labelledby="fbk-title">
      <div className="hx-row">
        <h2 id="fbk-title" className="hx-h2">Feedback (latest 100)</h2>
        <a className="hx-press hx-pill quiet small" href={api.admin.feedbackCsvUrl} download>Download CSV</a>
      </div>
      <p className="hx-warnbox">Quote a comment publicly only if the person ticked consent. If the person received free access, say so next to the quote. Comments can contain personal data, so do not copy them into public posts as they are.</p>
      <ErrorLine msg={error} />
      {!rows && !error && <Loading label="Loading feedback" />}
      {rows && <p className="hx-sub">Average rating {avg} from {rated.length} rated responses. {rows.length} in all.</p>}
      {rows && (
        <div className="hx-scroll">
          <table className="hx-table">
            <thead><tr><th>Date</th><th>Problem</th><th>Rating</th><th>Comment</th><th>Page</th><th>Quote OK</th><th>Free access</th><th>Email</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={8}>No feedback yet.</td></tr>}
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{fmtDate(r.createdAt)}</td><td>{r.category ?? "-"}</td><td>{r.rating === null ? "-" : `${r.rating}/5`}</td><td>{r.comment || "-"}</td><td>{r.page || "-"}</td>
                  <td>{r.consentQuote ? "Yes" : "No"}</td><td>{r.freeAccess ? "Yes" : "No"}</td><td>{r.email ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Usage numbers, counts, funnel and revenue as plain tables. No charts. */
export function AdminAnalytics() {
  const [data, setData] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.admin.analytics().then(setData).catch((e) => setError(errorText(e))); }, []);
  return (
    <section className="hx-stack" aria-labelledby="an-title">
      <h2 id="an-title" className="hx-h2">Usage</h2>
      <p className="hx-hint">Only people who keep feature records on are counted in the active numbers. Server logs hold no names or emails and are kept 14 days.</p>
      <ErrorLine msg={error} />
      {!data && !error && <Loading label="Loading usage" />}
      {data && <Generic data={data} />}
    </section>
  );
}

export function AdminErrors() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.admin.errors>>["rows"] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.admin.errors().then((r) => setRows(r.rows)).catch((e) => setError(errorText(e))); }, []);
  return (
    <section className="hx-stack" aria-labelledby="err-title">
      <h2 id="err-title" className="hx-h2">Server and browser errors (latest 100)</h2>
      <p className="hx-hint">Server errors are the 5xx ones. Browser errors are scrubbed of emails and tokens and cut to 500 characters.</p>
      <ErrorLine msg={error} />
      {!rows && !error && <Loading label="Loading errors" />}
      {rows && <DataTable rows={rows as unknown as Record<string, unknown>[]} empty="No errors. Good." />}
    </section>
  );
}

export function AdminAudit() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.admin.audit>>["rows"] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.admin.audit(200).then((r) => setRows(r.rows)).catch((e) => setError(errorText(e))); }, []);
  return (
    <section className="hx-stack" aria-labelledby="aud-title">
      <h2 id="aud-title" className="hx-h2">Admin audit log</h2>
      <p className="hx-hint">Every grant, revoke, refund, licence batch and disable. Rows are never edited.</p>
      <ErrorLine msg={error} />
      {!rows && !error && <Loading label="Loading the audit log" />}
      {rows && <DataTable rows={rows as unknown as Record<string, unknown>[]} empty="No admin actions yet." />}
    </section>
  );
}
