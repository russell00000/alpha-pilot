// Valuation engine v2 configuration. Every threshold, weight and scenario
// shift lives here so the engine stays deterministic and auditable.
// All ratios are decimals (0.15 = 15%).
export type CompanyType = "financial" | "reit" | "stable_compounder" | "high_growth" | "unprofitable_growth" | "cyclical" | "mature";
export type MethodId = "dcf_gordon" | "dcf_exit" | "peer_comps" | "forward_multiples" | "ev_ebitda" | "ev_sales" | "pb" | "pe" | "p_ffo" | "relative_peers" | "own_history" | "forward_exit";

export const MODEL_VERSION = "valuation-v5.2";
export const CLASSIFICATION = {
  commodity_sics: [1311, 2911] as readonly number[],
  /** Annual fiscal years used for classification metrics. */
  lookback_years: 5,
  /** Minimum annual revenue years needed before rule-based classification applies. */
  min_years: 3,
  /** SIC 6000–6799 are financial institutions; 6798 is carved out as REIT. */
  financial_sic: [6000, 6799] as const,
  reit_sic: 6798,
  /** high_growth / unprofitable_growth: revenue CAGR at or above this. */
  high_growth_cagr: 0.15,
  /** high_growth also fires when the latest year's growth is at or above this. */
  high_growth_latest: 0.25,
  /** stable_compounder: CAGR below high_growth_cagr AND growth std dev below this (8pp). */
  stable_growth_std_max: 0.08,
  /** stable_compounder: EBIT margin std dev below this (5pp); cyclical at or above it. */
  margin_std_threshold: 0.05,
  /** stable_compounder: positive FCF in at least this many of the lookback years. */
  stable_min_positive_fcf_years: 4,
  /** cyclical = repeated downturns: revenue declined year-over-year in at least this many of the last cyclical_decline_window growth years… */
  cyclical_min_revenue_declines: 2,
  /** Growth years scanned for revenue declines (7 growth years = 8 annual revenues). */
  cyclical_decline_window: 7,
  /** …or at least this many separate EBIT-margin drawdowns… */
  cyclical_min_drawdowns: 2,
  /** …each at least this far (8pp) below the prior peak margin… */
  cyclical_drawdown_pp: 0.08,
  /** …within this many annual margins (10 years). A drawdown ends once margin recovers to within drawdown_recovery_pp of its peak. */
  cyclical_drawdown_years: 10,
  drawdown_recovery_pp: 0.04,
  /** One downturn + revenue CAGR ≥ this + latest margin within cyclicality_near_high_pp of its highest → high_growth with a cyclicality-risk flag. */
  cyclicality_risk_cagr: 0.3,
  cyclicality_near_high_pp: 0.05,
  /** Annual revenues kept for classification (decline window + 1, up to drawdown_years). */
  history_years: 10,
} as const;

/**
 * Default method weights by company type (v5: peer comparables + exit multiples).
 * Fair value comes from what the market pays for comparable companies:
 *  - relative_peers: peer multiples (profile-specific earnings, enterprise and cash flow weights);
 *  - forward_exit: analysts' next-year EPS rolled one more year at a faded implied growth rate, priced at the
 *    peers' forward P/E (the exit multiple) and discounted one year at the cost of equity;
 *  - dcf_exit: DCF whose terminal value is the peers' EV/EBITDA (an exit multiple, never the company's own).
 * The Gordon-growth DCF and own-history multiples are cross-checks (weight 0): shown, never moving fair value.
 * Cyclicals: peers are mid-cycle × through-cycle; forward_exit is a zero-weight check.
 */
