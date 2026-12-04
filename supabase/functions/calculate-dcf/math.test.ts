import { expect, test } from "bun:test";
import { balanceCheck, calculateDcf, companyTypeWarnings, debtCostInput, historicalAssumptions, marketComparison, shareCountChange, DcfInputError, type DcfData, type FinancialValue } from "./math.ts";
import { parseTreasuryYield } from "./treasury.ts";
const item = (value: number, year = 2025, instant = false): FinancialValue => ({ value, fiscal_year: year, tag: "test", period: { start: instant ? null : `${year}-01-01`, end: `${year}-12-31` } });
const wc = (receivables: number, inventory: number, other: number, payables: number, accrued: number, deferred: number, year: number) => ({
  receivables: item(receivables, year, true), inventory: item(inventory, year, true), other_operating_current_assets: item(other, year, true),
  payables: item(payables, year, true), accrued_liabilities: item(accrued, year, true), deferred_revenue: item(deferred, year, true),
});
const fixture = (): DcfData => ({ financials: {
  depreciation_amortization: item(10), capex: item(15), cash: item(20, 2025, true), total_debt: item(100, 2025, true), diluted_shares: item(10), income_tax_expense: item(5), pretax_income: item(20), interest_expense: item(4),
}, operating_working_capital: { current: wc(20, 10, 10, 10, 5, 5, 2025), prior: wc(20, 10, 5, 10, 5, 5, 2024) },
  equity_bridge: { excess_cash: item(20, 2025, true), investments: item(0, 2025, true), debt: item(100, 2025, true), preferred: item(0, 2025, true), nci: item(0, 2025, true), notes: [] },
  linked_financials: { cogs: item(80), ppe: item(50, 2025, true), total_assets: item(200, 2025, true), total_liabilities: item(130, 2025, true), total_equity: item(70, 2025, true), retained_earnings: item(30, 2025, true), current_assets: item(60, 2025, true), current_liabilities: item(30, 2025, true), current_financing: item(10, 2025, true) }, history: { revenue: [item(133.1), item(121, 2024), item(110, 2023), item(100, 2022)], operating_income: [item(26.62), item(24.2, 2024), item(22, 2023), item(20, 2022)], current_assets: [item(60, 2025, true), item(50, 2024, true)], current_liabilities: [item(30, 2025, true), item(25, 2024, true)], diluted_shares: [item(10), item(10, 2024), item(10, 2023), item(10, 2022)] } });
