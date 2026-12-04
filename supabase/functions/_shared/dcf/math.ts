export interface FinancialValue {
  value: number; fiscal_year: number | null; period: { start: string | null; end: string };
  tag: string; accession_number?: string | null; components?: FinancialValue[];
}
export interface WorkingCapitalComponents {
  receivables: FinancialValue | null;
  inventory: FinancialValue | null;
  other_operating_current_assets: FinancialValue | null;
  payables: FinancialValue | null;
  accrued_liabilities: FinancialValue | null;
  deferred_revenue: FinancialValue | null;
}
export interface DcfData {
  company_profile?: { sic: number | null };
  financials: Record<string, FinancialValue | null>;
  history: Record<string, FinancialValue[]>;
  linked_financials?: Record<string, FinancialValue | null>;
  operating_working_capital?: { current: WorkingCapitalComponents; prior: WorkingCapitalComponents };
  equity_bridge?: {
    excess_cash: FinancialValue | null; investments: FinancialValue | null; debt: FinancialValue | null;
    preferred: FinancialValue | null; nci: FinancialValue | null; notes: string[];
  };
}
export class DcfInputError extends Error {
  constructor(message: string, public missing_fields: string[] = []) { super(message); }
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const requireFinite = (value: unknown, name: string) => {
  if (!finite(value)) throw new DcfInputError(`${name} must be a finite number.`, [name]);
  return value;
};
const dollars = (value: number) => Math.round(value * 100) / 100;

export function nopat({ ebit, taxRate }: { ebit: number; taxRate: number }) {
  requireFinite(ebit, "ebit"); requireFinite(taxRate, "taxRate");
  if (ebit < 0) throw new DcfInputError("EBIT must be non-negative for this forecast model.", ["ebit"]);
  if (taxRate < 0 || taxRate > 1) throw new DcfInputError("Tax rate must be between 0% and 100%.", ["taxRate"]);
  return ebit * (1 - taxRate);
}
export function fcff({ ebit, taxRate, da, capex, deltaNwc }: { ebit: number; taxRate: number; da: number; capex: number; deltaNwc: number }) {
  [da, capex, deltaNwc].forEach((value, i) => requireFinite(value, ["da", "capex", "deltaNwc"][i]));
  return nopat({ ebit, taxRate }) + da - capex - deltaNwc;
}

export interface EquityBridgeInput {
  excessCash: number; investments: number; debt: number; preferred: number; nci: number; otherClaims: number;
}
export interface ValueFromFcfsInput {
  fcfs: number[]; wacc: number; g?: number; exitMultiple?: number; ebitdaN?: number;
  bridge: EquityBridgeInput; dilutedShares: number; price?: number;
}
function validateCore(input: ValueFromFcfsInput) {
  if (!Array.isArray(input.fcfs) || input.fcfs.length === 0) throw new DcfInputError("At least one forecast FCF is required.", ["fcfs"]);
  input.fcfs.forEach((value, i) => requireFinite(value, `fcfs[${i}]`));
  requireFinite(input.wacc, "wacc");
  if (input.wacc <= 0) throw new DcfInputError("WACC must be greater than 0%.", ["wacc"]);
  if (input.g !== undefined) {
    requireFinite(input.g, "g");
    if (input.g >= input.wacc) throw new DcfInputError("Terminal growth g must be strictly below WACC.", ["g"]);
    if (input.g <= -1) throw new DcfInputError("Terminal growth g must be greater than -100%.", ["g"]);
  }
  requireFinite(input.dilutedShares, "dilutedShares");
  if (input.dilutedShares <= 0) throw new DcfInputError("Diluted shares must be greater than zero.", ["dilutedShares"]);
  if (input.price !== undefined) { requireFinite(input.price, "price"); if (input.price <= 0) throw new DcfInputError("Price must be greater than zero.", ["price"]); }
  for (const [name, value] of Object.entries(input.bridge ?? {})) requireFinite(value, `bridge.${name}`);
  for (const name of ["excessCash", "investments", "debt", "preferred", "nci", "otherClaims"] as const) {
    if (!input.bridge || !finite(input.bridge[name])) throw new DcfInputError(`Missing or invalid bridge component: ${name}.`, [`bridge.${name}`]);
  }
  if (input.ebitdaN !== undefined) requireFinite(input.ebitdaN, "ebitdaN");
  if (input.exitMultiple !== undefined) {
    requireFinite(input.exitMultiple, "exitMultiple");
    if (input.exitMultiple <= 0) throw new DcfInputError("Exit multiple must be greater than zero.", ["exitMultiple"]);
    requireFinite(input.ebitdaN, "ebitdaN");
    if ((input.ebitdaN as number) <= 0) throw new DcfInputError("Terminal EBITDA must be greater than zero when using an exit multiple.", ["ebitdaN"]);
  }
}
function assertFiniteResult(value: unknown, path = "result"): void {
  if (typeof value === "number" && !Number.isFinite(value)) throw new DcfInputError(`Valuation produced a non-finite ${path}.`);
  if (value && typeof value === "object") for (const [key, child] of Object.entries(value)) assertFiniteResult(child, `${path}.${key}`);
}

/** Pure FCFF valuation core. Terminal values are discounted exactly N periods. */
export function valueFromFcfs(input: ValueFromFcfsInput) {
  validateCore(input);
  const { fcfs, wacc, bridge, dilutedShares, price } = input;
  const n = fcfs.length;
  const pv_fcfs = fcfs.map((fcf, i) => fcf / (1 + wacc) ** (i + 1));
  const pv_fcf_sum = pv_fcfs.reduce((sum, value) => sum + value, 0);
  const equityAdjustment = bridge.excessCash + bridge.investments - bridge.debt - bridge.preferred - bridge.nci - bridge.otherClaims;
  const equityResult = (enterpriseValue: number) => {
    const equity_value = enterpriseValue + equityAdjustment;
    const implied_share_price = equity_value / dilutedShares;
    return { enterprise_value: enterpriseValue, equity_value, implied_share_price,
      upside_pct: price === undefined ? null : (implied_share_price / price - 1) * 100 };
  };
  const lastFcf = fcfs[n - 1] as number;
  let gordon: null | ReturnType<typeof equityResult> & {
    terminal_value: number; discounted_terminal_value: number; terminal_pct_of_ev: number; implied_exit_multiple: number | null;
  } = null;
  if (input.g !== undefined) {
    const terminal_value = lastFcf * (1 + input.g) / (wacc - input.g);
    const discounted_terminal_value = terminal_value / (1 + wacc) ** n;
    const enterprise_value = pv_fcf_sum + discounted_terminal_value;
    gordon = { terminal_value, discounted_terminal_value, terminal_pct_of_ev: discounted_terminal_value / enterprise_value,
      implied_exit_multiple: input.ebitdaN !== undefined && finite(input.ebitdaN) && input.ebitdaN > 0 ? terminal_value / input.ebitdaN : null,
      ...equityResult(enterprise_value) };
  }
  let exit: null | ReturnType<typeof equityResult> & {
    terminal_value: number; discounted_terminal_value: number; terminal_pct_of_ev: number;
    implied_growth_rate: number; exit_multiple: number; ebitda_n: number;
  } = null;
  if (input.exitMultiple !== undefined) {
    const ebitdaN = input.ebitdaN as number;
    const terminal_value = input.exitMultiple * ebitdaN;
    const discounted_terminal_value = terminal_value / (1 + wacc) ** n;
    const enterprise_value = pv_fcf_sum + discounted_terminal_value;
    exit = { terminal_value, discounted_terminal_value, terminal_pct_of_ev: discounted_terminal_value / enterprise_value,
      implied_growth_rate: (terminal_value * wacc - lastFcf) / (terminal_value + lastFcf),
      exit_multiple: input.exitMultiple, ebitda_n: ebitdaN, ...equityResult(enterprise_value) };
  }
  const tv_method_ev_difference_pct = gordon && exit && gordon.enterprise_value !== 0
    ? (exit.enterprise_value - gordon.enterprise_value) / Math.abs(gordon.enterprise_value) * 100 : null;
  const result = { forecast_years: n, pv_fcfs, pv_fcf_sum, gordon, exit,
    tv_method_ev_difference_pct, tv_methods_differ_over_25pct: tv_method_ev_difference_pct !== null && Math.abs(tv_method_ev_difference_pct) > 25,
    equity_adjustment: equityAdjustment, bridge: { ...bridge }, diluted_shares: dilutedShares, price: price ?? null };
  assertFiniteResult(result);
  return result;
}

export type CoreValuation = ReturnType<typeof valueFromFcfs>;
export function valueSensitivity(input: ValueFromFcfsInput) {
  if (input.g === undefined) throw new DcfInputError("Terminal growth is required for sensitivity analysis.", ["g"]);
  const wacc_values = [-0.01, -0.005, 0, 0.005, 0.01].map(delta => input.wacc + delta).filter(value => value > 0);
  const growth_values = [-0.01, -0.005, 0, 0.005, 0.01].map(delta => (input.g as number) + delta);
  const cells = wacc_values.map(wacc => growth_values.map(g => {
    if (g >= wacc || g <= -1) return null;
    return valueFromFcfs({ ...input, wacc, g, exitMultiple: undefined, ebitdaN: input.ebitdaN }).gordon?.implied_share_price ?? null;
  }));
  const multiples = input.exitMultiple === undefined ? [] : [-2, -1, 0, 1, 2].map(delta => (input.exitMultiple as number) + delta).filter(value => value > 0);
  const exit_multiple_cells = multiples.map(exitMultiple => valueFromFcfs({ ...input, exitMultiple }).exit?.implied_share_price ?? null);
  return { wacc_values, growth_values, cells, exit_multiples: multiples, exit_multiple_cells };
}

export function hasCurrentInterest(data: DcfData) {
  const latest = data.history.revenue?.[0], interest = data.financials.interest_expense;
  return Boolean(latest && interest && finite(interest.value) && interest.fiscal_year === latest.fiscal_year && interest.period.end === latest.period.end && interest.period.start === latest.period.start);
}
// Damodaran, "Ratings, Spreads and Synthetic Ratings", large non-financial firms.
// Coverage-to-spread table: https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/ratings.htm
const COVERAGE_SPREADS = [
  [8.5, "AAA", 0.0075], [6.5, "AA", 0.01], [5.5, "A+", 0.0125], [4.25, "A", 0.015],
  [3, "A-", 0.0175], [2.5, "BBB", 0.0225], [2, "BB+", 0.03], [1.75, "BB", 0.0375],
  [1.5, "B+", 0.0475], [1.25, "B", 0.0575], [0.8, "B-", 0.0725], [0.65, "CCC", 0.0875],
  [0.2, "CC", 0.10], [-Infinity, "D", 0.12],
] as const;
export function syntheticRating(interestCoverage: number) {
  requireFinite(interestCoverage, "interestCoverage");
  const row = COVERAGE_SPREADS.find(([minimum]) => interestCoverage > minimum || (minimum === -Infinity && interestCoverage <= 0.2)) ?? COVERAGE_SPREADS[COVERAGE_SPREADS.length - 1];
  return { rating: row[1], spread: row[2], interest_coverage: interestCoverage };
}
export function debtCostInput(data: DcfData, riskFreeRate: number) {
  if (!finite(riskFreeRate) || riskFreeRate < 0) throw new DcfInputError("Invalid risk-free rate.");
  const debt = data.equity_bridge?.debt?.value ?? data.financials.total_debt?.value ?? 0;
  const interest = hasCurrentInterest(data) ? data.financials.interest_expense : null;
  if (debt === 0) return { required: false, estimated: false, suggested_rate: null, rating: null, spread: null, interest_coverage: null,
    label: "No reported interest-bearing debt — WACC equals cost of equity" };
  if (interest && interest.value > 0) {
    const ebit = data.history.operating_income?.[0]?.value;
    if (finite(ebit)) {
      const synthetic = syntheticRating(ebit / interest.value);
      return { required: false, estimated: false, suggested_rate: riskFreeRate + synthetic.spread, ...synthetic,
        label: `Synthetic ${synthetic.rating} rating: risk-free rate + ${(synthetic.spread * 100).toFixed(2)}% spread (Damodaran large non-financial coverage table)` };
    }
  }
  return { required: true, estimated: true, suggested_rate: riskFreeRate + 0.01, rating: null, spread: null, interest_coverage: null,
    label: "Estimated — company does not disclose usable current-year interest expense" };
}
export function companyTypeWarnings(sic: number | null | undefined) {
  const warnings: string[] = [];
  if (sic === 6798) warnings.push("REIT — FFO/AFFO-based valuation is the industry-standard approach, not EBIT-based FCFF.");
  else if (sic !== null && sic !== undefined && finite(sic) && sic >= 6000 && sic <= 6799) warnings.push("Standard DCF may not be appropriate for financial companies — working capital and capex don't translate the same way; consider a dividend discount or P/B-based approach instead.");
  return warnings;
}
export function assertStandardDcfSupported(sic: number | null | undefined) {
  if (companyTypeWarnings(sic).length) throw new DcfInputError("Standard DCF is not supported for financial institutions / REITs yet");
}
export function shareCountChange(data: DcfData) {
  const latest = data.history.revenue?.[0];
  const shares = data.history.diluted_shares ?? [];
  if (!latest?.fiscal_year) return 0;
  const rows = Array.from({ length: 4 }, (_, i) => shares.find(row => row.fiscal_year === (latest.fiscal_year as number) - i));
  if (rows.some(row => !row || !finite(row.value) || row.value <= 0)) return 0;
  const changes = [0, 1, 2].map(i => (rows[i] as FinancialValue).value / (rows[i + 1] as FinancialValue).value - 1);
  return changes.reduce((sum, change) => sum + change, 0) / changes.length;
}
export function historicalAssumptions(data: DcfData) {
  const latest = data.history.revenue?.[0];
  if (!latest?.fiscal_year) throw new DcfInputError("Four annual revenue years are required.", ["revenue_history"]);
  const rows = Array.from({ length: 4 }, (_, i) => {
    const year = latest.fiscal_year as number - i;
    const revenue = data.history.revenue.find(row => row.fiscal_year === year);
    const income = data.history.operating_income?.find(row => row.fiscal_year === year && row.period.end === revenue?.period.end && row.period.start === revenue?.period.start);
    if (!revenue || !finite(revenue.value) || revenue.value <= 0 || !income || !finite(income.value)) throw new DcfInputError("Four period-aligned annual revenue and EBIT years are required.", [`revenue_or_operating_income_${year}`]);
    return { revenue: revenue.value, income: income.value };
  });
  const priorYear = rows[1];
  if (!priorYear) throw new DcfInputError("Prior-year revenue is missing.");
  return { revenue_growth_rate: latest.value / priorYear.revenue - 1,
    ebit_margin: rows.reduce((sum, row) => sum + row.income / row.revenue, 0) / 4,
    share_count_change: shareCountChange(data) };
}
export function impliedGrowthRate(tvExit: number, wacc: number, ufcf: number) {
  if (![tvExit, wacc, ufcf].every(finite) || tvExit + ufcf === 0) throw new DcfInputError("Invalid implied growth cross-check inputs.");
  return (tvExit * wacc - ufcf) / (tvExit + ufcf);
}
export function gordonEnterpriseValue(ufcfs: number[], wacc: number, growth: number) {
  if (!ufcfs.length || !finite(wacc) || wacc <= 0 || !finite(growth)) throw new DcfInputError("Invalid Gordon enterprise value inputs.");
  if (growth >= wacc) return null;
  const bridge = { excessCash: 0, investments: 0, debt: 0, preferred: 0, nci: 0, otherClaims: 0 };
  const core = valueFromFcfs({ fcfs: ufcfs, wacc, g: growth, bridge, dilutedShares: 1 });
  return core.gordon ? { terminal_value: core.gordon.terminal_value, discounted_terminal_value: core.gordon.discounted_terminal_value,
    enterprise_value: core.gordon.enterprise_value } : null;
}
export function breakevenTerminalGrowth(ufcfs: number[], wacc: number, targetEnterpriseValue: number): number | null {
  if (!finite(targetEnterpriseValue) || targetEnterpriseValue <= 0) return null;
  const evAt = (g: number) => gordonEnterpriseValue(ufcfs, wacc, g)?.enterprise_value ?? NaN;
  let lo = -0.95, hi = wacc - 1e-9;
  if (evAt(lo) > targetEnterpriseValue || evAt(hi) < targetEnterpriseValue) return null;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (evAt(mid) < targetEnterpriseValue) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
export function marketComparison(impliedPrice: number, marketPrice: number) {
  if (![impliedPrice, marketPrice].every(finite) || marketPrice <= 0) throw new DcfInputError("Invalid market comparison prices.");
  return { difference_pct: (impliedPrice / marketPrice - 1) * 100,
    deviation_warning: Math.abs(impliedPrice - marketPrice) > marketPrice * 0.4 };
}
export function balanceCheck(assets: number, liabilities: number, equity: number, year: number) {
  const gap = dollars(assets - liabilities - equity) || 0;
  if (![assets, liabilities, equity].every(finite) || gap !== 0) throw new DcfInputError(`Balance sheet does not balance in year ${year}: Assets minus Liabilities and Equity = ${gap}.`);
  return { balanced: true, gap, assets, liabilities, equity };
}

const NWC_FIELDS = ["receivables", "inventory", "other_operating_current_assets", "payables", "accrued_liabilities", "deferred_revenue"] as const;
/** Lines a company may simply not report as a separate balance-sheet caption; absent means zero, with a model note. */
export const OPTIONAL_NWC_FIELDS = ["other_operating_current_assets", "accrued_liabilities", "deferred_revenue"] as const;
const NWC_LABELS: Record<typeof NWC_FIELDS[number], string> = { receivables: "Receivables", inventory: "Inventory",
  other_operating_current_assets: "Other operating current assets", payables: "Accounts payable", accrued_liabilities: "Accrued liabilities", deferred_revenue: "Deferred revenue" };
export function nwcValues(components: WorkingCapitalComponents | undefined, label: string) {
  if (!components) throw new DcfInputError(`Missing ${label} operating working-capital components.`, NWC_FIELDS.map(field => `${field}_${label}`));
  const optional = (field: typeof NWC_FIELDS[number]) => (OPTIONAL_NWC_FIELDS as readonly string[]).includes(field);
  const absent = (field: typeof NWC_FIELDS[number]) => !components[field] || !finite(components[field]?.value);
  const missing = NWC_FIELDS.filter(field => !optional(field) && absent(field));
  if (missing.length) throw new DcfInputError(`Missing ${label} operating working-capital components. No zeros were invented.`, missing.map(field => `${field}_${label}`));
  const zeroed = NWC_FIELDS.filter(field => optional(field) && absent(field));
  const value = (field: typeof NWC_FIELDS[number]) => zeroed.includes(field) ? 0 : (components[field] as FinancialValue).value;
  const assets = value("receivables") + value("inventory") + value("other_operating_current_assets");
  const liabilities = value("payables") + value("accrued_liabilities") + value("deferred_revenue");
  const notes = zeroed.map(field => `${NWC_LABELS[field]} (${label} year): no such line reported in the annual filing; treated as zero in operating NWC.`);
  return { assets, liabilities, nwc: assets - liabilities, zeroed: zeroed.map(f => `${f}_${label}`), notes };
}
function requiredBridgeValue(item: FinancialValue | null | undefined, name: string) {
  if (!item || !finite(item.value)) throw new DcfInputError(`Missing audited equity bridge component: ${name}.`, [name]);
  return item.value;
}

export function calculateDcf(data: DcfData, assumptions: {
  beta: number; risk_free_rate: number; current_price: number;
  equity_risk_premium?: number; terminal_growth_rate?: number; cost_of_debt?: number;
  revenue_growth_rate?: number; ebit_margin?: number; share_count_change?: number;
  exit_multiple?: number; peer_exit_multiple?: number | null;
  /** Scenario shift added to the computed WACC (e.g. +0.01 for a bear case). Defaults to 0. */
  wacc_adjustment?: number;
  /** 5 (default): growth fades linearly to terminal by year 5. 10: two-stage — years 1–5 hold the starting growth, years 6–10 fade linearly to terminal. */
  forecast_years?: 5 | 10;
}) {
  assertStandardDcfSupported(data.company_profile?.sic);
  const { beta, risk_free_rate, current_price } = assumptions;
  const equity_risk_premium = assumptions.equity_risk_premium ?? 0.05;
  const terminal_growth_rate = assumptions.terminal_growth_rate ?? 0.025;
  if (![beta, risk_free_rate, current_price, equity_risk_premium, terminal_growth_rate].every(finite) || current_price <= 0) throw new DcfInputError("Invalid DCF assumptions.");
  const revenues = data.history.revenue ?? [], ebit = data.history.operating_income ?? [];
  const latest = revenues[0];
  if (!latest?.fiscal_year) throw new DcfInputError("Four annual revenue years are required.", ["revenue_history"]);
  const fields = ["depreciation_amortization", "capex", "cash", "diluted_shares", "income_tax_expense", "pretax_income"];
  const missing = fields.filter(name => !data.financials[name] || data.financials[name]?.period.end !== latest.period.end || data.financials[name]?.fiscal_year !== latest.fiscal_year);
  const revenueYears: FinancialValue[] = [], ebitYears: FinancialValue[] = [];
  for (let i = 0; i < 4; i++) {
    const year = latest.fiscal_year - i;
    const revenue = revenues.find(item => item.fiscal_year === year);
    const income = ebit.find(item => item.fiscal_year === year && item.period.end === revenue?.period.end && item.period.start === revenue?.period.start);
    if (!revenue || revenue.value <= 0) missing.push(`revenue_${year}`); else revenueYears.push(revenue);
    if (!income) missing.push(`operating_income_${year}`); else ebitYears.push(income);
  }
  if (missing.length) throw new DcfInputError("DCF blocked: missing or out-of-period annual financial inputs. No estimates were substituted.", [...new Set(missing)]);
  const value = (key: string) => {
    const item = data.financials[key];
    if (!item || !finite(item.value)) throw new DcfInputError(`Invalid ${key}.`, [key]);
    return item.value;
  };
  const pretax = value("pretax_income"), shares = value("diluted_shares");
  if (pretax === 0 || shares <= 0) throw new DcfInputError("Pretax income must be nonzero and diluted shares must be positive.");
  const warnings: string[] = [];
  const reported_tax_rate = value("income_tax_expense") / pretax;
  const tax_rate_normalized = pretax < 0 || reported_tax_rate < 0 || reported_tax_rate > 0.4;
  if (tax_rate_normalized) warnings.push(pretax < 0
    ? "Tax rate normalized to the 21% statutory rate — the company reported a loss in the base year."
    : `Tax rate normalized to the 21% statutory rate — reported effective tax rate was outside a representative range (0–40%): ${(reported_tax_rate * 100).toFixed(2)}%.`);
  const tax_rate = tax_rate_normalized ? 0.21 : reported_tax_rate;
  const priorRevenue = revenueYears[3], priorYearRevenue = revenueYears[1];
  if (!priorRevenue || !priorYearRevenue) throw new DcfInputError("Prior revenue years are missing.");
  const historical_cagr = (latest.value / priorRevenue.value) ** (1 / 3) - 1;
  const latest_year_growth = latest.value / priorYearRevenue.value - 1;
  const historical_ebit_margin = revenueYears.reduce((sum, revenue, i) => sum + (ebitYears[i]?.value ?? NaN) / revenue.value, 0) / 4;
  const revenue_growth_rate = assumptions.revenue_growth_rate ?? latest_year_growth;
  const share_count_change = assumptions.share_count_change ?? shareCountChange(data);
  const ebit_margin = assumptions.ebit_margin ?? historical_ebit_margin;
  if (!finite(share_count_change) || share_count_change <= -1) throw new DcfInputError("Share count change must be greater than -100%.");
  if (!finite(revenue_growth_rate) || revenue_growth_rate <= -1 || !finite(ebit_margin)) throw new DcfInputError("Revenue growth must be greater than -100% and EBIT margin must be finite.");
  const base_ebit = ebitYears[0]?.value ?? NaN;
  if (base_ebit < 0) throw new DcfInputError("Base-year EBIT must be non-negative for this forecast model.", ["operating_income"]);
  const currentNwc = nwcValues(data.operating_working_capital?.current, "current");
  const priorNwcValues = nwcValues(data.operating_working_capital?.prior, "prior");
  const change_nwc = currentNwc.nwc - priorNwcValues.nwc;
  const nwc_ratio = currentNwc.nwc / latest.value;
  const da_ratio = value("depreciation_amortization") / latest.value;
  const capex_ratio = value("capex") / latest.value;
  const base_ufcf = fcff({ ebit: base_ebit, taxRate: tax_rate, da: value("depreciation_amortization"), capex: value("capex"), deltaNwc: change_nwc });
  if (base_ufcf < 0) warnings.push("Base-year unlevered free cash flow is negative — review the operating assumptions before trusting this output.");
  const linked = (name: string) => {
    const item = data.linked_financials?.[name];
    if (!item || !finite(item.value) || item.fiscal_year !== latest.fiscal_year || item.period.end !== latest.period.end || (latest.accession_number && item.accession_number !== latest.accession_number)) throw new DcfInputError("Missing or out-of-period audited opening balance for linked statements.", [name]);
    return item.value;
  };
  const opening_assets = linked("total_assets"), opening_liabilities = linked("total_liabilities"), opening_equity = linked("total_equity");
  balanceCheck(opening_assets, opening_liabilities, opening_equity, 0);
  const opening_ppe = linked("ppe"), opening_retained_earnings = linked("retained_earnings");
  const bridgeData = data.equity_bridge;
  if (!bridgeData) throw new DcfInputError("Missing audited equity bridge.", ["equity_bridge"]);
  const bridge: EquityBridgeInput = {
    excessCash: requiredBridgeValue(bridgeData.excess_cash, "excess_cash"), investments: requiredBridgeValue(bridgeData.investments, "investments"),
    debt: requiredBridgeValue(bridgeData.debt, "debt"), preferred: requiredBridgeValue(bridgeData.preferred, "preferred"),
    nci: requiredBridgeValue(bridgeData.nci, "nci"), otherClaims: 0,
  };
  if (Object.values(bridge).some(value => !finite(value) || value < 0)) throw new DcfInputError("Equity bridge balances must be finite and non-negative.");
  const debt = bridge.debt;
  const opening_cash = value("cash");
  const other_assets = opening_assets - opening_cash - currentNwc.assets - opening_ppe;
  const other_liabilities = opening_liabilities - currentNwc.liabilities - debt;
  const other_equity = opening_equity - opening_retained_earnings;
  const cost_of_equity = risk_free_rate + beta * equity_risk_premium;
  const debtInput = debtCostInput(data, risk_free_rate);
  const hasOverride = assumptions.cost_of_debt !== undefined;
  if (hasOverride && (!finite(assumptions.cost_of_debt) || (assumptions.cost_of_debt as number) < 0 || (assumptions.cost_of_debt as number) > 1)) throw new DcfInputError("Cost of Debt must be between 0% and 100%.", ["cost_of_debt"]);
  if (debtInput.required && !hasOverride) throw new DcfInputError("Enter Cost of Debt (0–100%) because current-year interest expense is not disclosed or usable.", ["cost_of_debt"]);
  const cost_of_debt = hasOverride ? assumptions.cost_of_debt as number : debt === 0 ? 0 : debtInput.suggested_rate as number;
  const after_tax_cost_of_debt = cost_of_debt * (1 - tax_rate);
  const market_cap = current_price * shares;
  const equity_weight = debt === 0 ? 1 : market_cap / (market_cap + debt), debt_weight = 1 - equity_weight;
  const base_wacc = debt === 0 ? cost_of_equity : equity_weight * cost_of_equity + debt_weight * after_tax_cost_of_debt;
  const wacc_adjustment = assumptions.wacc_adjustment ?? 0;
  if (!finite(wacc_adjustment)) throw new DcfInputError("WACC adjustment must be finite.");
  const wacc = base_wacc + wacc_adjustment;
  if (!finite(wacc) || wacc <= 0) throw new DcfInputError("WACC is invalid.");
  if (terminal_growth_rate >= wacc) throw new DcfInputError("Terminal growth rate must be strictly below WACC.");
  let prior = latest.value, priorPpe = opening_ppe, priorCash = opening_cash, priorDebt = debt, priorRetained = opening_retained_earnings;
  let priorNwc = currentNwc.nwc, priorShares = shares;
  const horizon = assumptions.forecast_years ?? 5;
  if (horizon !== 5 && horizon !== 10) throw new DcfInputError("Forecast horizon must be 5 or 10 years.");
  const projections = Array.from({ length: horizon }, (_, index) => {
    const year = index + 1;
    const growth_rate = horizon === 10
      ? (index < 5 ? revenue_growth_rate : revenue_growth_rate + (terminal_growth_rate - revenue_growth_rate) * (index - 4) / 5)
      : revenue_growth_rate + (terminal_growth_rate - revenue_growth_rate) * index / 4;
    const revenue = prior * (1 + growth_rate); prior = revenue;
    const operating_income = revenue * ebit_margin;
    const projected_nopat = nopat({ ebit: operating_income, taxRate: tax_rate });
    // 10-year horizon: D&A = base depreciation rate (base D&A ÷ opening PP&E) × beginning PP&E, so a long forecast never depreciates PP&E below zero.
    const da = horizon === 10 && opening_ppe > 0 ? dollars(priorPpe * value("depreciation_amortization") / opening_ppe) : dollars(revenue * da_ratio), capex = dollars(revenue * capex_ratio);
    const nwc = dollars(revenue * nwc_ratio), delta_nwc = dollars(nwc - priorNwc);
    const operating_assets = dollars(currentNwc.assets / latest.value * revenue);
    const operating_liabilities = dollars(operating_assets - nwc);
    const interest_expense = dollars(priorDebt * cost_of_debt);
    const pretax_income = operating_income - interest_expense;
    const income_tax_expense = pretax_income * tax_rate;
    const net_income = dollars(pretax_income - income_tax_expense);
    const operating_cash_flow = dollars(net_income + da - delta_nwc);
    const projected_shares = priorShares * (1 + share_count_change);
    const investing_cash_flow = -capex, financing_cash_flow = 0;
    const net_change_cash = dollars(operating_cash_flow + investing_cash_flow + financing_cash_flow);
    const ppe = dollars(priorPpe + capex - da), cash = dollars(priorCash + net_change_cash);
    const total_debt = priorDebt, retained_earnings = dollars(priorRetained + net_income);
    const assets = dollars(cash + operating_assets + ppe + other_assets);
    const liabilities = dollars(operating_liabilities + total_debt + other_liabilities);
    const equity = dollars(retained_earnings + other_equity);
    const balance_check = balanceCheck(assets, liabilities, equity, year);
    if (ppe < 0 || cash < 0) throw new DcfInputError(`Year ${year} has negative ${ppe < 0 ? "PP&E" : "cash"}; add an explicit asset or financing assumption instead of using a balancing plug.`);
    const ufcf = fcff({ ebit: operating_income, taxRate: tax_rate, da, capex, deltaNwc: delta_nwc });
    const beginning_balances = { ppe: priorPpe, cash: priorCash, total_debt: priorDebt, retained_earnings: priorRetained, nwc: priorNwc, diluted_shares: priorShares };
    priorPpe = ppe; priorCash = cash; priorDebt = total_debt; priorRetained = retained_earnings; priorNwc = nwc; priorShares = projected_shares;
    return { year, fiscal_year: latest.fiscal_year as number + year, revenue, revenue_growth_rate: growth_rate, operating_income, nopat: projected_nopat,
      interest_expense, pretax_income, income_tax_expense, net_income, depreciation_amortization: da, capex, change_nwc: delta_nwc,
      operating_cash_flow, investing_cash_flow, financing_cash_flow, net_change_cash, beginning_balances, diluted_shares: projected_shares,
      balance_sheet: { cash, operating_assets, ppe, other_assets, assets, operating_liabilities, total_debt, other_liabilities, liabilities, retained_earnings, other_equity, equity, nwc },
      balance_check, ufcf, discounted_ufcf: ufcf / (1 + wacc) ** year };
  });
  const finalYear = projections[horizon - 1];
  if (!finalYear) throw new DcfInputError("Final projection year is missing.");
  const ebitda_year_5 = finalYear.operating_income + finalYear.depreciation_amortization;
  const base_ebitda = base_ebit + value("depreciation_amortization");
  const market_enterprise_value = market_cap + debt + bridge.preferred + bridge.nci + bridge.otherClaims - bridge.excessCash - bridge.investments;
  const exit_multiple_default = base_ebitda > 0 ? market_enterprise_value / base_ebitda : null;
  if (assumptions.exit_multiple !== undefined && (!finite(assumptions.exit_multiple) || assumptions.exit_multiple <= 0)) throw new DcfInputError("Exit multiple must be a positive number.");
  const peerDefault = assumptions.peer_exit_multiple;
  if (peerDefault != null && (!finite(peerDefault) || peerDefault <= 0)) throw new DcfInputError("Peer exit multiple must be positive.");
  const exit_multiple = assumptions.exit_multiple ?? peerDefault ?? exit_multiple_default;
  const exit_multiple_source = assumptions.exit_multiple !== undefined ? "user_input" : peerDefault != null ? "peer_median_ev_ebitda"
    : exit_multiple_default !== null ? "placeholder_company_trailing_ev_ebitda" : "unavailable";
  if (exit_multiple_source === "placeholder_company_trailing_ev_ebitda") warnings.push("Exit multiple fallback placeholder — fewer than two resolved peers; using the company's own trailing EV/EBITDA, not a real peer comp.");
  const coreInput: ValueFromFcfsInput = { fcfs: projections.map(row => row.ufcf), wacc, g: terminal_growth_rate,
    ...(exit_multiple !== null && ebitda_year_5 > 0 ? { exitMultiple: exit_multiple, ebitdaN: ebitda_year_5 } : { ebitdaN: ebitda_year_5 }),
    bridge, dilutedShares: shares, price: current_price };
  const core = valueFromFcfs(coreInput);
  const gordon = core.gordon;
  if (!gordon) throw new DcfInputError("Gordon valuation is unavailable.");
  if (core.tv_methods_differ_over_25pct) warnings.push(`Terminal methods differ by ${Math.abs(core.tv_method_ev_difference_pct ?? 0).toFixed(1)}% of Gordon enterprise value (over 25%).`);
  if (core.exit?.implied_growth_rate !== undefined && (core.exit?.implied_growth_rate ?? 0) > 0.04) warnings.push(`Implied growth cross-check: the exit multiple's terminal value would require ${((core.exit?.implied_growth_rate ?? 0) * 100).toFixed(2)}% perpetual growth — above the ~4% long-run nominal GDP rule of thumb.`);
  if (!core.exit) warnings.push("Exit-multiple cross-check unavailable — terminal EBITDA or the selected multiple is not positive.");
  const sensitivity = valueSensitivity(coreInput);
  const terminal_exit = core.exit ? { terminal_value: core.exit.terminal_value, discounted_terminal_value: core.exit.discounted_terminal_value,
    enterprise_value: core.exit.enterprise_value, equity_value: core.exit.equity_value, implied_share_price: core.exit.implied_share_price,
    terminal_pct_of_ev: core.exit.terminal_pct_of_ev, exit_multiple: core.exit.exit_multiple, exit_multiple_source, ebitda_year_5, ebitda_year_10: ebitda_year_5 } : null;
  return { wacc, enterprise_value: gordon.enterprise_value, equity_value: gordon.equity_value, implied_share_price: gordon.implied_share_price,
    ...marketComparison(gordon.implied_share_price, current_price), current_price, fiscal_year: latest.fiscal_year, share_count_basis: data.financials.diluted_shares,
    projections, terminal_value: gordon.terminal_value, discounted_terminal_value: gordon.discounted_terminal_value, warnings,
    terminal: { gordon: { terminal_value: gordon.terminal_value, discounted_terminal_value: gordon.discounted_terminal_value,
      terminal_pct_of_ev: gordon.terminal_pct_of_ev, implied_multiple: gordon.implied_exit_multiple }, exit_multiple: terminal_exit,
      cross_checks: { implied_growth_rate: core.exit?.implied_growth_rate ?? null, implied_multiple: gordon.implied_exit_multiple },
      breakeven_growth_rate: breakevenTerminalGrowth(coreInput.fcfs, wacc, market_enterprise_value), market_enterprise_value },
    valuation_core: core, sensitivity: { wacc_values: sensitivity.wacc_values, growth_values: sensitivity.growth_values, cells: sensitivity.cells },
    exit_multiple_sensitivity: { multiples: sensitivity.exit_multiples, cells: sensitivity.exit_multiple_cells },
    equity_bridge: { ...bridgeData, other_claims: { value: 0, tag: "No additional claims modeled" }, numeric: bridge },
    opening_balance_check: balanceCheck(opening_assets, opening_liabilities, opening_equity, 0),
    assumptions: { beta, risk_free_rate, equity_risk_premium, terminal_growth_rate, revenue_growth_rate, ebit_margin, share_count_change,
      cost_of_debt, cost_of_debt_estimated: debtInput.required || (hasOverride && debtInput.estimated), tax_rate_normalized,
      cost_of_debt_source: debt === 0 ? "zero_debt" : hasOverride ? debtInput.required ? "user_estimate" : "user_override" : "synthetic_rating",
      synthetic_rating: debtInput.rating, credit_spread: debtInput.spread, interest_coverage: debtInput.interest_coverage,
      exit_multiple, exit_multiple_source },
    derived: { tax_rate, historical_cagr, latest_year_growth, historical_ebit_margin, base_ufcf, nwc_current: currentNwc.nwc,
      nwc_prior: priorNwcValues.nwc, change_nwc, nwc_ratio, da_ratio, capex_ratio, change_nwc_ratio: change_nwc / latest.value,
      operating_assets_current: currentNwc.assets, operating_liabilities_current: currentNwc.liabilities, market_cap, cost_of_equity,
      cost_of_debt, after_tax_cost_of_debt, equity_weight, debt_weight },
    model_notes: ["Dividends are not modeled; future addition.", horizon === 10 ? "Two-stage 10-year forecast: years 1–5 hold the starting revenue growth; years 6–10 fade linearly to the terminal growth rate; D&A is the base-year depreciation rate applied to beginning PP&E." : "Near-term revenue growth fades linearly to the terminal growth rate by year five.",
      "Operating NWC includes receivables, inventory and other operating current assets less payables, accrued liabilities and deferred revenue. Cash, securities and all current financing are excluded. Projected NWC is held at the base-year percentage of revenue.",
      "Cost of debt uses the risk-free rate plus a Damodaran large-non-financial synthetic-rating spread based on EBIT / interest expense, unless the user overrides it. It is not interest expense divided by debt.",
      "Market-value weights use diluted shares × current price and audited interest-bearing debt. Zero-debt companies use WACC = cost of equity.",
      "Equity bridge adds cash and current/non-current marketable securities, then subtracts interest-bearing debt including finance leases, preferred stock and noncontrolling interest. Unreported optional bridge lines are zero only when no such SEC line is reported; see source notes.",
      "Projected diluted shares roll forward from the latest audited annual weighted-average diluted shares; financing cash flows are excluded from unlevered FCF. Debt, other assets and other liabilities are carried flat with no balancing plugs.",
      ...currentNwc.notes, ...priorNwcValues.notes, ...(bridgeData.notes ?? []), "Exit-multiple terminal value is a cross-check only; Gordon Growth remains the headline valuation."],
  };
}
