# Valuation engine rules
- DCF beta comes from pure beta.ts: 5y monthly regression vs S&P 500, Blume-adjusted by default, bottom-up (peer median unlevered/relevered, Hamada at marginal tax) when raw beta is outside BETA.raw_range or its standard error is high; thresholds in config.ts BETA keep the used beta auditable.
- Classification evaluates cyclical (volatile margins with a down-cycle, or repeated revenue declines) before growth rules; cyclicals use mid-cycle margins/EBITDA/EPS and lookback-CAGR starting growth so boom years are never extrapolated.
- Sanity checks (config.ts SANITY) flag methods with weight 0 and a shown reason instead of clamping outputs; implausible peer multiples are excluded before IQR. Every DCF reports a reverse DCF (market-implied 5-year revenue CAGR).
- Stable compounders and mature companies use a two-stage 10-year DCF; in 10-year mode D&A is the base depreciation rate on beginning PP&E so long horizons never need a PP&E plug.
- scripts/valuation-panel.ts (env-only auth, paced for Finnhub limits) refreshes panel.snapshot.json; panel.test.ts fails on non-finite results or |upside| > 150% without a flag.