const args = { beta: 1, risk_free_rate: 0.04, current_price: 100 };
test("peer median replaces own-company default without changing Gordon; explicit override still wins", () => {
  const own = calculateDcf(fixture(), args);
  const peer = calculateDcf(fixture(), { ...args, peer_exit_multiple: 12 });
  expect(peer.assumptions.exit_multiple).toBe(12);
  expect(peer.assumptions.exit_multiple_source).toBe("peer_median_ev_ebitda");
  expect(peer.enterprise_value).toBe(own.enterprise_value);
  expect(peer.terminal.exit_multiple?.terminal_value).toBe(12 * (peer.projections[4].operating_income + peer.projections[4].depreciation_amortization));
  const override = calculateDcf(fixture(), { ...args, peer_exit_multiple: 12, exit_multiple: 9 });
  expect(override.assumptions.exit_multiple).toBe(9); expect(override.assumptions.exit_multiple_source).toBe("user_input");
});
test("insufficient peers preserve an explicitly warned own-company fallback", () => {
  const result = calculateDcf(fixture(), { ...args, peer_exit_multiple: null });
  expect(result.assumptions.exit_multiple_source).toBe("placeholder_company_trailing_ev_ebitda");
  expect(result.warnings.some((warning) => warning.includes("fallback placeholder"))).toBe(true);
});
test("Apple share forecasts begin at 15.004697B; 14.59B is year one, never the valuation denominator", () => {
  const data = fixture();
  data.financials.diluted_shares = item(15004697000);
  data.history.diluted_shares = [item(15004697000), item(15408095000, 2024), item(15812547000, 2023), item(16325819000, 2022)];
  const result = calculateDcf(data, args);
  expect(result.share_count_basis?.value).toBe(15004697000);
  expect(result.projections[0].beginning_balances.diluted_shares).toBe(15004697000);
  expect(result.projections[0].diluted_shares).toBeCloseTo(14588576190.824305, 4);
  expect(result.derived.market_cap).toBe(15004697000 * args.current_price);
  expect(result.implied_share_price).toBe(result.equity_value / 15004697000);
});
test("out-of-period diluted shares cannot be used for the valuation denominator", () => {
  const data = fixture(); data.financials.diluted_shares = item(14590000000, 2024);
  expect(() => calculateDcf(data, args)).toThrow("out-of-period");
});
test("tax, three-year CAGR, four-year average margin and change in NWC follow exact formulas", () => {
  const r = calculateDcf(fixture(), args);
  expect(r.derived.tax_rate).toBe(0.25);
  expect(r.derived.historical_cagr).toBeCloseTo(0.1, 12);
  expect(r.derived.historical_ebit_margin).toBeCloseTo(0.2, 12);
  expect(r.derived.change_nwc).toBe(5);
});
test("CAPM, debt costs, diluted-share market cap, weights and WACC use requested defaults", () => {
  const r = calculateDcf(fixture(), args);
  expect(r.assumptions.equity_risk_premium).toBe(0.05);
  expect(r.assumptions.terminal_growth_rate).toBe(0.025);
  expect(r.derived.cost_of_equity).toBeCloseTo(0.09, 12);
  expect(r.derived.cost_of_debt).toBe(0.05);
  expect(r.derived.after_tax_cost_of_debt).toBeCloseTo(0.0375, 12);
  expect(r.derived.market_cap).toBe(1000);
  expect(r.wacc).toBeCloseTo((1000 / 1100) * 0.09 + (100 / 1100) * 0.0375, 12);
});
test("five projections link days-based working capital and discount each unlevered FCF plus unchanged Gordon formula", () => {
  const r = calculateDcf(fixture(), args);
  expect(r.projections).toHaveLength(5);
  let revenue = 133.1;
  r.projections.forEach((p, i) => {
    revenue *= 1 + 0.1 + (0.025 - 0.1) * i / 4;
    const fcf = revenue * 0.2 * 0.75 + p.depreciation_amortization - p.capex - p.change_nwc;
    expect(p.revenue).toBeCloseTo(revenue, 9);
    expect(p.ufcf).toBeCloseTo(fcf, 9);
    expect(p.discounted_ufcf).toBeCloseTo(fcf / (1 + r.wacc) ** (i + 1), 9);
  });
  const expectedTerminal = r.projections[4].ufcf * 1.025 / (r.wacc - 0.025);
  expect(r.terminal_value).toBeCloseTo(expectedTerminal, 9);
  expect(r.enterprise_value).toBeCloseTo(r.projections.reduce((sum, p) => sum + p.discounted_ufcf, 0) + expectedTerminal / (1 + r.wacc) ** 5, 9);
  expect(r.equity_value).toBeCloseTo(r.enterprise_value - 100 + 20, 9);
  expect(r.implied_share_price).toBeCloseTo(r.equity_value / 10, 9);
  expect(r.difference_pct).toBeCloseTo((r.implied_share_price / 100 - 1) * 100, 9);
});
test("terminal growth equal to WACC is hard blocked", () => {
  const r = calculateDcf(fixture(), args);
  expect(() => calculateDcf(fixture(), { ...args, terminal_growth_rate: r.wacc })).toThrow("strictly below WACC");
});
test("terminal growth greater than WACC is hard blocked", () => {
  expect(() => calculateDcf(fixture(), { ...args, terminal_growth_rate: 0.5 })).toThrow("strictly below WACC");
});
test("stale interest expense requires explicit debt cost, not an older audited value", () => {
  const data = fixture(); data.financials.interest_expense = item(4, 2023);
  try { calculateDcf(data, args); throw new Error("Expected missing input failure"); }
  catch (error) { expect(error).toBeInstanceOf(DcfInputError); expect((error as DcfInputError).missing_fields).toContain("cost_of_debt"); }
});
test("suggested debt cost is current risk-free rate plus exactly 1.0 percentage point", () => {
  const data = fixture(); data.financials.interest_expense = null;
  const input = debtCostInput(data, 0.0494);
  expect(input.required).toBe(true);
  expect(input.estimated).toBe(true);
  expect(input.suggested_rate).toBeCloseTo(0.0594, 12);
});
test("missing interest never silently substitutes the suggested debt cost", () => {
  const data = fixture(); data.financials.interest_expense = null;
  expect(() => calculateDcf(data, args)).toThrow("Cost of Debt");
});
test("edited cost of debt flows into after-tax cost and WACC with visible estimate provenance", () => {
  const data = fixture(); data.financials.interest_expense = null;
  const r = calculateDcf(data, { ...args, cost_of_debt: 0.06 });
  expect(r.derived.cost_of_debt).toBe(0.06);
  expect(r.derived.after_tax_cost_of_debt).toBeCloseTo(0.045, 12);
  expect(r.wacc).toBeCloseTo((1000 / 1100) * 0.09 + (100 / 1100) * 0.045, 12);
  expect(r.assumptions.cost_of_debt_estimated).toBe(true);
  expect(r.assumptions.cost_of_debt_source).toBe("user_estimate");
  expect(data.financials.interest_expense).toBeNull();
});
test("user debt-cost override wins over the synthetic rating", () => {
  const r = calculateDcf(fixture(), { ...args, cost_of_debt: 0.06 });
  expect(r.derived.cost_of_debt).toBe(0.06);
  expect(r.assumptions.cost_of_debt_estimated).toBe(false);
  expect(debtCostInput(fixture(), 0.04).required).toBe(false);
});
test("negative nonfinite and over-100-percent debt cost estimates are rejected", () => {
  const data = fixture(); data.financials.interest_expense = null;
  for (const cost_of_debt of [-0.01, NaN, Infinity, 1.01]) expect(() => calculateDcf(data, { ...args, cost_of_debt })).toThrow("Cost of Debt");
});
test("other missing audited inputs still block even with an explicit debt cost", () => {
  const data = fixture(); data.financials.interest_expense = null; data.financials.capex = null;
  expect(() => calculateDcf(data, { ...args, cost_of_debt: 0.05 })).toThrow("missing or out-of-period");
});
test("missing history blocks and zero debt uses cost of equity", () => {
  const data = fixture(); data.history.revenue.pop();
  expect(() => calculateDcf(data, args)).toThrow("missing or out-of-period");
  const zero = fixture(); zero.financials.total_debt = item(0, 2025, true); if (zero.equity_bridge) zero.equity_bridge.debt = item(0, 2025, true);
  expect(calculateDcf(zero, args).wacc).toBeCloseTo(0.09, 12);
});
test("Treasury chooses latest valid dated ten-year observation and converts percent to decimal", () => {
  const yieldData = parseTreasuryYield('<feed><entry><d:NEW_DATE>2026-10-29T00:00:00</d:NEW_DATE><d:BC_10YEAR>4.8</d:BC_10YEAR></entry><entry><d:NEW_DATE>2026-10-30T00:00:00</d:NEW_DATE><d:BC_10YEAR>4.94</d:BC_10YEAR></entry></feed>');
  expect(yieldData.date).toBe("2026-10-30");
  expect(yieldData.rate).toBeCloseTo(0.0494, 12);
  expect(() => parseTreasuryYield("<feed/>" )).toThrow("no valid");
});
test("historical prefills preserve the default calculation exactly", () => {
  const data = fixture(), historical = historicalAssumptions(data);
  expect(historical.revenue_growth_rate).toBeCloseTo(0.1, 12);
  expect(historical.ebit_margin).toBeCloseTo(0.2, 12);
  const original = calculateDcf(data, args);
  const explicit = calculateDcf(data, { ...args, ...historical });
  expect(explicit.implied_share_price).toBe(original.implied_share_price);
  expect(explicit.enterprise_value).toBe(original.enterprise_value);
});
test("editable revenue growth sets the near-term rate and fades to terminal across all five projections without altering history", () => {
  const data = fixture(), r = calculateDcf(data, { ...args, revenue_growth_rate: 0.08 });
  let expected = 133.1;
  r.projections.forEach((row, i) => {
    expected *= 1 + 0.08 + (0.025 - 0.08) * i / 4;
    expect(row.revenue).toBeCloseTo(expected, 9);
  });
  expect(r.projections[0]?.revenue_growth_rate).toBeCloseTo(0.08, 12);
  expect(r.projections[4]?.revenue_growth_rate).toBeCloseTo(0.025, 12);
  expect(r.derived.historical_cagr).toBeCloseTo(0.1, 12);
  expect(r.assumptions.revenue_growth_rate).toBe(0.08);
});
test("near-term growth fades linearly from the latest-year rate to the terminal rate", () => {
  const r = calculateDcf(fixture(), args);
  expect(r.derived.latest_year_growth).toBeCloseTo(0.1, 12);
  expect(r.projections[0]?.revenue_growth_rate).toBeCloseTo(0.1, 12);
  expect(r.projections[4]?.revenue_growth_rate).toBeCloseTo(0.1 + (0.025 - 0.1) * 4 / 4, 12);
  expect(r.projections[4]?.revenue_growth_rate).toBeCloseTo(0.025, 12);
});
test("share count rolls forward at the trailing three-year average while financing cash stays out of the unlevered model", () => {
  const data = fixture();
  data.history.diluted_shares = [item(11), item(10.5, 2024), item(10.2, 2023), item(10, 2022)];
  const expectedChange = (11 / 10.5 - 1 + 10.5 / 10.2 - 1 + 10.2 / 10 - 1) / 3;
  expect(shareCountChange(data)).toBeCloseTo(expectedChange, 12);
  const r = calculateDcf(data, args);
  expect(r.assumptions.share_count_change).toBeCloseTo(expectedChange, 12);
  let prior = 10;
  for (const p of r.projections) {
    expect(p.diluted_shares).toBeCloseTo(prior * (1 + expectedChange), 9);
    expect(p.financing_cash_flow).toBe(0);
    expect(p.balance_check.gap).toBe(0);
    prior = p.diluted_shares;
  }
});
test("a buyback-pace share history rolls the count down without touching cash or the balance check", () => {
  const data = fixture();
  data.history.diluted_shares = [item(10), item(10.1, 2024), item(10.2, 2023), item(10.3, 2022)];
  const r = calculateDcf(data, args);
  expect(r.assumptions.share_count_change).toBeLessThan(0);
  let prior = 10;
  for (const p of r.projections) {
    expect(p.diluted_shares).toBeLessThan(prior);
    expect(p.financing_cash_flow).toBe(0);
    expect(p.balance_check.gap).toBe(0);
    prior = p.diluted_shares;
  }
});
test("flat share history and missing share history both default to zero change, never an assumed buyback", () => {
  expect(shareCountChange(fixture())).toBe(0);
  const data = fixture(); data.history.diluted_shares = [item(10)];
  expect(shareCountChange(data)).toBe(0);
  const r = calculateDcf(data, args);
  expect(r.assumptions.share_count_change).toBe(0);
  expect(r.projections[4]?.diluted_shares).toBe(10);
});
test("a loss-making base year normalizes the tax rate to 21 percent and flags it", () => {
  const data = fixture();
  data.financials.pretax_income = item(-8);
  data.financials.income_tax_expense = item(1);
  const r = calculateDcf(data, args);
  expect(r.derived.tax_rate).toBe(0.21);
  expect(r.assumptions.tax_rate_normalized).toBe(true);
  expect(r.warnings.some((warning) => warning.includes("21% statutory"))).toBe(true);
});
test("negative base-year EBIT returns a clear model validation error", () => {
  const data = fixture(); data.history.operating_income[0] = item(-5);
  expect(() => calculateDcf(data, args)).toThrow("EBIT must be non-negative");
});
test("profitable company with a one-time tax benefit normalizes negative effective tax to 21% visibly", () => {
  const data = fixture(); data.financials.income_tax_expense = item(-2);
  const r = calculateDcf(data, args);
  expect(r.derived.tax_rate).toBe(0.21);
  expect(r.assumptions.tax_rate_normalized).toBe(true);
  expect(r.warnings.some(w => w.includes("outside a representative range") && w.includes("-10.00%"))).toBe(true);
  expect(r.projections[0].nopat).toBeCloseTo(r.projections[0].operating_income * 0.79, 10);
});
test("effective tax above 40% normalizes to 21% with a visible reason", () => {
  const data = fixture(); data.financials.income_tax_expense = item(8.01);
  const r = calculateDcf(data, args);
  expect(r.derived.tax_rate).toBe(0.21);
  expect(r.assumptions.tax_rate_normalized).toBe(true);
  expect(r.warnings.some(w => w.includes("outside a representative range"))).toBe(true);
});
for (const incomeTax of [0, 8]) {
  test(`effective tax boundary ${incomeTax / 20 * 100}% is preserved without normalization`, () => {
    const data = fixture(); data.financials.income_tax_expense = item(incomeTax);
    const r = calculateDcf(data, args);
    expect(r.derived.tax_rate).toBe(incomeTax / 20);
    expect(r.assumptions.tax_rate_normalized).toBe(false);
    expect(r.warnings.some(w => w.includes("Tax rate normalized"))).toBe(false);
  });
}
test("company type warnings flag financials and REITs by SIC range only", () => {
  expect(companyTypeWarnings(6021)[0]).toContain("financial companies");
  expect(companyTypeWarnings(6798)[0]).toContain("REIT");
  expect(companyTypeWarnings(6798)[0]).not.toContain("financial companies");
  expect(companyTypeWarnings(3571)).toEqual([]);
  expect(companyTypeWarnings(null)).toEqual([]);
});
for (const sic of [6000, 6021, 6798, 6799]) {
  test(`standard DCF hard-blocks SIC ${sic} before calculating a number`, () => {
    const data = fixture(); data.company_profile = { sic };
    expect(() => calculateDcf(data, args)).toThrow("Standard DCF is not supported for financial institutions / REITs yet");
  });
}
for (const sic of [5999, 6800, 3571, null]) {
  test(`standard DCF remains available for SIC ${sic}`, () => {
    const data = fixture(); data.company_profile = { sic };
    expect(Number.isFinite(calculateDcf(data, args).implied_share_price)).toBe(true);
  });
}
test("editable EBIT margin changes every projected EBIT and leaves historical margin intact", () => {
  const r = calculateDcf(fixture(), { ...args, ebit_margin: 0.3 });
  r.projections.forEach((row) => expect(row.operating_income).toBeCloseTo(row.revenue * 0.3, 12));
  expect(r.derived.historical_ebit_margin).toBeCloseTo(0.2, 12);
  expect(r.assumptions.ebit_margin).toBe(0.3);
});
test("zero growth and zero margin are valid overrides, not replaced with historical values", () => {
  const data = fixture(); data.financials.cash = item(1000, 2025, true);
  if (data.linked_financials) { data.linked_financials.current_assets = item(1040, 2025, true); data.linked_financials.total_assets = item(1180, 2025, true); data.linked_financials.total_equity = item(1050, 2025, true); }
  const r = calculateDcf(data, { ...args, revenue_growth_rate: 0, ebit_margin: 0 });
  expect(r.projections[0].revenue).toBe(133.1);
  expect(r.projections[0].operating_income).toBe(0);
  expect(r.projections[4].revenue_growth_rate).toBeCloseTo(0.025, 12);
});
test("PP&E carries prior balance plus CapEx minus depreciation in all five years", () => {
  const r = calculateDcf(fixture(), args);
  let prior = 50;
  for (const p of r.projections) {
    expect(p.beginning_balances.ppe).toBe(prior);
    expect(p.balance_sheet.ppe).toBeCloseTo(prior + p.capex - p.depreciation_amortization, 2);
    prior = p.balance_sheet.ppe;
  }
});
test("cash carries net cash flow from operations investing and financing, without plugs", () => {
  const r = calculateDcf(fixture(), args);
  let prior = 20;
  for (const p of r.projections) {
    expect(p.beginning_balances.cash).toBe(prior);
    expect(p.net_change_cash).toBeCloseTo(p.operating_cash_flow + p.investing_cash_flow + p.financing_cash_flow, 2);
    expect(p.balance_sheet.cash).toBeCloseTo(prior + p.net_change_cash, 2);
    expect(p.financing_cash_flow).toBe(0);
    prior = p.balance_sheet.cash;
  }
});
test("debt is carried flat and beginning-debt interest feeds pretax income and net income", () => {
  const r = calculateDcf(fixture(), args);
  for (const p of r.projections) {
    expect(p.beginning_balances.total_debt).toBe(100);
    expect(p.balance_sheet.total_debt).toBe(100);
    expect(p.interest_expense).toBe(5);
    expect(p.pretax_income).toBeCloseTo(p.operating_income - 5, 12);
    expect(p.net_income).toBeCloseTo((p.operating_income - 5) * 0.75, 2);
  }
});
test("working capital uses only operating accounts and holds base NWC as a percentage of revenue", () => {
  const r = calculateDcf(fixture(), args);
  expect(r.derived.nwc_current).toBe(20);
  expect(r.derived.nwc_prior).toBe(15);
  expect(r.derived.change_nwc).toBe(5);
  expect(r.derived.nwc_ratio).toBeCloseTo(20 / 133.1, 12);
  let prior = 20;
  for (const p of r.projections) {
    expect(p.balance_sheet.nwc).toBeCloseTo(p.revenue * 20 / 133.1, 2);
    expect(p.change_nwc).toBeCloseTo(p.balance_sheet.nwc - prior, 2);
    expect(p.balance_sheet.operating_assets).toBeCloseTo(p.revenue * 40 / 133.1, 2);
    prior = p.balance_sheet.nwc;
  }
});
test("retained earnings carries forward by net income and all five years independently balance", () => {
  const r = calculateDcf(fixture(), args);
  let prior = 30;
  for (const p of r.projections) {
    expect(p.balance_sheet.retained_earnings).toBeCloseTo(prior + p.net_income, 2);
    expect(p.balance_sheet.assets).toBeCloseTo(p.balance_sheet.liabilities + p.balance_sheet.equity, 2);
    expect(p.balance_check.gap).toBe(0);
    prior = p.balance_sheet.retained_earnings;
  }
});
test("a broken opening balance or annual balance check blocks the model instead of manufacturing equity", () => {
  const data = fixture(); if (data.linked_financials) data.linked_financials.total_assets = item(201, 2025, true);
  expect(() => calculateDcf(data, args)).toThrow("does not balance");
  expect(() => balanceCheck(201, 130, 70, 7)).toThrow("year 7");
});
test("missing or mismatched audited starting balances block linked projections", () => {
  const data = fixture(); if (data.linked_financials) data.linked_financials.ppe = null;
  expect(() => calculateDcf(data, args)).toThrow("audited opening balance");
});
test("invalid growth and nonfinite margins are rejected", () => {
  for (const revenue_growth_rate of [-1, -1.1, NaN, Infinity]) expect(() => calculateDcf(fixture(), { ...args, revenue_growth_rate })).toThrow("Revenue growth");
  expect(() => calculateDcf(fixture(), { ...args, ebit_margin: NaN })).toThrow("EBIT margin");
});
test("price deviation warning applies strictly above 40 percent in either direction", () => {
  expect(marketComparison(140, 100).deviation_warning).toBe(false);
  expect(marketComparison(60, 100).deviation_warning).toBe(false);
  expect(marketComparison(140.01, 100).deviation_warning).toBe(true);
  expect(marketComparison(59.99, 100).deviation_warning).toBe(true);
  expect(marketComparison(100, 100).deviation_warning).toBe(false);
  expect(marketComparison(90, 100).difference_pct).toBeCloseTo(-10, 12);
});test("exit-multiple terminal value uses default trailing EV/EBITDA with exact cross-check formulas", () => {
  const r = calculateDcf(fixture(), args);
  const finalYear = r.projections[4];
  const baseEbitda = 26.62 + 10;
  const marketEv = 1000 + 100 - 20;
  expect(r.assumptions.exit_multiple).toBeCloseTo(marketEv / baseEbitda, 12);
  expect(r.assumptions.exit_multiple_source).toBe("placeholder_company_trailing_ev_ebitda");
  const exit = r.terminal.exit_multiple;
  expect(exit).not.toBeNull();
  const ebitda5 = finalYear.operating_income + finalYear.depreciation_amortization;
  expect(exit!.ebitda_year_5).toBeCloseTo(ebitda5, 9);
  expect(exit!.terminal_value).toBeCloseTo(r.assumptions.exit_multiple! * ebitda5, 9);
  expect(exit!.discounted_terminal_value).toBeCloseTo(exit!.terminal_value / (1 + r.wacc) ** 5, 9);
  expect(exit!.enterprise_value).toBeCloseTo(r.projections.reduce((s, p) => s + p.discounted_ufcf, 0) + exit!.discounted_terminal_value, 9);
  expect(exit!.implied_share_price).toBeCloseTo((exit!.enterprise_value - 100 + 20) / 10, 9);
  expect(exit!.terminal_pct_of_ev).toBeCloseTo(exit!.discounted_terminal_value / exit!.enterprise_value, 12);
  expect(r.terminal.gordon.terminal_pct_of_ev).toBeCloseTo(r.terminal.gordon.discounted_terminal_value / r.enterprise_value, 12);
  const gStar = (exit!.terminal_value * r.wacc - finalYear.ufcf) / (exit!.terminal_value + finalYear.ufcf);
  expect(r.terminal.cross_checks.implied_growth_rate).toBeCloseTo(gStar, 12);
  expect(r.terminal.cross_checks.implied_multiple).toBeCloseTo(r.terminal_value / ebitda5, 12);
});
test("user exit multiple overrides the placeholder and is labeled user input", () => {
  const r = calculateDcf(fixture(), { ...args, exit_multiple: 12 });
  expect(r.assumptions.exit_multiple).toBe(12);
  expect(r.assumptions.exit_multiple_source).toBe("user_input");
  const ebitda5 = r.projections[4].operating_income + r.projections[4].depreciation_amortization;
  expect(r.terminal.exit_multiple!.terminal_value).toBeCloseTo(12 * ebitda5, 9);
});
test("implied growth above 4 percent triggers a visible warning", () => {
  const r = calculateDcf(fixture(), args);
  expect(r.terminal.cross_checks.implied_growth_rate!).toBeGreaterThan(0.04);
  expect(r.warnings.some((w) => w.startsWith("Implied growth cross-check"))).toBe(true);
});
test("invalid exit multiples are rejected", () => {
  for (const exit_multiple of [0, -2, NaN, Infinity]) expect(() => calculateDcf(fixture(), { ...args, exit_multiple })).toThrow("Exit multiple");
});
test("sensitivity grid spans WACC and growth +/-1pp, center cell equals value per share", () => {
  const r = calculateDcf(fixture(), args);
  [-0.01, -0.005, 0, 0.005, 0.01].forEach((delta, i) => expect(r.sensitivity.wacc_values[i] - r.wacc).toBeCloseTo(delta, 12));
  [0.015, 0.02, 0.025, 0.03, 0.035].forEach((g, i) => expect(r.sensitivity.growth_values[i]).toBeCloseTo(g, 12));
  expect(r.sensitivity.cells[2][2]).toBeCloseTo(r.implied_share_price, 9);
  const w = r.sensitivity.wacc_values[0], g = r.sensitivity.growth_values[0];
  const ufcfs = r.projections.map((p) => p.ufcf);
  const expected = ufcfs.reduce((s, u, i) => s + u / (1 + w) ** (i + 1), 0) + ufcfs[4] * (1 + g) / (w - g) / (1 + w) ** 5;
  expect(r.sensitivity.cells[0][0]).toBeCloseTo((expected - 100 + 20) / 10, 9);
});
test("breakeven growth reproduces the market enterprise value and is null when unreachable", () => {
  const r = calculateDcf(fixture(), args);
  const g = r.terminal.breakeven_growth_rate;
  expect(g).not.toBeNull();
  const ufcfs = r.projections.map((p) => p.ufcf);
  const ev = ufcfs.reduce((s, u, i) => s + u / (1 + r.wacc) ** (i + 1), 0) + ufcfs[4] * (1 + g!) / (r.wacc - g!) / (1 + r.wacc) ** 5;
  expect(ev).toBeCloseTo(r.terminal.market_enterprise_value, 6);
  expect(r.terminal.market_enterprise_value).toBe(1080);
});

