// News is a cache invalidation signal only. Never use headline text as an input to financial math.
const material = /\b(earnings|guidance|outlook|quarterly results|annual results|10-[kq]|8-k|restatement|merger|acqui(?:res?|sition)|buyback|share repurchase|stock split|dividend|bankruptcy|offering|profit warning|restructuring|regulatory approval)\b/i;
export function materialSince(rows: unknown, ticker: string, since: number, now: number): number | null {
  let latest: number | null = null;
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    if (typeof row?.datetime !== "number" || typeof row.headline !== "string" || typeof row.related !== "string") continue;
    const time = row.datetime * 1000;
    if (!(time > since && time <= now) || !material.test(row.headline)) continue;
    if (!row.related.toUpperCase().split(",").some((s: string) => s.trim().replace(/\./g, "-") === ticker)) continue;
    latest = Math.max(latest ?? 0, time);
  }
  return latest;
}
