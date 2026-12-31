# Free historical research pilot

Research only. No raw feeds or derived recommendations are sent to the production service. Source accessibility does not establish redistribution rights. The jwigginton cards did not specify a data license. Check applicable rights and upstream terms before any production reuse. Keep the local inputs private.

## Reproduction

Use a separate local folder. Run from the repository root with DuckDB for Python and Bun installed.

    python3 scripts/free-history.py INPUT_DIR > panel.json
    bun scripts/free-replay.ts panel.json > results.json
    python3 scripts/test-free-history.py
    bun test scripts/free-replay.test.ts
    python3 scripts/free-coverage.py INPUT_DIR INDUSTRIES_JSON

Supply each dated [jwigginton](https://huggingface.co/jwigginton) dataset using data/train-00000-of-00001.parquet at these commits. Name the February files feb-NAME.parquet and the March files NAME.parquet.

| NAME | February commit | March commit |
| --- | --- | --- |
| earnings-estimate | 8696811c4a2dc8db3620fe6522a35fb97ec24277 | 4abfd6b4f580deb1ad654b9eec010e0b5ccce9d5 |
| revenue-estimate | 319ba87e50cd956d2e1c501c34a9961a633afa81 | 2cad17e4e8ac997013f0fdbdafba6b1140065f77 |
| timeseries-daily | 8068f7a139c4c32145176e39b2e42d9163b532a6 | 9a3bb4075d09b09b1e79e743f3b954e826ce9d60 |

Each repository is NAME-sp500. The Feb 26 and Mar 11 snapshots became available before the US open the following day. Use prior closes, and evaluate against Feb 27 and Mar 12, 2025 closes. Compare original file vintages to avoid later revisions. The two return windows overlap almost completely.

For AAPL, AMZN, GOOGL, META, MSFT and TSLA, use the [ExAnte analyst folder](https://huggingface.co/datasets/yachuanliu/ExAnte/tree/4e30593e1aff7360fef5aee865117c5c8e05114e/analyst) as SYMBOL.csv. Use a Yahoo Finance daily chart JSON per SYMBOL.json containing both starting and ending dates in the same split basis. The reader rejects mismatched starting prices. ExAnte labels its repository MIT. The broker reports were compiled retrospectively in 2025. Use the latest report per brokerage in the preceding 90 calendar days and the revised dollar amount, excluding reports with ambiguous or missing targets. Check 60 days as a sensitivity. The compiled broker set and investment horizons can differ from vendor consensus.

The pilot uses Vantage's forward P/E path only, with current curated lists, approximate fiscal month ends, and no unobserved cash, EBITDA or quality data. Exclude Walmart on Feb 26 due to a [share split](https://www.sec.gov/Archives/edgar/data/104169/000010416924000004/pressrelease1302024.htm) that left earnings on a different basis. TSLA has no curated panel. NVDA is a peer but has no matched ExAnte series. A retrospective roster, approximate fiscal dates and survivor bias prevent these reconstructions from serving as independent production validation.

Ten matched rows from five companies yielded mean absolute price-return errors of 9.58 points for peers, 9.65 for 60% peers plus 40% analyst mean, 11.31 for analysts and 20.93 for unchanged spot. The lowest error on an eleven-weight grid shifted from 0% to 70% analyst weight after excluding either MSFT or META. The 60-day sensitivity had the same shift. Keep the production policy unchanged. Do not import this sample into forecast_archive.

## Additional archives

The [speb financial-data](https://huggingface.co/datasets/speb/financial-data) raw table snapshot (commit 613d9c1aebae601422aaa6a833cd1c3e7b304131, card labeled CC BY 4.0) provides stock_analyst_price_targets.parquet (rename to targets.parquet), stock_valuation_snapshot.parquet and stock_earnings_estimates.parquet. Supply a current JSON mapping from normalized ticker to [CIK, SIC] to audit overlap. Do not infer a historical SIC from that mapping for trading decisions. A local screen matched 17,487 observations across 2,256 symbols from May 27 to July 25, 2026. A total of 1,498 issuers had four or more other issuers in their SIC on a matching day. EPS contributor counts do not verify the number of target contributors. Fiscal end dates are missing. Outcomes start maturing in May 2027.

[Aswath Damodaran's NYU archives](https://pages.stern.nyu.edu/~adamodar/New_Home_Page/dataarchived.html) contain annual US industry P/E and EV/EBITDA summaries. Check worksheet date and column labels because the schema changes. They provide context only and cannot identify Vantage's historical peer membership or individual forward EBITDA estimates.
