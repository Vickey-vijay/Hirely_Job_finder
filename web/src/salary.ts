/** Indian salaries are said in lakhs (LPA): 12 means 12,00,000 a year. People should not have to type the zeros. */
export const LAKH = 100_000;
export const inRupees = (lakhs: number) => Math.round(lakhs * LAKH);
export const toLakhs = (rupees: number | null | undefined) => (rupees ? String(Math.round((rupees / LAKH) * 100) / 100) : "");
/** "12,50,000" style grouping, as used in India. */
export const indian = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 0 });
export const lakhsPreview = (text: string) => {
  const n = Number(text);
  return text.trim() !== "" && Number.isFinite(n) && n > 0 ? `That is ₹${indian(inRupees(n))} a year.` : "";
};
