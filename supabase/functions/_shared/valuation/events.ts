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

// Only issuer tags from the upstream feed can schedule work. Never infer
// symbols from prose, accept browser-supplied stories, or store article text.
export function materialSignals(rows: unknown, now: number) {
  const latest = new Map<string, number>();
  if (!Array.isArray(rows)) return [];
  for (const row of rows) {
    if (typeof row?.related !== "string" || row.related.length > 256) continue;
    for (const raw of row.related.toUpperCase().split(",")) {
      const symbol = raw.trim().replaceAll(".", "-");
      if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(symbol) || symbol.length > 15) continue;
      const time = materialSince([row], symbol, latest.get(symbol) ?? now - 86400000, now);
      if (time !== null) latest.set(symbol, time);
    }
  }
  return [...latest].map(([symbol, time]) => ({symbol, event_at:new Date(time).toISOString()}));
}
