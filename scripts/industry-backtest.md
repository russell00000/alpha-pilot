# Twelve-month industry weight study

Run from the repository root with Bun. Supply an authorized JSON array of service-only forecast_archive rows, a cutoff day (inclusive UTC) and one model revision.

    bun scripts/industry-backtest.ts archive.json 2026-12-31 balanced-1

Use a read-only operator export of public.forecast_archive. Never commit customer data, vendor feeds, access tokens or raw exports. Keep historical reconstructions in a separate local file. A reconstruction must use the universe, classifications, estimates, peer set, filing availability, share counts and target means available at the forecast timestamp. Current analyst estimates, revised financials and today's surviving stocks cannot substitute for those inputs. Preserve unavailable and delisted rows. Do not treat the dates of later downloads as historical forecast dates.

## Fields

Use JSON numbers for prices, weights and SIC. Dates use YYYY-MM-DD. Times use ISO UTC.

- ticker and zero-padded 10-character SEC cik identify the original listing. sic is its SEC industry at issue. revision identifies a consistent pricing method.
- origin is the Eastern issue date. Keep the first scheduled observation for each issuer, listing and month. Ordinary browsing and user overrides do not enter the study.
- spot, peer, analyst, published_target and analyst_weight are the frozen USD price, peer estimate, analyst mean, final estimate and analyst fraction at issue. Retain the status and tier assigned then. Compare standard paired forecasts. Cautious, unpaired and held observations retain their safety rules and are reported separately.
- actual is the closing price for the first completed US trading session on or after the anniversary, in original share units. Use split adjustments only. A two-for-one split converts a later $55 quote to $110 per original share. Do not adjust a second time if a supplied feed is already in original units. close_date is the session date. settled_at is when the outcome became available. Keep all three null until then. A missing chart, changed identity, a long suspension or delisting may leave the observation unresolved. Reconcile corporate actions before changing weights.

## Selection

The test uses four-digit SIC groups. Each score is the mean absolute difference between predicted and observed returns in percentage points of the original share price. Average monthly errors within issuer and year, then give each issuer and each year equal weight. The price-only control assumes zero change. The analyst control uses the unmodified mean. The 0% through 100% analyst grid in ten-point increments retains the production move guard. Extreme endpoints are diagnostics only.

Use only the five years ending at the cutoff. Train on the first two years, leave the third out to separate outcomes, then validate year-four forecasts against closes through year five. Only outcomes known before validation can train the model. Require 20 issuers per year and 90% resolution in every cohort. The training winner must beat the default in the unseen year, improve average error by at least one percentage point versus both default and published estimates, and beat unchanged price. These are provisional screening rules, not a statistical guarantee. Check for survivor bias, dependence among overlapping horizons and instability across industries before deployment. Do not tune on the held-out results.

No weight is promoted automatically. After independent review, enter qualified fractions and their effective and expiration dates in INDUSTRY_WEIGHTS in config.ts. Bump the release revision and matching reports before refreshing. Leave all other groups on the default. Run the tests in industry-backtest.test.ts and the PGlite release fixture before deployment.
