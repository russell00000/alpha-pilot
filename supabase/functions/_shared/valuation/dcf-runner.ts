import { calculateDcf, DcfInputError, debtCostInput, historicalAssumptions, type DcfData } from "../dcf/math.ts";
import type { DcfRunner } from "./engine.ts";
import { isNum, mean } from "./stats.ts";

/**
 * Full-rerun DCF for each scenario using the existing calculate-dcf engine.
 * Missing interest expense uses the existing visible estimate (risk-free + 1%),
 * flagged as estimated in the assumptions.
 */
export function createDcfRunner(data: DcfData, base: { beta: number; risk_free_rate: number; price: number; mid_cycle_margin: number | null; beta_detail?: unknown }): DcfRunner {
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
    const growth = hist.revenue_growth_rate + p.revenue_growth_shift;
    const margin = baseMargin * p.margin_factor;
    const r = calculateDcf(data, {
      beta: base.beta, risk_free_rate: base.risk_free_rate, current_price: base.price,
      revenue_growth_rate: Math.max(growth, -0.5), ebit_margin: margin, wacc_adjustment: p.wacc_adjustment,
      ...(debt.required && isNum(debt.suggested_rate) ? { cost_of_debt: debt.suggested_rate } : {}),
      ...(p.exit_multiple !== null ? { exit_multiple: p.exit_multiple } : {}),
    });
    const exit = p.exit_multiple !== null ? r.terminal.exit_multiple : null;
    return {
      gordon_per_share: r.implied_share_price, gordon_tv_pct: r.terminal.gordon.terminal_pct_of_ev,
      exit_per_share: exit?.implied_share_price ?? null, exit_tv_pct: exit?.terminal_pct_of_ev ?? null, wacc: r.wacc,
      base_revenue_growth: hist.revenue_growth_rate,
      model: {
        fiscal_year: r.fiscal_year,
        projections: r.projections.map(x => ({ year: x.year, fiscal_year: x.fiscal_year, revenue: x.revenue, revenue_growth_rate: x.revenue_growth_rate,
          ebit: x.operating_income, nopat: x.nopat, depreciation_amortization: x.depreciation_amortization, capex: x.capex, change_nwc: x.change_nwc,
          ufcf: x.ufcf, discounted_ufcf: x.discounted_ufcf })),
        wacc_build: { risk_free_rate: base.risk_free_rate, beta: base.beta, beta_detail: base.beta_detail ?? null, equity_risk_premium: r.assumptions.equity_risk_premium,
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
        cost_of_debt: r.assumptions.cost_of_debt, cost_of_debt_estimated: debt.required, forecast_years: r.projections.length },
    };
  }
}
export const midCycleMargin = (margins: number[]) => mean(margins.filter(isNum));
