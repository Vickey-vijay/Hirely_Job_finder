/** Get Me Deployed's mascot as a small, still mark. Decorative only: never a control, never floating over content. */
export default function Pet({ size = 40 }: { size?: number }) {
  return <img className="pet" src="/favicon.svg" alt="" width={size} height={size} />;
}