export const DEFAULT_WEIGHTS: Record<CompanyType, Partial<Record<MethodId, number>>> = {
  stable_compounder: { relative_peers: 0.70, forward_exit: 0.15, dcf_exit: 0.15, dcf_gordon: 0, own_history: 0 },
  mature: { relative_peers: 0.70, forward_exit: 0.15, dcf_exit: 0.15, dcf_gordon: 0, own_history: 0 },
  high_growth: { relative_peers: 0.70, forward_exit: 0.20, dcf_exit: 0.1, dcf_gordon: 0, own_history: 0 },
  cyclical: { relative_peers: 0.80, forward_exit: 0, dcf_exit: 0.20, dcf_gordon: 0, own_history: 0 },
  unprofitable_growth: { ev_sales: 0.8, own_history: 0.2 },
  // Financials and REITs keep their peer methods; own history is a small anchor.
  financial: { pb: 0.60, pe: 0.30, own_history: 0.1 },
  reit: { p_ffo: 0.55, pb: 0.25, own_history: 0.2 },
};
/** Forward exit-multiple method. */
// Patch revision participates in the cache key. Queue reports group the v5.2 series.
export const TARGET_REVISION = "balanced-1";
export const FORWARD_EXIT = {
  peer_log_weight: 0.5,
  /** Analyst-implied next-year EPS growth (forward EPS ÷ trailing EPS − 1) is clamped to this range… */
  implied_growth_min: -0.3, implied_growth_max: 0.6,
  /** …then faded for the second year (year-2 growth = fade × implied growth)… */
  fade: 0.6,
  /** …and clamped again. Without trailing EPS, the same fade applies to revenue growth. */
  year2_growth_min: -0.1, year2_growth_max: 0.25,
  /** Cost of equity (risk-free + beta × ERP) is kept inside this range. */
  ke_min: 0.06, ke_max: 0.14,
  /** Year-2 growth comes from trailing revenue growth (GAAP-consistent) when available. Analyst-implied EPS growth
   *  compares adjusted forward EPS with GAAP trailing EPS, so one-off charges or gains distort it; it is the fallback. */
  prefer_revenue_growth: true,
  /** Cyclicals never extrapolate: year-2 EPS growth is capped at this (0 = hold forward earnings flat). */
  cyclical_year2_growth_max: 0,
  /** The company's own forward P/E against the peers' median: outside this band the market is telling us its forward
   *  earnings are not comparable (peak-cycle earnings priced at a trough multiple, or depressed earnings), so the
   *  forward exit is flagged rather than pricing those earnings at a normal peer multiple. */
  own_vs_peer_forward_pe: [0.4, 3] as const,
} as const;
export const RELATIVE_METHODS: MethodId[] = ["relative_peers", "forward_exit", "own_history", "ev_sales", "pb", "pe", "p_ffo"];

/**
 * Quality-adjusted peer multiples (used when the growth/margin regression is not usable, which is most curated
 * sets): each peer's multiple is scaled by how the company compares with that peer, then the median is taken.
 *   factor = ((1 + g_company) / (1 + g_peer)) ^ (growth_years × growth_shrink) × (m_company / m_peer) ^ margin_exponent[key]
 * Growth is trailing revenue growth clamped to growth_clamp and only partly trusted (shrink; tuned down after the
 * first live panel, where the stronger setting overshot consensus by 10-60% for high-quality names), compounded over
 * growth_years of excess growth; margin is EBIT margin. Earnings multiples already contain margin, so they get a
 * small quality exponent; EV/Sales scales fully with margin. Each factor is clamped to factor_clamp so one odd peer
 * cannot swing the answer. Banks/insurers and REITs are not adjusted (margin is not meaningful there).
 */
export const QUALITY = {
  growth_years: 3,
  growth_shrink: 0.3,
  growth_clamp: [-0.1, 0.4] as const,
  margin_exponent: { pe_ttm: 0.15, forward_pe: 0.15, ev_ebitda: 0.15, p_fcf: 0.15, ev_sales: 1, pb: 0, p_ffo: 0, pe_mid: 0, ev_ebitda_mid: 0 } as Record<string, number>,
  min_margin: 0.02,
  factor_clamp: [0.75, 1.35] as const,
  min_peers: 3,
} as const;

