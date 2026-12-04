import { CLASSIFICATION as C, type CompanyType } from "./config.ts";
import { isNum, mean, stdDev } from "./stats.ts";

export interface YearRow { fiscal_year: number | null; period_end: string; revenue: number | null; ebit: number | null; fcf: number | null }
export interface Classification {
  type: CompanyType; rule: string;
  metrics: {
    years_used: number; fiscal_years: (number | null)[]; revenue_cagr: number | null; latest_growth: number | null;
    growth_std: number | null; margin_mean: number | null; margin_std: number | null; latest_ebit: number | null; latest_fcf: number | null;
    positive_fcf_years: number; fcf_years: number; revenue_decline_years: number; sic: number | null;
    /** Declines across the last C.cyclical_decline_window growth years (may span more than lookback_years). */
    cyclical_revenue_declines: number; largest_margin_drop: number | null;
  };
  checks: { type: CompanyType; matched: boolean; condition: string }[];
}

/** Years newest first. Pure and deterministic. */
export function classifyCompany(sic: number | null, years: YearRow[]): Classification {
  const rows = years.filter(y => isNum(y.revenue) && (y.revenue as number) > 0).slice(0, C.lookback_years);
  const chrono = [...rows].reverse();
  const growths = chrono.slice(1).map((y, i) => (y.revenue as number) / (chrono[i].revenue as number) - 1);
  const margins = rows.filter(y => isNum(y.ebit)).map(y => (y.ebit as number) / (y.revenue as number));
  const fcfs = rows.filter(y => isNum(y.fcf)).map(y => y.fcf as number);
  const n = rows.length;
  const wide = years.filter(y => isNum(y.revenue) && (y.revenue as number) > 0).slice(0, C.cyclical_decline_window + 1).reverse();
  const wideGrowths = wide.slice(1).map((y, i) => (y.revenue as number) / (wide[i].revenue as number) - 1);
  const chronoMargins = chrono.filter(y => isNum(y.ebit)).map(y => (y.ebit as number) / (y.revenue as number));
  const drops = chronoMargins.slice(1).map((m, i) => chronoMargins[i] - m);
  const metrics: Classification["metrics"] = {
    years_used: n, fiscal_years: rows.map(y => y.fiscal_year),
    revenue_cagr: n >= 2 ? ((rows[0].revenue as number) / (rows[n - 1].revenue as number)) ** (1 / (n - 1)) - 1 : null,
    latest_growth: growths.length ? growths[growths.length - 1] : null,
    growth_std: stdDev(growths), margin_mean: mean(margins), margin_std: stdDev(margins),
    latest_ebit: rows[0] && isNum(rows[0].ebit) ? rows[0].ebit : null, latest_fcf: rows[0] && isNum(rows[0].fcf) ? rows[0].fcf : null,
    positive_fcf_years: fcfs.filter(v => v > 0).length, fcf_years: fcfs.length,
    revenue_decline_years: growths.filter(g => g < 0).length, sic,
    cyclical_revenue_declines: wideGrowths.filter(g => g < 0).length, largest_margin_drop: drops.length ? Math.max(...drops) : null,
  };
  const m = metrics;
  const isFinancial = isNum(sic) && sic >= C.financial_sic[0] && sic <= C.financial_sic[1] && sic !== C.reit_sic;
  const isReit = sic === C.reit_sic;
  const enough = n >= C.min_years;
  const growthHigh = (m.revenue_cagr ?? -Infinity) >= C.high_growth_cagr;
  const growthOrLatestHigh = growthHigh || (m.latest_growth ?? -Infinity) >= C.high_growth_latest;
  const pct = (v: number) => `${(v * 100).toFixed(0)}%`;
  const checks: Classification["checks"] = [
    { type: "financial", matched: isFinancial, condition: `SIC ${C.financial_sic[0]}–${C.financial_sic[1]} excluding ${C.reit_sic}` },
    { type: "reit", matched: isReit, condition: `SIC ${C.reit_sic}` },
    // Cyclical is evaluated before the growth rules: a boom year must not make a memory/commodity business "high growth".
    { type: "cyclical", matched: enough && ((margins.length >= C.cyclical_min_margin_years && (m.margin_std ?? 0) >= C.margin_std_threshold && (m.largest_margin_drop ?? 0) >= C.cyclical_margin_drop)
        || m.cyclical_revenue_declines >= C.cyclical_min_revenue_declines),
      condition: `EBIT margin std dev ≥ ${pct(C.margin_std_threshold)} over ≥ ${C.cyclical_min_margin_years} years with a ≥ ${pct(C.cyclical_margin_drop)} year-over-year margin drop, or revenue down in ≥ ${C.cyclical_min_revenue_declines} of the last ${C.cyclical_decline_window} years` },
    { type: "unprofitable_growth", matched: enough && ((m.latest_ebit ?? 0) < 0 || (m.latest_fcf ?? 0) < 0) && growthOrLatestHigh,
      condition: `latest EBIT < 0 or latest FCF < 0, and revenue CAGR ≥ ${pct(C.high_growth_cagr)} or latest growth ≥ ${pct(C.high_growth_latest)}` },
    { type: "high_growth", matched: enough && growthOrLatestHigh && (m.latest_ebit ?? 0) > 0,
      condition: `revenue CAGR ≥ ${pct(C.high_growth_cagr)} (or latest growth ≥ ${pct(C.high_growth_latest)}) and positive latest EBIT` },
    { type: "stable_compounder", matched: enough && !growthHigh && m.growth_std !== null && m.growth_std < C.stable_growth_std_max
        && m.margin_std !== null && m.margin_std < C.margin_std_threshold && m.positive_fcf_years >= Math.min(C.stable_min_positive_fcf_years, n - 1) && m.fcf_years >= n - 1,
      condition: `revenue CAGR < ${pct(C.high_growth_cagr)}, growth std dev < ${pct(C.stable_growth_std_max)}, EBIT margin std dev < ${pct(C.margin_std_threshold)}, positive FCF in ≥ ${C.stable_min_positive_fcf_years} of ${C.lookback_years} years` },
  ];
  const hit = checks.find(c => c.matched);
  if (hit) return { type: hit.type, rule: hit.condition, metrics, checks };
  return { type: "mature", rule: enough ? "No other rule matched: mature (DCF + comps)" : `Fewer than ${C.min_years} annual revenue years: defaulted to mature`, metrics, checks };
}
