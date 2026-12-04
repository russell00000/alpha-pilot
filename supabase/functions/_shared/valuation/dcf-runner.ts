import { calculateDcf, DcfInputError, debtCostInput, historicalAssumptions, type DcfData } from "../dcf/math.ts";
import type { DcfRunner } from "./engine.ts";
import { isNum, mean } from "./stats.ts";

/**
 * Full-rerun DCF for each scenario using the existing calculate-dcf engine.
 * Missing interest expense uses the existing visible estimate (risk-free + 1%),
 * flagged as estimated in the assumptions.
 */
export function createDcfRunner(data: DcfData, base: { beta: number; risk_free_rate: number; price: number; mid_cycle_margin: number | null; beta_detail?: unknown;
  equity_risk_premium?: { rate: number; as_of: string | null; source: string; fallback: boolean } }): DcfRunner {
  return (p) => {
    try { return run(p); } catch (e) {
      if (e instanceof DcfInputError && e.missing_fields.length) throw new Error(`${e.message} Missing: ${e.missing_fields.join(", ")}.`);
      throw e;
    }
  };
  function run(p: Parameters<DcfRunner>[0]): ReturnType<DcfRunner> {
    const hist = historicalAssumptions(data);
    const debt = debtCostInput(data, base.risk_free_rate);
    const baseMargin = p.mid_cycle && isNum(base.mid_cycle_margin) ? base.mid_cycle_margin : hist.ebit_margin;
    const startGrowth = isNum(p.base_growth_override) ? p.base_growth_override : hist.revenue_growth_rate;
    const growth = startGrowth + p.revenue_growth_shift;
    const margin = baseMargin * p.margin_factor;
    const forecast_years = p.two_stage ? 10 as const : 5 as const;
    const dcfAt = (g: number) => calculateDcf(data, {
      beta: base.beta, risk_free_rate: base.risk_free_rate, current_price: base.price,
      ...(base.equity_risk_premium ? { equity_risk_premium: base.equity_risk_premium.rate } : {}),
      revenue_growth_rate: Math.max(g, -0.5), ebit_margin: margin, wacc_adjustment: p.wacc_adjustment, forecast_years,
      ...(debt.required && isNum(debt.suggested_rate) ? { cost_of_debt: debt.suggested_rate } : {}),
      ...(p.exit_multiple !== null ? { exit_multiple: p.exit_multiple } : {}),
    });
    const r = dcfAt(growth);
    const cagr5 = (x: ReturnType<typeof dcfAt>) => (x.projections[4].revenue / (data.history.revenue[0].value)) ** (1 / 5) - 1;
    const reverse_dcf = p.reverse ? reverseDcf(dcfAt, cagr5, base.price, { wacc: r.wacc, ebit_margin: margin, forecast_years, base_cagr_5y: cagr5(r) }) : null;
    const exit = p.exit_multiple !== null ? r.terminal.exit_multiple : null;
    return {
      gordon_per_share: r.implied_share_price, gordon_tv_pct: r.terminal.gordon.terminal_pct_of_ev,
      exit_per_share: exit?.implied_share_price ?? null, exit_tv_pct: exit?.terminal_pct_of_ev ?? null, wacc: r.wacc,
      base_revenue_growth: startGrowth, reverse_dcf,
      model: {
        fiscal_year: r.fiscal_year,
        projections: r.projections.map(x => ({ year: x.year, fiscal_year: x.fiscal_year, revenue: x.revenue, revenue_growth_rate: x.revenue_growth_rate,
          ebit: x.operating_income, nopat: x.nopat, depreciation_amortization: x.depreciation_amortization, capex: x.capex, change_nwc: x.change_nwc,
          ufcf: x.ufcf, discounted_ufcf: x.discounted_ufcf })),
        wacc_build: { risk_free_rate: base.risk_free_rate, beta: base.beta, beta_detail: base.beta_detail ?? null, equity_risk_premium: r.assumptions.equity_risk_premium,
          erp_as_of: base.equity_risk_premium?.as_of ?? null, erp_source: base.equity_risk_premium?.source ?? "Flat 5.0% default", erp_fallback: base.equity_risk_premium?.fallback ?? true,
          cost_of_equity: r.derived.cost_of_equity, cost_of_debt: r.derived.cost_of_debt, cost_of_debt_estimated: debt.required, cost_of_debt_source: r.assumptions.cost_of_debt_source,
          tax_rate: r.derived.tax_rate, after_tax_cost_of_debt: r.derived.after_tax_cost_of_debt, equity_weight: r.derived.equity_weight, debt_weight: r.derived.debt_weight,
          market_cap: r.derived.market_cap, wacc: r.wacc },
        terminal: { growth_rate: r.assumptions.terminal_growth_rate, gordon: r.terminal.gordon, exit: r.terminal.exit_multiple, cross_checks: r.terminal.cross_checks },
        enterprise_value: r.enterprise_value, equity_value: r.equity_value, implied_share_price: r.implied_share_price,
        equity_bridge: r.equity_bridge, sensitivity: r.sensitivity, exit_multiple_sensitivity: r.exit_multiple_sensitivity, model_notes: r.model_notes,
      },
      assumptions: { revenue_growth_rate: growth, ebit_margin: margin, ebit_margin_basis: p.mid_cycle ? "mid-cycle average" : "historical four-year average",
        wacc: r.wacc, wacc_adjustment: p.wacc_adjustment, beta: base.beta, risk_free_rate: base.risk_free_rate,
        terminal_growth_rate: r.assumptions.terminal_growth_rate, exit_multiple: p.exit_multiple, tax_rate: r.derived.tax_rate,
        cost_of_debt: r.assumptions.cost_of_debt, cost_of_debt_estimated: debt.required, forecast_years: r.projections.length,
        starting_growth_basis: isNum(p.base_growth_override) ? "lookback revenue CAGR (cyclicals, stable compounders and mature companies; a single boom year is not extrapolated)" : "latest fiscal-year revenue growth",
        latest_year_revenue_growth: hist.revenue_growth_rate },
    };
  }
}
export const midCycleMargin = (margins: number[]) => mean(margins.filter(isNum));