test("optional NWC lines a company does not report count as zero with a model note", () => {
  const d = fixture();
  for (const period of ["current", "prior"] as const) {
    const w = d.operating_working_capital![period] as Record<string, unknown>;
    w.other_operating_current_assets = null; w.accrued_liabilities = null; w.deferred_revenue = null;
  }
  const r = calculateDcf(d, { beta: 1, risk_free_rate: 0.04, current_price: 50 });
  expect(r.derived.nwc_current).toBe(20 + 10 - 10);
  expect(r.derived.nwc_prior).toBe(20 + 10 - 10);
  expect(r.model_notes.some(n => n.startsWith("Other operating current assets (current year): no such line reported"))).toBe(true);
  expect(r.model_notes.some(n => n.startsWith("Deferred revenue (prior year)"))).toBe(true);
});
test("required NWC lines (receivables, inventory, payables) still block when missing", () => {
  const d = fixture();
  (d.operating_working_capital!.current as Record<string, unknown>).receivables = null;
  expect(() => calculateDcf(d, { beta: 1, risk_free_rate: 0.04, current_price: 50 })).toThrow(DcfInputError);
});
test("two-stage 10-year DCF holds starting growth for 5 years, fades to terminal by year 10, and never depreciates PP&E below zero", () => {
  const r = calculateDcf(fixture(), { ...args, revenue_growth_rate: 0.06, forecast_years: 10 });
  expect(r.projections).toHaveLength(10);
  expect(r.projections.slice(0, 5).every(p => Math.abs(p.revenue_growth_rate - 0.06) < 1e-12)).toBe(true);
  expect(r.projections[9].revenue_growth_rate).toBeCloseTo(0.025, 12);
  expect(r.projections[7].revenue_growth_rate).toBeCloseTo(0.06 + (0.025 - 0.06) * 3 / 5, 12);
  expect(r.projections.every(p => p.balance_sheet.ppe >= 0)).toBe(true);
  expect(calculateDcf(fixture(), { ...args, revenue_growth_rate: 0.06 }).projections).toHaveLength(5);
});
