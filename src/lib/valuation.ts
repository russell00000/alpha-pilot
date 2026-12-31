import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Shapes returned by the `valuation` edge function (ValuationResult). All ratios are decimals. */
export type ScenarioName = "bear" | "base" | "bull";
export interface PeerMultiple { ticker: string; multiple: number; included: boolean; reason: string | null }
export interface PeerInputs { multiple_key: string; median: number | null; p25: number | null; p75: number | null; peers: PeerMultiple[] }
export interface ValuationMethod {
  id: string; label: string; status: "used" | "dropped" | "cross_check" | "flagged"; default_weight: number; weight: number; flags?: string[];
  value_per_share: number | null; reason: string | null; inputs: Record<string, any>;
  scenarios: Record<ScenarioName, number | null>; tv_pct: number | null;
}
export interface FinancialLine { value: number; tag: string; period?: { end: string }; form?: string; accession_number?: string; components?: FinancialLine[] }
export interface DcfModel {
  fiscal_year: number;
  projections: { year: number; fiscal_year: number; revenue: number; revenue_growth_rate: number; ebit: number; nopat: number; depreciation_amortization: number; capex: number; change_nwc: number; ufcf: number; discounted_ufcf: number }[];
  wacc_build: { risk_free_rate: number; beta: number; beta_detail?: BetaDetail | null; equity_risk_premium: number; erp_as_of?: string | null; erp_source?: string; erp_fallback?: boolean; cost_of_equity: number; cost_of_debt: number; cost_of_debt_estimated: boolean; cost_of_debt_source: string; tax_rate: number; after_tax_cost_of_debt: number; equity_weight: number; debt_weight: number; market_cap: number; wacc: number };
  terminal: { growth_rate: number; gordon: { terminal_value: number; discounted_terminal_value: number; terminal_pct_of_ev: number; implied_multiple: number | null };
    exit: { terminal_value: number; discounted_terminal_value: number; enterprise_value: number; equity_value: number; implied_share_price: number; terminal_pct_of_ev: number; exit_multiple: number; ebitda_year_5: number } | null;
    cross_checks: { implied_growth_rate: number | null; implied_multiple: number | null } };
  enterprise_value: number; equity_value: number; implied_share_price: number;
  equity_bridge: { excess_cash: FinancialLine | null; investments: FinancialLine | null; debt: FinancialLine | null; preferred: FinancialLine | null; nci: FinancialLine | null; notes: string[];
    numeric: { excessCash: number; investments: number; debt: number; preferred: number; nci: number; otherClaims: number } };
  sensitivity: { wacc_values: number[]; growth_values: number[]; cells: (number | null)[][] };
  exit_multiple_sensitivity: { multiples: number[]; cells: (number | null)[] };
  model_notes: string[];
}
export interface ValuationResult {
  news_trigger_at?: string | null;
  ticker: string; company_name: string | null; as_of: string;
  price: { value: number; as_of: string | null; source: string };
  classification: { type: string; rule: string; metrics: Record<string, any>; sic_description?: string | null; flags?: string[]; hysteresis?: { note: string; held: boolean } | null };
  weights: { defaults: Record<string, number>; normalized: Record<string, number>; available_share: number; renormalization_notes: string[] };
  methods: ValuationMethod[];
  target_stability?: { trials: number; failed: number; max_change: number | null } | null;
  target_steps?: { unchanged: number; peers: number } | null;
  target_history_weight?: number | null;
  target_peers?: {label:string;tickers:string[]}[];
  earnings_basis_conflict?: boolean;
  target_basis?: string | null;
  large_move?: boolean;
  peer_target_reason?: string | null;
  peer_target_12m?: number | null;
  balanced_12m?: { target: number; analyst_weight: number; upside: number; reason: string | null } | null;
  analyst_score?: number | null;
  fair_value: number | null; upside: number | null;
  scenarios: Record<ScenarioName, { value: number | null; move: number | null; probability: number; assumptions: Record<string, any> }>;
  probability_weighted_value: number | null; probability_weights: Record<ScenarioName, number>;
  verdict: { label: "Undervalued" | "Fairly valued" | "Overvalued" | "Insufficient data" | "Valuation under review"; upside: number | null; confidence: string; text: string; thresholds: { undervalued_min_upside: number; overvalued_max_upside: number } };
  confidence: { level: "High" | "Medium" | "Low"; reasons: string[]; metrics: { data_completeness: number; method_spread: number | null; dcf_terminal_value_share: number | null } };
  risk: { label: "Low" | "Medium" | "High" | null; beta: number | null; volatility_1y: number | null; reasons: string[] };
  analyst: { recommendation: { period: string; strong_buy: number; buy: number; hold: number; sell: number; strong_sell: number; total: number } | null;
    targets: { mean: number; high: number | null; low: number | null; count: number | null } | null; targets_reason: string | null; source: string };
  dcf_model: DcfModel | null;
  reverse_dcf?: { implied_cagr_5y: number | null; base_cagr_5y: number; wacc: number; ebit_margin: number; forecast_years: number; gap_vs_base: number | null; gap_limit: number; flagged: boolean; text: string; note: string; expectation?: "above" | "below" | "in_line" | null } | null;
  /** Needs-review gate for large caps far from price and consensus; public sees "Valuation under review" while pending. */
  review?: { required?: boolean; status: "not_required" | "pending" | "approved"; reason?: string | null } | null;
  equity_risk_premium?: { rate: number | null; as_of: string | null; source?: string; fallback?: boolean } | null;
  flags?: string[];
  peers: { tickers: string[]; notes: string[]; source?: string; curated?: { rationale: string } | null };
  risk_free_rate: { rate: number; as_of: string; tenor: string; fallback_used: boolean; stale: boolean; business_days_old: number } | null;
  warnings: string[];
  /** True for the public summary served to non-admins: model internals are stripped server-side. */
  model_private?: boolean;
}

