import type { ReactNode } from "react";

export type Choice = { value: string; label: string; group?: string };

/**
 * A long list of choices under headings (fields, regions), so nobody scrolls one endless list. Each heading opens
 * and closes, shows how many are chosen inside it, and opens by itself when it holds a choice, a search match, or
 * is the first heading. Chosen items are also listed on top so they can be removed without hunting.
 */
export default function GroupedChoices({ options, chosen, onPick, filter = "", disabled = false, label, showChosen = true }: {
  options: Choice[]; chosen: string[]; onPick: (value: string) => void; filter?: string; disabled?: boolean; label: string; showChosen?: boolean;
}) {
  const q = filter.trim().toLowerCase();
  const nameOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const groups: [string, Choice[]][] = [];
  for (const o of options) {
    if (q && !o.label.toLowerCase().includes(q)) continue;
    const g = o.group ?? "More";
    let entry = groups.find(([n]) => n === g);
    if (!entry) { entry = [g, []]; groups.push(entry); }
    entry[1].push(o);
  }
  const chip = (o: Choice): ReactNode => (
    <button key={o.value} type="button" className="hx-chip" aria-pressed={chosen.includes(o.value)} disabled={disabled} onClick={() => onPick(o.value)}>{o.label}</button>
  );
  return (
    <div className="hx-stack tight" role="group" aria-label={label}>
      {showChosen && chosen.length > 0 && (
        <div className="grp-chosen">
          <span className="hx-hint">Chosen. Tap to remove.</span>
          <div className="hx-chips">
            {chosen.map((v) => (
              <button key={v} type="button" className="hx-chip" aria-pressed="true" disabled={disabled} onClick={() => onPick(v)} aria-label={`Remove ${nameOf(v)}`}>{nameOf(v)} <span aria-hidden>&times;</span></button>
            ))}
          </div>
        </div>
      )}
      {groups.length === 0 && <p className="hx-hint">Nothing matches. You can type your own below.</p>}
      <div className="grp-list">
        {groups.map(([name, items], i) => {
          const picked = items.filter((o) => chosen.includes(o.value)).length;
          return (
            <details key={name + (q ? "q" : "")} className="grp" open={!!q || picked > 0 || i === 0}>
              <summary><span>{name}</span><span className="hx-hint">{picked ? `${picked} chosen of ${items.length}` : items.length}</span></summary>
              <div className="hx-chips">{items.map(chip)}</div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
