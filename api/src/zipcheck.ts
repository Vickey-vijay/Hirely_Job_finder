/**
 * Reads a DOCX (zip) central directory without decompressing anything, so a zip bomb is refused before any parser runs.
 * Limits: total uncompressed size of all entries up to 20 MB, and at most 500 entries.
 */
const EOCD_SIG = 0x06054b50; // end of central directory record
const CEN_SIG = 0x02014b50; // central directory file header
export const DOCX_MAX_UNCOMPRESSED = 20 * 1024 * 1024;
export const DOCX_MAX_ENTRIES = 500;

/** Throws "unreadable_file", "docx_too_large" or "docx_too_complex". Returns normally when the archive is within limits. */
export function checkDocxZip(buf: Buffer): void {
  // The end record sits in the last 22 bytes unless a zip comment follows it (at most 65535 bytes).
  const searchFrom = Math.max(0, buf.length - (22 + 0xffff));
  let eocd = -1;
  for (let i = buf.length - 22; i >= searchFrom; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("unreadable_file");
  const entries = buf.readUInt16LE(eocd + 10);
  const cenOffset = buf.readUInt32LE(eocd + 16);
  // Zip64 markers: resumes never need them, so refuse rather than guess.
  if (entries === 0xffff || cenOffset === 0xffffffff) throw new Error("docx_too_complex");
  if (entries > DOCX_MAX_ENTRIES) throw new Error("docx_too_complex");

  let total = 0;
  let p = cenOffset;
  for (let n = 0; n < entries; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN_SIG) throw new Error("unreadable_file");
    total += buf.readUInt32LE(p + 24); // uncompressed size
    if (total > DOCX_MAX_UNCOMPRESSED) throw new Error("docx_too_large");
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    p += 46 + nameLen + extraLen + commentLen;
  }
}
