import { createHash, randomBytes } from "node:crypto";

/**
 * Random codes for launch licences and payment order codes.
 *  - Source: crypto.randomBytes. Alphabet of 32 characters (5 bits each) with no look-alikes (no 0, 1, I, L, O, U).
 *    Because 256 is a multiple of 32, every character is uniform.
 *  - A licence code is 16 characters = 80 bits, shown as XXXX-XXXX-XXXX-XXXX.
 *  - Only the SHA-256 hash of the normalised code is stored. The lookup is by hash, so no constant-time
 *    comparison is needed: a hash lookup reveals nothing useful about the stored value.
 */
/** Crockford base32: digits and letters without I, L, O, U. Exactly 32 symbols, so byte & 31 is always in range. */
export const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
if (B32.length !== 32) throw new Error("B32 must have 32 symbols");

export function randomBase32(n: number): string {
  let out = "";
  for (const b of randomBytes(n)) out += B32[b & 31];
  return out;
}

export function newLicenceCode(): string {
  const raw = randomBase32(16);
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

/** Order code for a manual payment, for example GMD-7K3QPX. Matched to one account and one product. */
export function newOrderCode(): string {
  return `GMD-${randomBase32(6)}`;
}

/** What the person typed, reduced to the canonical form: uppercase letters and digits only. */
export const normaliseCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "");

export const hashCode = (raw: string) => createHash("sha256").update(normaliseCode(raw)).digest("hex");

/** Codes are 16 characters from the alphabet. Anything else is rejected before a database lookup. */
export const LICENCE_RE = new RegExp(`^[${B32}]{16}$`);