export const RELATIVE = {
  /** Growth/quality regression needs at least this many peers with growth and EBIT margin… */
  min_regression_peers: 6,
  /**
   * …and an R² that clears BOTH of the following; otherwise the plain peer median is used.
   *
   * min_r2 is a floor on explanatory power: a fit can be statistically significant and still
   * explain little of the spread, which is not a basis for pricing a company.
   *
   * regression_alpha is the significance level. A fixed R² threshold cannot be right at every
   * peer count, because the null distribution of R² depends on n: with 2 predictors and an
   * intercept, R² on pure noise averages 2/(n−1), which is 0.40 at the 6-peer floor — above a
   * 0.3 bar. Measured, 58% of noise cleared it at n=6. See minR2ForPeers in relative.ts.
   */
  min_r2: 0.3,
  regression_alpha: 0.05,
  /** Own-history multiples: fiscal years used (cyclicals use the longer through-cycle window). */
  history_years: 5, cyclical_history_years: 7,
  min_history_years: 3,
  /** Above this 5-year revenue CAGR, past multiples were set on much smaller earnings (multiples compress as
   *  earnings grow), so own-history multiples are not comparable and get weight 0. Cyclicals (through-cycle),
   *  financials, REITs and EV/Sales-only unprofitable growers are exempt. */
  history_max_revenue_cagr: 0.25,
  /** Cyclicals: blend through-cycle (mid-cycle earnings × 7-year median multiples) with current (trailing
   *  earnings × peers' current trailing multiples) in equal parts, so a peak or trough isn't judged on
   *  through-cycle numbers alone. Off by default: turn on only after a live panel run confirms peers' current
   *  multiples are compressed at the peak (otherwise peak earnings × rich multiples can return). */
  cyclical_blend_current: false,
  // FIN 550 Module 3. Relative weights normalized over usable components.
  leverage_cutoff: 3, // net claims / EBITDA, a leverage proxy
  mix: {
    stable: { earnings: 60, enterprise: 25, cash: 15, sales: 0 },
    growth: { earnings: 50, enterprise: 35, cash: 15, sales: 0 },
    leveraged: { earnings: 20, enterprise: 65, cash: 15, sales: 0 },
    cycle: { earnings: 35, enterprise: 65, cash: 0, sales: 0 },
    loss: { earnings: 0, enterprise: 0, cash: 0, sales: 100 },
  },
} as const;

/** Equity risk premium: Damodaran's monthly implied S&P 500 ERP, cached; flat fallback with a warning. */
export const ERP = { fallback: 0.05, refresh_days: 7, stale_days: 45,
  source: "Damodaran implied ERP for the S&P 500 (trailing 12-month cash yield with adjusted payout), pages.stern.nyu.edu/~adamodar" } as const;

/** Needs-review gate for large caps whose fair value is far from both price and analyst consensus. */
export const REVIEW = { min_market_cap: 50e9, max_gap: 0.4, approval_tolerance: 0.1 } as const;

export const PEERS = {
  /** "Similar size": market cap within [min, max] × the target's. */
  size_band: [0.2, 5] as const,
  /** Mega caps (market cap above this, USD) use a wider band and a gross-margin screen. */
  mega_cap_threshold: 200e9,
  mega_cap_size_band: [0.1, 10] as const,
  /** Mega-cap peers need a gross margin within this distance of the target's (15pp). */
  mega_cap_gross_margin_pp: 0.15,
  max_peers: 10,
  /** Financial targets: peers share the 3-digit SIC group, widening only to banks (SIC 6000–6099). */
  financial_sic: [6000, 6799] as const,
  reit_sic: 6798,
  bank_sic: [6000, 6099] as const,
  /** Tukey fence multiplier for outlier removal; applied when at least iqr_min_count values exist. */
  iqr_k: 1.5,
  iqr_min_count: 4,
  /** A comps method needs at least this many peer multiples left after outlier removal; otherwise it is dropped. */
  min_multiples: 4,
} as const;

