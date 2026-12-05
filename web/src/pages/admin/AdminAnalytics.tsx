import { useEffect, useState, type ReactNode } from "react";
import { api, ApiError, errorText, rupees } from "../../api";
import { ErrorLine, Loading, More } from "../../components/app";
import { cell, Generic } from "./shared";

type Rows = Record<string, unknown>[];
type What = Parameters<typeof api.admin.telemetry>[0];

/** Loads one telemetry answer. A server without the route says so plainly. */
function Load<T>({ what, params, children }: { what: What; params?: Record<string, string>; children: (d: T) => ReactNode }) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.admin.telemetry<T>(what, params).then(setData)
      .catch((e) => setError(e instanceof ApiError && e.status === 404 ? "This server does not provide these numbers yet." : errorText(e)));
  }, [what]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <ErrorLine msg={error} />;
  return data ? <>{children(data)}</> : <Loading />;
}

/** A table with chosen columns, in order. Amounts in paise are shown as rupees. */
function Table({ rows, columns, empty = "Nothing yet." }: { rows: Rows; columns: [string, string][]; empty?: string }) {
  if (!rows?.length) return <p className="hx-sub">{empty}</p>;
  const show = (key: string, v: unknown): ReactNode => (key === "costPaise" ? `Rs ${(Number(v) / 100).toFixed(2)}` : cell(v));
  return (
    <div className="hx-scroll" tabIndex={0}>
      <table className="hx-table">
        <thead><tr>{columns.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{columns.map(([k]) => <td key={k}>{show(k, r[k])}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

const Numbers = ({ items }: { items: [string, ReactNode][] }) => (
  <div className="hx-kv">{items.map(([k, v]) => <div key={k}><b>{v}</b><span>{k}</span></div>)}</div>
);

const Csv = ({ table }: { table: "signins" | "ai" | "events" }) => <p><a className="hx-link" href={api.admin.telemetryCsvUrl(table)} download>Download CSV</a></p>;

/** A disclosure that loads its contents only once it has been opened. */
function Lazy({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const [seen, setSeen] = useState(false);
  return (
    <details className="more" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) setSeen(true); }}>
      <summary><span>{title}{hint && <small>{hint}</small>}</span></summary>
      <div className="body">{seen && children}</div>
    </details>
  );
}

export function AdminAnalytics() {
  return (
    <section className="hx-stack" aria-labelledby="an-title">
      <h2 id="an-title">Active people</h2>
      <p className="hx-hint">Signed in and opened the app that day (India time). People with usage records off are not counted.</p>
      <Load<{ dau: number; wau: number; mau: number; daily: Rows }> what="actives">
        {(d) => (
          <>
            <Numbers items={[["Today", d.dau], ["Last 7 days", d.wau], ["Last 30 days", d.mau]]} />
            <More title="Day by day: new and returning">
              <Table rows={[...d.daily].reverse()} columns={[["day", "Day"], ["active", "Active"], ["new", "New"], ["returning", "Returning"]]} />
            </More>
          </>
        )}
      </Load>

      <div className="more-list">
        <Lazy title="Returning users" hint="By week of sign-up">
          <Load<{ rows: Rows }> what="retention">
            {(d) => <Table rows={d.rows} columns={[["weekStart", "Week of"], ["signups", "Sign-ups"], ["activeDays1to7", "Back in days 1 to 7"], ["activeDays8to30", "Back in days 8 to 30"]]} />}
          </Load>
        </Lazy>
        <Lazy title="Sign-in log" hint="Latest 100, with IP address">
          <Load<{ rows: Rows }> what="signins" params={{ limit: "100" }}>
            {(d) => <Table rows={d.rows} columns={[["createdAt", "When"], ["outcome", "Result"], ["method", "Method"], ["reason", "Reason"], ["email", "Email"], ["ip", "IP address"], ["browser", "Browser"], ["os", "System"]]} />}
          </Load>
          <Csv table="signins" />
        </Lazy>
        <Lazy title="Top buttons" hint="Last 30 days">
          <Load<{ rows: Rows }> what="buttons">
            {(d) => <Table rows={d.rows} columns={[["el", "Button"], ["route", "Page"], ["clicks", "Presses"]]} empty="No presses recorded yet." />}
          </Load>
          <Csv table="events" />
        </Lazy>
        <Lazy title="AI usage and cost" hint="Last 30 days">
          <Load<{ byDay: Rows; byFeature: Rows; byUser: Rows }> what="ai">
            {(d) => (
              <>
                <Numbers items={[
                  ["Calls", d.byDay.reduce((s, r) => s + Number(r.calls), 0)],
                  ["Estimated cost", rupees(d.byDay.reduce((s, r) => s + Number(r.costPaise), 0))],
                ]} />
                <h3>By tool</h3>
                <Table rows={d.byFeature} columns={[["feature", "Tool"], ["calls", "Calls"], ["tokens", "Tokens"], ["costPaise", "Cost"]]} />
                <h3>By person</h3>
                <Table rows={d.byUser} columns={[["email", "Email"], ["calls", "Calls"], ["tokens", "Tokens"], ["costPaise", "Cost"]]} />
                <h3>By day</h3>
                <Table rows={d.byDay} columns={[["day", "Day"], ["calls", "Calls"], ["costPaise", "Cost"]]} />
              </>
            )}
          </Load>
          <Csv table="ai" />
        </Lazy>
        <Lazy title="Pages and sign-up steps" hint="Last 30 days">
          <Load<Record<string, number>> what="funnel">
            {(d) => <Numbers items={[["Page views", d.pageViews], ["Plan views", d.planViews], ["AI tool opens", d.aiOpens], ["Sign-ups started", d.signupStarts], ["Sign-ups", d.signups], ["Finished set-up", d.onboarded]]} />}
          </Load>
          <Load<{ byRoute: Rows }> what="pageviews">
            {(d) => <Table rows={d.byRoute} columns={[["route", "Page"], ["views", "Views"]]} />}
          </Load>
        </Lazy>
        <Lazy title="Other counts" hint="Funnel, features and revenue">
          <OtherCounts />
        </Lazy>
      </div>
    </section>
  );
}

/** The earlier analytics answer: whatever the server sends, as numbers and tables. */
function OtherCounts() {
  const [data, setData] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.admin.analytics().then(setData).catch((e) => setError(errorText(e))); }, []);
  if (error) return <ErrorLine msg={error} />;
  return data ? <Generic data={data} /> : <Loading label="Loading usage" />;
}
