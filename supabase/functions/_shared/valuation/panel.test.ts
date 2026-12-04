import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

// Snapshot written by scripts/valuation-panel.ts (live engine run across ~25 tickers).
const path = new URL("./panel.snapshot.json", import.meta.url);
const panel = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as { rows: any[] } : { rows: [] };
const finite = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v));

describe("valuation regression panel", () => {
  test("snapshot exists with rows", () => { expect(panel.rows.length).toBeGreaterThan(0); });
  for (const r of panel.rows.filter(r => !r.error)) {
    test(`${r.ticker}: finite numbers and |upside| ≤ 150% unless flagged`, () => {
      expect([r.fair_value, r.upside, r.price, ...r.methods.map((m: any) => m.value), ...r.methods.map((m: any) => m.weight)].every(finite)).toBe(true);
      if (r.upside !== null && Math.abs(r.upside) > 1.5) expect(r.flags.length).toBeGreaterThan(0);
      const w = r.methods.filter((m: any) => m.status === "used").reduce((s: number, m: any) => s + m.weight, 0);
      if (r.fair_value !== null) expect(w).toBeCloseTo(1, 9);
    });
  }
});