export type ScenarioName = "bear" | "base" | "bull";
export interface ScenarioSpec {
  /** Revenue growth shift = sign × max(min_abs, |base growth| × rel). */
  growth_shift_sign: -1 | 0 | 1; growth_shift_rel: number; growth_shift_min_abs: number;
  /** EBIT margin multiplier. */
  margin_factor: number;
  /** Added to WACC. */
  wacc_adjustment: number;
  /** Multiplier on the base exit multiple. */
  exit_multiple_factor: number;
  /** Peer-multiple percentile used by comps methods. */
  /**
   * REPORTED ONLY, not an input. It surfaces in the valuation output as
   * `peer_multiple_percentile`, but no calculation reads it: the relative methods take the
   * peer p25 / median / p75 positionally from peerStats, so the scenario spread is fixed at
   * those three percentiles. Editing this alone changes the number shown to the reader and
   * nothing about the valuation -- which is why engine-invariants.test.ts pins the two in
   * step. To actually move the spread, change where the relative methods read their
   * quantiles, not this field.
   */
  peer_quantile: number;
}
export const SCENARIOS: Record<ScenarioName, ScenarioSpec> = {
  bear: { growth_shift_sign: -1, growth_shift_rel: 0.25, growth_shift_min_abs: 0.02, margin_factor: 0.9, wacc_adjustment: 0.01, exit_multiple_factor: 0.8, peer_quantile: 0.25 },
  base: { growth_shift_sign: 0, growth_shift_rel: 0, growth_shift_min_abs: 0, margin_factor: 1, wacc_adjustment: 0, exit_multiple_factor: 1, peer_quantile: 0.5 },
  bull: { growth_shift_sign: 1, growth_shift_rel: 0.25, growth_shift_min_abs: 0.02, margin_factor: 1.1, wacc_adjustment: -0.01, exit_multiple_factor: 1.2, peer_quantile: 0.75 },
};
export const SCENARIO_PROBABILITIES: Record<ScenarioName, number> = { bear: 0.25, base: 0.5, bull: 0.25 };

export const VERDICT = { undervalued_min_upside: 0.15, overvalued_max_upside: -0.15 } as const;

export const CONFIDENCE = {
  /** Share of default weight that had data (before re-normalization). */
  completeness_high: 0.8, completeness_low: 0.5,
  /** Method spread = (max − min) / fair value across weighted methods. */
  spread_medium: 0.35, spread_low: 0.7,
  /** Weighted terminal value share of EV across DCF methods. */
  tv_medium: 0.75, tv_low: 0.85,
  /** Company types whose confidence can never exceed Low. */
  capped_low: ["unprofitable_growth"] as CompanyType[],
  /** Relative (weighted) vs DCF (weighted) values differing by more than this share of fair value caps confidence at Low. */
  relative_vs_dcf_low: 0.4,
} as const;

export const RISK = {
  beta_low: 0.8, beta_high: 1.3,
  /** Annualized standard deviation of daily log returns over one year. */
  volatility_low: 0.25, volatility_high: 0.45,
} as const;

export const ANALYST_TARGETS_UNAVAILABLE = "not available on current data plan";

export const BETA = {
  /** Raw beta regression: monthly total-period returns vs the S&P 500 over this many years. */
  lookback_years: 5, interval: "1mo" as const, market_index: "^GSPC", min_observations: 36,
  /** Blume adjustment: adjusted = raw_weight × raw + (1 − raw_weight) × 1.0. */
  blume_raw_weight: 0.67,
  /** Raw betas outside this range, or with standard error above max_standard_error, switch to bottom-up. */
  raw_range: [0.4, 2.0] as const, max_standard_error: 0.25,
  /** Bottom-up beta needs at least this many peers with beta and market D/E. */
  min_peers: 3,
  /** Marginal tax rate used to unlever/relever (Hamada). */
  marginal_tax_rate: 0.21,
} as const;

