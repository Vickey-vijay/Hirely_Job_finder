import type { ReactNode } from "react";
import { fmtDate } from "../../api";

/** Keys that must never be shown in an admin table, even if a server row carries them. */
const HIDDEN = /hash|secret|token|password|cookie/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export function cell(v: unknown): ReactNode {
  if (v === null || v === undefined || v === "") return "-";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string" && ISO.test(v)) return `${fmtDate(v)} ${new Date(v).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}`;
  if (typeof v === "object") return <code style={{ fontSize: 12, overflowWrap: "anywhere" }}>{JSON.stringify(v)}</code>;
  return String(v);
}

/** A plain table built from whatever keys the server sends. Columns named in `hide` are left out. */
export function DataTable({ rows, hide = [], empty = "Nothing here yet.", action }: {
  rows: Record<string, unknown>[]; hide?: string[]; empty?: string;
  action?: (row: Record<string, unknown>) => ReactNode;
}) {
  if (rows.length === 0) return <p className="hx-sub">{empty}</p>;
  const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).filter((k) => !HIDDEN.test(k) && !hide.includes(k));
  return (
    <div className="hx-scroll">
      <table className="hx-table">
        <thead><tr>{keys.map((k) => <th key={k}>{label(k)}</th>)}{action && <th>Action</th>}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={String(r.id ?? i)}>
              {keys.map((k) => <td key={k}>{cell(r[k])}</td>)}
              {action && <td>{action(r)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Turns camelCase keys into words, for column titles. */
export function label(k: string): string {
  return k.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/** Shows any JSON-shaped server answer: numbers as a key-value grid, lists and nested objects as tables. */
export function Generic({ data, depth = 0 }: { data: unknown; depth?: number }): ReactNode {
  if (data === null || data === undefined) return <p className="hx-sub">No data.</p>;
  if (Array.isArray(data)) {
    if (data.length === 0) return <p className="hx-sub">None yet.</p>;
    if (data.every((x) => x && typeof x === "object" && !Array.isArray(x))) return <DataTable rows={data as Record<string, unknown>[]} />;
    return <ul className="hx-steps-inline">{data.map((x, i) => <li key={i}>{cell(x) as ReactNode}</li>)}</ul>;
  }
  if (typeof data === "object") {
    const entries = Object.entries(data as Record<string, unknown>).filter(([k]) => !HIDDEN.test(k));
    const flat = entries.filter(([, v]) => v === null || typeof v !== "object");
    const nested = entries.filter(([, v]) => v !== null && typeof v === "object");
    return (
      <div className="hx-stack" style={{ gap: 14 }}>
        {flat.length > 0 && (
          <div className="hx-kv">
            {flat.map(([k, v]) => (
              <div key={k}><b style={{ fontSize: 18 }}>{typeof v === "number" ? v.toLocaleString("en-IN") : (cell(v) as ReactNode)}</b><span>{label(k)}</span></div>
            ))}
          </div>
        )}
        {nested.map(([k, v]) => (
          <div key={k} className="hx-stack" style={{ gap: 8 }}>
            <h3 className="hx-h2" style={{ fontSize: 15 }}>{label(k)}</h3>
            {depth < 2 ? <Generic data={v} depth={depth + 1} /> : <code style={{ fontSize: 12 }}>{JSON.stringify(v)}</code>}
          </div>
        ))}
      </div>
    );
  }
  return <p>{String(data)}</p>;
}
