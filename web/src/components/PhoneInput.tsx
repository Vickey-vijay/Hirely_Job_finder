import { useId } from "react";

/** Country codes people are most likely to need. India first, and the default. */
const CODES: [string, string][] = [
  ["+91", "India"], ["+1", "United States / Canada"], ["+44", "United Kingdom"], ["+971", "United Arab Emirates"], ["+65", "Singapore"],
  ["+61", "Australia"], ["+64", "New Zealand"], ["+49", "Germany"], ["+33", "France"], ["+31", "Netherlands"], ["+353", "Ireland"],
  ["+41", "Switzerland"], ["+46", "Sweden"], ["+34", "Spain"], ["+39", "Italy"], ["+966", "Saudi Arabia"], ["+974", "Qatar"],
  ["+60", "Malaysia"], ["+81", "Japan"], ["+852", "Hong Kong"], ["+94", "Sri Lanka"], ["+977", "Nepal"], ["+880", "Bangladesh"], ["+92", "Pakistan"],
];
const BY_LENGTH = [...CODES].sort((a, b) => b[0].length - a[0].length);

/** Splits "+919876543210" into its code and the rest. No code, or an unknown one, means +91. */
export function splitPhone(value: string): { code: string; rest: string } {
  const v = value.replace(/[\s\-.()]/g, "");
  if (v.startsWith("+")) {
    const hit = BY_LENGTH.find(([c]) => v.startsWith(c));
    if (hit) return { code: hit[0], rest: v.slice(hit[0].length) };
    return { code: "other", rest: v };
  }
  return { code: "+91", rest: v.replace(/^0+/, "") };
}

/**
 * Mobile number with a country code you can change. India (+91) is the default. The value handed back is the
 * full international number ("+919876543210"), or "" when no digits are typed, so the rest of the form is unchanged.
 */
export default function PhoneInput({ value, onChange, label = "Mobile number" }: { value: string; onChange: (v: string) => void; label?: string }) {
  const id = useId();
  const { code, rest } = splitPhone(value);
  const set = (c: string, digits: string) => {
    const d = digits.replace(/\D/g, "").replace(/^0+/, "").slice(0, 14);
    onChange(d ? (c === "other" ? `+${d}` : `${c}${d}`) : "");
  };
  // Typing or pasting a full "+44 7700..." number in the box switches the code by itself.
  const typed = (raw: string) => {
    if (raw.trim().startsWith("+")) { const s = splitPhone(raw); set(s.code, s.rest.replace(/^\+/, "")); if (s.code === "other") onChange(raw.replace(/[^\d+]/g, "").slice(0, 16)); return; }
    set(code, raw);
  };
  return (
    <div className="phone">
      <label htmlFor={`${id}-n`} className="sr-only">{label}</label>
      <select className="hx-input phone-code" aria-label="Country code" value={code} onChange={(e) => set(e.target.value, rest.replace(/^\+/, ""))}>
        {CODES.map(([c, n]) => <option key={c} value={c}>{c} {n}</option>)}
        {code === "other" && <option value="other">Other</option>}
      </select>
      <input id={`${id}-n`} className="hx-input phone-num" type="tel" inputMode="tel" autoComplete="tel-national" value={code === "other" ? value : rest}
        placeholder={code === "+91" ? "98765 43210" : "Phone number"} onChange={(e) => typed(e.target.value)} />
    </div>
  );
}