/** Sanity checks: a failing method is flagged (weight 0, re-normalized) with the reason shown. */
export const SANITY = {
  /** Per-share value must sit within [min, max] × current price. */
  per_share_vs_price: [0.2, 5] as const,
  /** Plausible peer multiple ranges, applied before outlier removal. */
  multiple_ranges: { ev_ebitda: [2, 60], pe_ttm: [3, 80], forward_pe: [3, 80], ev_sales: [0.2, 30], ev_ebitda_mid: [2, 60], pe_mid: [3, 80], pb: [0.1, 80], p_ffo: [3, 80], p_fcf: [4, 90] } as Partial<Record<"pe_ttm" | "forward_pe" | "pb" | "ev_ebitda" | "ev_sales" | "p_ffo" | "ev_ebitda_mid" | "pe_mid" | "p_fcf", readonly [number, number]>>,
  /** price × audited diluted shares vs provider market cap; larger gaps indicate unit errors. */
  market_cap_mismatch: 0.10,
  /** Forward EPS above this multiple of trailing EPS blocks forward P/E. */
  forward_vs_trailing_eps_max: 3,
  /** DCF terminal value above this share of EV flags the DCF method. */
  dcf_tv_max: 0.85,
  /** Reverse DCF: flag when base-case 5-year revenue CAGR differs from the market-implied one by more than this. */
  reverse_dcf_gap: 0.15,
  /** Two-stage 10-year DCF (years 6–10 fade to terminal growth) for these types. */
  two_stage_types: ["stable_compounder", "mature", "high_growth"] as CompanyType[],
  /** Two-stage (10-year) DCFs start from the 5-year revenue CAGR capped here, so a boom-era CAGR (e.g. 68%)
   *  is never compounded for a decade. */
  two_stage_max_start_growth: 0.3,
} as const;

// Shares of the projected peer basket, before removing unavailable components.
export const PROJECTED = {
  weights: {
    growth: { enterprise:40, earnings:30, cash:0, sales:0 },
    industrial: { enterprise:45, earnings:25, cash:0, sales:0 },
    staples: { enterprise:20, earnings:50, cash:0, sales:0 },
    software: { enterprise:0, earnings:40, cash:30, sales:0 },
    loss: { enterprise:0, earnings:0, cash:0, sales:70 },
    financial: { enterprise:0, earnings:30, cash:0, sales:0 },
  },
  peers:0.70, dcf:0.20, history:0.10,
  rolloverDays:45, maxQuoteAgeDays:7, minAnalysts:3, maxQuoteGap:0.10, maxAnnualRatio:3, minAnnualRatio:0.25,
  // A gap of 15 percentage points is one unit of distance; never use a negative reliability.
  matchScale:0.15, minPeerReliance:1/3, basisConflictWeight:0.5,
  priorCount:4, historyMaxAgeDays:550, corroborationGap:0.15, maxComponentGap:0.15, minCoverage:5, yearDays:365.25, minDays:330, maxDays:400, fade:0.5,
  marginMax:1, minMargin:0.01,
  softwareSic:[7370,7371,7372,7373,7374,7375],
  stapleSic:[[2000,2199],[2840,2844],[5400,5499]],
  industrialSic:[[3400,3599],[3700,3799]],
} as const;

// Initial policy weights, independent of the raw peer model and verdict.
export const BALANCE = {
  analyst: 0.40, cautious: 0.20, minOpinions: 3, fullOpinions: 5,
  maxRange: 0.50, cautionGap: 0.25, maxAgeHours: 48, ratingAgeDays: 62,
  /**
   * Weight on the analyst mean when our peer estimate is far from it but the analyst
   * data itself is sound: many opinions, a complete and reasonably tight range, fresh.
   *
   * Disagreement and bad data are different things, and the blend used to treat them
   * the same -- both pushed the weight down, and past `wideGap` the blend was abandoned
   * altogether in favour of the raw peer estimate. So the further our model strayed from
   * the street, the less the street was allowed to correct it, and the single worst case
   * published with no correction at all.
   *
   * A wide gap against well-covered consensus is more often our error than theirs, so
   * the weight rises instead. `guardedBlend` still refuses any blend that would push the
   * estimate further from the price than the peer estimate already was.
   */
  wideGap: 0.40, wide: 0.60,
} as const;

// Reviewed backtest winners only. No SIC-specific policy qualified at launch.
export const INDUSTRY_WEIGHTS: Readonly<Record<number, { analyst: number; effective: string; expires: string }>> = {};
