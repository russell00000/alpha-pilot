// Market-implied equity risk premium (Damodaran's monthly implied ERP for the S&P 500), pure parser.
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Parses "Implied ERP on December 1, 2026 </strong>= 4.62%" from Damodaran's home page. Returns a decimal rate and ISO date. */
export function parseDamodaranErp(html: string): { rate: number; as_of: string } | null {
  const m = html.replace(/&nbsp;/g, " ").match(/Implied ERP on\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s*(?:<[^>]+>\s*)*=\s*([\d.]+)\s*(?:<[^>]+>\s*)*%/i);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].toLowerCase()), rate = Number(m[4]) / 100;
  if (month < 0 || !Number.isFinite(rate) || rate <= 0.01 || rate >= 0.15) return null;
  return { rate, as_of: `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}` };
}