/**
 * Reverse DCF: bisection on starting revenue growth until the Gordon per-share
 * value equals the current price, holding WACC, margins and horizon fixed.
 * Reported as the implied 5-year revenue CAGR so it reads as "X% a year for 5 years".
 */
export function reverseDcf<T extends { implied_share_price: number }>(at: (g: number) => T, cagr5: (r: T) => number, price: number,
  ctx: { wacc: number; ebit_margin: number; forecast_years: number; base_cagr_5y: number }) {
  const value = (g: number) => { try { return at(g); } catch { return null; } };
  let lo = -0.3, hi = 1.5;
  const vLo = value(lo), vHi = value(hi);
  const base = { price, wacc: ctx.wacc, ebit_margin: ctx.ebit_margin, forecast_years: ctx.forecast_years, base_cagr_5y: ctx.base_cagr_5y };
  if (!vLo || !vHi || !(vLo.implied_share_price <= price && price <= vHi.implied_share_price))
    return { ...base, implied_start_growth: null, implied_cagr_5y: null, note: "Market price is outside what −30% to +150% starting growth can explain at our WACC and margins." };
  let best = vLo;
  for (let i = 0; i < 60 && hi - lo > 1e-6; i++) {
    const mid = (lo + hi) / 2, v = value(mid);
    if (!v) break;
    best = v;
    if (v.implied_share_price < price) lo = mid; else hi = mid;
  }
  const g = (lo + hi) / 2;
  return { ...base, implied_start_growth: g, implied_cagr_5y: cagr5(best), note: "Solved at our WACC, EBIT margin and horizon; only revenue growth varies." };
}
