import { parentPort, workerData } from "node:worker_threads";

/**
 * Runs PDF and DOCX text extraction off the main thread (see resume.ts). A hang is stopped by the parent's timeout,
 * and a crash only ends this worker, so the API keeps serving.
 */
export const MAX_PDF_PAGES = 40;

type Job = { kind: "pdf" | "docx"; buf: Uint8Array };

async function run({ kind, buf }: Job): Promise<string> {
  const data = Buffer.from(buf);
  if (kind === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(data));
    if (pdf.numPages > MAX_PDF_PAGES) throw new Error("pdf_too_long");
    return (await extractText(pdf, { mergePages: true })).text;
  }
  const mammoth = (await import("mammoth")).default;
  return (await mammoth.extractRawText({ buffer: data })).value;
}

if (parentPort && workerData) {
  run(workerData as Job)
    .then((text) => parentPort!.postMessage({ ok: true, text }))
    .catch((e: Error) => parentPort!.postMessage({ ok: false, error: e.message }));
}
