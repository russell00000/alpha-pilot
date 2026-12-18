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
    /** Separate EBIT-margin drawdowns ≥ cyclical_drawdown_pp from a prior peak over the last cyclical_drawdown_years margins. */
    margin_drawdowns: number; latest_margin: number | null; peak_margin: number | null; cyclicality_risk: boolean;
  };
  checks: { type: CompanyType; matched: boolean; condition: string }[];
  /** Plain-English flags shown in "How we valued" (e.g. cyclicality risk). */
  flags: string[];
  /** Set when hysteresis kept the previous classification. */
  hysteresis?: { raw_type: CompanyType; prior_year_type: CompanyType | null; previous: CompanyType | null; held: boolean; note: string } | null;
}

/** Count separate drawdowns: margin falls ≥ dd below the running peak; it ends when margin recovers to within `recovery` of that peak (or sets a new one). */
export function countMarginDrawdowns(chronoMargins: number[], dd: number, recovery: number): number {
  let peak = -Infinity, inDd = false, count = 0;
  for (const m of chronoMargins) {
    if (m >= peak) { peak = m; inDd = false; continue; }
    if (inDd && m >= peak - recovery) { inDd = false; peak = Math.max(peak, m); continue; }
    if (!inDd && m <= peak - dd) { inDd = true; count++; }
  }
  return count;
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
  const longRows = years.filter(y => isNum(y.revenue) && (y.revenue as number) > 0).slice(0, C.cyclical_drawdown_years).reverse();
  const longMargins = longRows.filter(y => isNum(y.ebit)).map(y => (y.ebit as number) / (y.revenue as number));
  const margin_drawdowns = countMarginDrawdowns(longMargins, C.cyclical_drawdown_pp, C.drawdown_recovery_pp);
  const latest_margin = longMargins.length ? longMargins[longMargins.length - 1] : null;
  const peak_margin = longMargins.length ? Math.max(...longMargins) : null;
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
    margin_drawdowns, latest_margin, peak_margin, cyclicality_risk: false,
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
    { type: "cyclical", matched: sic !== null && C.commodity_sics.includes(sic), condition: "Oil and gas production or petroleum refining: use through-cycle profits" },
    // Cyclical = repeated downturns, evaluated before the growth rules. A single down year or a one-way margin step-up is not a cycle.
    { type: "cyclical", matched: enough && (m.cyclical_revenue_declines >= C.cyclical_min_revenue_declines || m.margin_drawdowns >= C.cyclical_min_drawdowns),
      condition: `revenue down in ≥ ${C.cyclical_min_revenue_declines} of the last ${C.cyclical_decline_window} years, or ≥ ${C.cyclical_min_drawdowns} separate EBIT-margin drawdowns of ≥ ${pct(C.cyclical_drawdown_pp)} from a prior peak in the last ${C.cyclical_drawdown_years} years` },
    { type: "unprofitable_growth", matched: enough && ((m.latest_ebit ?? 0) < 0 || (m.latest_fcf ?? 0) < 0) && growthOrLatestHigh,
      condition: `latest EBIT < 0 or latest FCF < 0, and revenue CAGR ≥ ${pct(C.high_growth_cagr)} or latest growth ≥ ${pct(C.high_growth_latest)}` },
    { type: "high_growth", matched: enough && growthOrLatestHigh && (m.latest_ebit ?? 0) > 0,
      condition: `revenue CAGR ≥ ${pct(C.high_growth_cagr)} (or latest growth ≥ ${pct(C.high_growth_latest)}) and positive latest EBIT` },
    { type: "stable_compounder", matched: enough && !growthHigh && m.growth_std !== null && m.growth_std < C.stable_growth_std_max
        && m.margin_std !== null && m.margin_std < C.margin_std_threshold && m.positive_fcf_years >= Math.min(C.stable_min_positive_fcf_years, n - 1) && m.fcf_years >= n - 1,
      condition: `revenue CAGR < ${pct(C.high_growth_cagr)}, growth std dev < ${pct(C.stable_growth_std_max)}, EBIT margin std dev < ${pct(C.margin_std_threshold)}, positive FCF in ≥ ${C.stable_min_positive_fcf_years} of ${C.lookback_years} years` },
  ];
  const hit = checks.find(c => c.matched);
  const flags: string[] = [];
  const downturns = Math.max(m.cyclical_revenue_declines, m.margin_drawdowns);
  if (hit?.type === "high_growth" && downturns === 1 && (m.revenue_cagr ?? 0) >= C.cyclicality_risk_cagr
      && isNum(m.latest_margin) && isNum(m.peak_margin) && m.latest_margin >= m.peak_margin - C.cyclicality_near_high_pp) {
    m.cyclicality_risk = true;
    flags.push("Cyclicality risk: the company has had one downturn in recent years and margins are near record highs; our bear case uses average (mid-cycle) margins.");
  }
  if (hit) return { type: hit.type, rule: hit.condition, metrics, checks, flags };
  return { type: "mature", rule: enough ? "No other rule matched: mature (DCF + comps)" : `Fewer than ${C.min_years} annual revenue years: defaulted to mature`, metrics, checks, flags };
}

const SIC_TYPES: CompanyType[] = ["financial", "reit"];

/**
 * Hysteresis: a ticker only switches classification when the new rule also held on the prior annual result
 * (history without the latest year). `previous` is the stored classification; SIC-based types never wait.
 */
export function classifyWithHysteresis(sic: number | null, years: YearRow[], previous: CompanyType | null): Classification {
  const raw = classifyCompany(sic, years);
  if (!previous || previous === raw.type || SIC_TYPES.includes(raw.type) || SIC_TYPES.includes(previous)) return { ...raw, hysteresis: null };
  const prior = years.length > 1 ? classifyCompany(sic, years.slice(1)) : null;
  const priorType = prior?.type ?? null;
  if (priorType === raw.type) return { ...raw, hysteresis: { raw_type: raw.type, prior_year_type: priorType, previous, held: false, note: `Reclassified from ${previous}: the new rule held in two consecutive annual results.` } };
  const keep = classifyCompany(sic, years); // metrics stay current; only the type is held
  return { ...keep, type: previous, rule: `Kept as ${previous}: the ${raw.type} rule has held in only one annual result (needs two consecutive)`,
    flags: previous === "high_growth" ? keep.flags : [],
    hysteresis: { raw_type: raw.type, prior_year_type: priorType, previous, held: true, note: `Latest results match ${raw.type}, but a change needs two consecutive annual results.` } };
}
