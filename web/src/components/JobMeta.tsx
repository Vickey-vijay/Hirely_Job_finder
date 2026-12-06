import { BookmarkSimple, Laptop, MapPin, Star } from "@phosphor-icons/react";

/**
 * Place and fit score as icons, so they can be found at a glance: a pin and the place, then a coloured score badge.
 * The words stay for screen readers. Colour is never the only signal: the number is always shown.
 */
export function FitBadge({ score }: { score: number }) {
  const tone = score >= 8 ? "good" : score >= 6 ? "ok" : "low";
  return (
    <span className={`fit-badge ${tone}`} role="img" aria-label={`Fit ${score} out of 10`}>
      <Star size={14} weight="fill" aria-hidden />{score}<small>/10</small>
    </span>
  );
}

export default function JobMeta({ location, remote, score, saved }: { location?: string | null; remote?: boolean; score: number; saved?: boolean }) {
  return (
    <span className="job-meta">
      <FitBadge score={score} />
      <span className="meta-place">
        {remote ? <Laptop size={16} aria-hidden /> : <MapPin size={16} weight="fill" aria-hidden />}
        <span>{remote ? "Remote" : location || "Location not stated"}</span>
      </span>
      {saved && <span className="meta-saved"><BookmarkSimple size={16} weight="fill" aria-hidden /><span className="sr-only">Saved</span></span>}
    </span>
  );
}