export class ValuationError extends Error {
  constructor(public kind: "signin" | "error", message: string) { super(message); }
}

/** The single source of every valuation number on the stock page. */
export function useValuation(ticker: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["valuation", ticker],
    enabled: Boolean(ticker) && enabled,
    staleTime: 10 * 60 * 1000,
    refetchInterval: query => query.state.error instanceof ValuationError && query.state.error.kind === "signin" ? false : 15 * 60 * 1000,
    refetchIntervalInBackground: false,
    retry: false,
    queryFn: async (): Promise<ValuationResult> => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new ValuationError("signin", "Sign in to see our valuation.");
      const { data, error } = await supabase.functions.invoke("valuation", { body: { ticker } });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const detail = ctx ? await ctx.json().catch(() => null) : null;
        if (ctx?.status === 401) throw new ValuationError("signin", "Your session has expired. Sign in again to see our valuation.");
        throw new ValuationError("error", detail?.error ?? "Valuation temporarily unavailable. Try again.");
      }
      return data as ValuationResult;
    },
  });
}

export const TYPE_LABELS: Record<string, string> = {
  stable_compounder: "Stable compounder", high_growth: "High-growth company", unprofitable_growth: "Unprofitable growth company",
  cyclical: "Cyclical company", mature: "Mature company", financial: "Financial institution", reit: "Real estate investment trust (REIT)",
};
export const TYPE_MEANING: Record<string, string> = {
  stable_compounder: "Peer earnings multiples lead for steady businesses. A discounted cash flow model provides a secondary check.",
  mature: "We start with peer multiples and use DCF as a secondary check.",
  high_growth: "Five-year projections and terminal value dominate a DCF for fast growers, so forward multiples versus peers lead and the DCF is a lower-weight cross-check.",
  unprofitable_growth: "With negative earnings or cash flow, profit-based methods don't work; we prioritize peer EV/Sales and check historical multiples.",
  cyclical: "Profits swing with the cycle, so we use average (mid-cycle) margins in the DCF and EV/EBITDA on mid-cycle EBITDA.",
  financial: "For banks, debt is raw material rather than financing, so free-cash-flow DCF doesn't apply. We value it on book value (P/B) and earnings (P/E) against bank peers.",
  reit: "REITs pay out most earnings and report large non-cash depreciation, so a free-cash-flow DCF misleads. We use price to funds from operations (P/FFO) and P/B against REIT peers.",
};
export const METHOD_FORMULAS: Record<string, string> = {
  relative_peers: "Peer multiples applied to matching metrics. Enterprise values are converted to equity before dividing by shares.",
  forward_exit: "Projected second-year earnings per share times peer forward P/E, discounted one year.",
  own_history: "The company's past multiples applied to comparable fundamentals.",
  dcf_gordon: "Value = Σ FCFₜ/(1+WACC)ᵗ + [FCF₅ × (1+g)/(WACC − g)]/(1+WACC)⁵, then + cash + investments − debt − preferred − NCI, ÷ diluted shares.",
  dcf_exit: "Same 5-year FCFs; terminal value = peer median EV/EBITDA × year-5 EBITDA, discounted 5 years, then the equity bridge ÷ diluted shares.",
  peer_comps: "Average of: peer median P/E × trailing EPS, and (peer median EV/EBITDA × EBITDA − net debt and other claims) ÷ diluted shares.",
  forward_multiples: "Average of: peer median forward P/E × forward EPS, and (peer median EV/EBITDA × EBITDA − net claims) ÷ diluted shares.",
  ev_ebitda: "(Peer median EV/EBITDA × EBITDA − net claims) ÷ diluted shares.",
  ev_sales: "(Applied EV/Sales × matching revenue − net claims) ÷ diluted shares.",
  pb: "Peer median price/book × book value per share.",
  pe: "Peer P/E × earnings per share, matched to the same forecast or trailing period.",
  p_ffo: "Peer median price/FFO × FFO per share (FFO = net income + D&A − gains on property sales).",
};
export const MULTIPLE_LABELS: Record<string, string> = { pe_mid: "Mid-cycle P/E", ev_ebitda_mid: "Mid-cycle EV/EBITDA", p_fcf: "Trailing P/FCF", pe_ttm: "P/E", forward_pe: "Forward P/E", ev_ebitda: "EV/EBITDA", ev_sales: "EV/Sales", pb: "P/B", p_ffo: "P/FFO" };

export interface BetaDetail {
  used: "blume_adjusted" | "bottom_up"; value: number; reason: string;
  raw: { beta: number; standard_error: number; r_squared: number; observations: number } | null; raw_source: string; adjusted: number | null;
  bottom_up: { value: number; median_unlevered: number; company_debt_to_equity: number; tax_rate: number;
    peers: { ticker: string; levered_beta: number; debt_to_equity: number; unlevered_beta: number; beta_source?: string }[] } | null;
  bottom_up_unavailable_reason: string | null;
  rules: { raw_range: [number, number]; max_standard_error: number; blume: string };
}
