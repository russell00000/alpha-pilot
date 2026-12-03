import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronDown, Info, Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { fmtMoney, fmtMultiple, fmtPct, fmtPerShare } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { hasActiveSession } from "@/lib/dcfSession";
import DcfExtractionAudit, { type ExtractionAudit } from "./DcfExtractionAudit";
import CountUp from "@/components/motion/CountUp";

interface CompanyType { sic: number | null; sic_description: string | null; warnings: string[] }
interface SourceLine { value: number; tag: string; components?: SourceLine[] }
interface Result {
  equity_bridge: { excess_cash: SourceLine; investments: SourceLine; debt: SourceLine; preferred: SourceLine; nci: SourceLine; other_claims: SourceLine; notes: string[]; numeric: { excessCash: number; investments: number; debt: number; preferred: number; nci: number; otherClaims: number } };
  exit_multiple_sensitivity: { multiples: number[]; cells: (number | null)[] };
  peer_comps: { median: number | null; fallback_reason: string | null; resolved: { ticker: string; multiple: number; fiscal_year: number; current_price: number; market_cap: number; total_debt: number; cash: number; ebit: number; depreciation_amortization: number; market_price_as_of: string | null }[]; dropped: { ticker: string; reason: string }[] };
  share_count_basis: { value: number; fiscal_year: number; period: { start: string; end: string }; tag: string; accession_number: string; filed: string };
  ticker: string; wacc: number; enterprise_value: number; equity_value: number;
  derived: { after_tax_cost_of_debt: number };
  implied_share_price: number; difference_pct: number; current_price: number;
  fiscal_year: number; deviation_warning: boolean; market_price_source: string; market_price_as_of: string | null;
  treasury: { date: string; rate: number; refreshed_at: string; cache: { hit: boolean; stale: boolean } }; assumptions: { beta: number; cost_of_debt: number; cost_of_debt_estimated: boolean; cost_of_debt_source: string; revenue_growth_rate: number; ebit_margin: number; share_count_change: number; tax_rate_normalized: boolean; exit_multiple: number | null; exit_multiple_source: string };
  projections: { year: number; fiscal_year: number; revenue: number; revenue_growth_rate: number; operating_income: number; nopat: number; depreciation_amortization: number; capex: number; change_nwc: number; ufcf: number; discounted_ufcf: number; beginning_balances: { cash: number; total_debt: number }; diluted_shares: number; balance_check: { balanced: boolean; gap: number; assets: number; liabilities: number; equity: number } }[];
  terminal: {
    gordon: { terminal_value: number; discounted_terminal_value: number; terminal_pct_of_ev: number; implied_multiple: number | null };
    exit_multiple: { terminal_value: number; discounted_terminal_value: number; enterprise_value: number; equity_value: number; implied_share_price: number; terminal_pct_of_ev: number; exit_multiple: number; exit_multiple_source: string; ebitda_year_5: number } | null;
    cross_checks: { implied_growth_rate: number | null; implied_multiple: number | null };
    breakeven_growth_rate: number | null; market_enterprise_value: number;
  };
  sensitivity: { wacc_values: number[]; growth_values: number[]; cells: (number | null)[][] };
  model_notes: string[]; warnings: string[]; company_type: CompanyType;
}
interface Preparation {
  extraction_audit?: ExtractionAudit;
  ticker: string; treasury: { rate: number; date: string; refreshed_at: string; cache: { hit: boolean; stale: boolean } };
  cost_of_debt_input: { required: boolean; estimated: boolean; suggested_rate: number | null; label: string; rating?: string | null; spread?: number | null; interest_coverage?: number | null };
  historical_assumptions: { revenue_growth_rate: number; ebit_margin: number; share_count_change: number } | null;
  preparation_note: string | null;
  beta_input: { suggested: number | null; source: string | null; peers_used?: number };
  company_type: CompanyType;
}
const pct = (value: number) => `${(value * 100).toFixed(4)}%`;
const differs = (used: number, prefill: number | undefined) => prefill === undefined || Math.abs(used - prefill) > 1e-9;
function assumptionRows(result: Result, preparation: Preparation | null): [string, string, string][] {
  const hist = preparation?.historical_assumptions ?? undefined;
  const betaSource = differs(result.assumptions.beta, preparation?.beta_input.suggested ?? undefined) ? "User override"
    : preparation?.beta_input.source === "company" ? "Company-reported beta"
    : preparation?.beta_input.source === "peer_average" ? `Peer group average (${preparation.beta_input.peers_used ?? 0} peers)` : "User input";
  return [
    ["Base diluted shares (valuation denominator)", result.share_count_basis.value.toLocaleString("en-US"), `SEC FY${result.share_count_basis.fiscal_year} annual weighted average · ${result.share_count_basis.period.start}–${result.share_count_basis.period.end} · ${result.share_count_basis.tag} · 10-K ${result.share_count_basis.accession_number}, filed ${result.share_count_basis.filed}`],
    ["Year-one diluted shares (projected)", result.projections[0]?.diluted_shares.toLocaleString("en-US", { maximumFractionDigits: 0 }) ?? "Unavailable", `FY${result.fiscal_year + 1} forecast = audited base shares × (1 + share count change); not used as the valuation denominator`],
    ["Revenue growth (year 1, fades to terminal)", pct(result.assumptions.revenue_growth_rate), differs(result.assumptions.revenue_growth_rate, hist?.revenue_growth_rate) ? "User override" : `Audited FY${result.fiscal_year} year-over-year growth`],
    ["EBIT margin (held flat)", pct(result.assumptions.ebit_margin), differs(result.assumptions.ebit_margin, hist?.ebit_margin) ? "User override" : "Four-year audited average"],
    ["Share count change (per year)", pct(result.assumptions.share_count_change), differs(result.assumptions.share_count_change, hist?.share_count_change) ? "User override" : "Trailing three-year audited average"],
    ["Beta", result.assumptions.beta.toFixed(2), betaSource],
    ["Cost of debt", pct(result.assumptions.cost_of_debt), result.assumptions.cost_of_debt_source === "zero_debt" ? "No interest-bearing debt" : result.assumptions.cost_of_debt_estimated ? "Estimated — company does not disclose usable interest expense (user input)" : result.assumptions.cost_of_debt_source === "user_override" ? "User override of synthetic rating" : `Risk-free rate + ${pct(preparation?.cost_of_debt_input.spread ?? 0)} synthetic ${preparation?.cost_of_debt_input.rating ?? ""} spread · Damodaran large non-financial coverage table`],
    ["After-tax cost of debt", pct(result.derived.after_tax_cost_of_debt), "Pre-tax cost of debt × (1 − model tax rate)"],
    ["Tax rate", result.assumptions.tax_rate_normalized ? "21.00%" : "Effective", result.assumptions.tax_rate_normalized ? result.warnings.find(warning => warning.startsWith("Tax rate normalized")) ?? "Normalized statutory rate" : "Audited effective rate"],
    ["Risk-free rate", pct(result.treasury.rate), `Treasury 10-year · observation ${result.treasury.date} · cache refreshed ${result.treasury.refreshed_at}${result.treasury.cache.stale ? " · Stale: refresh temporarily unavailable" : " · 24-hour cache"}`],
    ["Equity risk premium", "5.00%", "Default"],
    ["Terminal growth", "2.50%", "Default"],
    ["Exit multiple (EV/EBITDA)", result.assumptions.exit_multiple === null ? "Unavailable" : `${result.assumptions.exit_multiple.toFixed(2)}×`, result.assumptions.exit_multiple_source === "user_input" ? "User input" : result.assumptions.exit_multiple_source === "peer_median_ev_ebitda" ? `Audited peer median (${result.peer_comps.resolved.map(peer => peer.ticker).join(", ")})` : result.assumptions.exit_multiple_source === "placeholder_company_trailing_ev_ebitda" ? "Fallback placeholder — company's own trailing EV/EBITDA; fewer than two resolved peers" : "Unavailable — base EBITDA not positive"],
  ];
}

export default function DcfPanel({ ticker: searchTicker }: { ticker: string }) {
  const [tickerText, setTickerText] = useState(searchTicker);
  const [ticker, setTicker] = useState(searchTicker);
  useEffect(() => { setTickerText(searchTicker); setTicker(searchTicker); }, [searchTicker]);
  const commitTicker = () => { const t = tickerText.trim().toUpperCase(); setTickerText(t); if (/^$|^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$/.test(t)) setTicker(t); };
  const [sessionExpired, setSessionExpired] = useState(false);
  const [beta, setBeta] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [preparation, setPreparation] = useState<Preparation | null>(null);
  const [costOfDebt, setCostOfDebt] = useState("");
  const [growth, setGrowth] = useState("");
  const [margin, setMargin] = useState("");
  const [shareChange, setShareChange] = useState("");
  const [exitMultiple, setExitMultiple] = useState("");
  const [peerTickers, setPeerTickers] = useState("");
  useEffect(() => {
    let active = true;
    setResult(null); setError(""); setSessionExpired(false); setPreparation(null); setCostOfDebt(""); setGrowth(""); setMargin(""); setShareChange(""); setBeta(""); setExitMultiple(""); setPeerTickers("");
    setPreparing(Boolean(ticker));
    if (!ticker) return;
    const timer = window.setTimeout(async () => {
      try {
        if (!(await hasActiveSession())) { if (active) setSessionExpired(true); return; }
        const { data, error: invokeError } = await supabase.functions.invoke("calculate-dcf", { timeout: 15000, body: { action: "prepare", ticker } });
        if (invokeError) {
          const response = (invokeError as { context?: Response }).context;
          if (response instanceof Response && response.status === 401) { if (active) setSessionExpired(true); return; }
          const detail = response instanceof Response ? await response.json().catch(() => null) : null;
          throw new Error(detail?.error || "Data temporarily unavailable, try again.");
        }
        if (!active) return;
        const prepared = data as Preparation;
        setPreparation(prepared);
        setCostOfDebt(prepared.cost_of_debt_input.suggested_rate === null ? "" : (prepared.cost_of_debt_input.suggested_rate * 100).toFixed(2));
        if (prepared.historical_assumptions) {
          setGrowth((prepared.historical_assumptions.revenue_growth_rate * 100).toFixed(4));
          setMargin((prepared.historical_assumptions.ebit_margin * 100).toFixed(4));
          setShareChange((prepared.historical_assumptions.share_count_change * 100).toFixed(4));
        }
        if (prepared.beta_input.suggested !== null) setBeta(prepared.beta_input.suggested.toFixed(2));
      } catch (err) { if (active) setError(err instanceof Error ? err.message : "Unable to load DCF inputs."); }
      finally { if (active) setPreparing(false); }
    }, 400);
    return () => { active = false; window.clearTimeout(timer); };
  }, [ticker]);
  const requiresDebtCost = preparation?.cost_of_debt_input.required ?? false;
  const validDebtCost = Boolean(costOfDebt.trim()) && Number.isFinite(Number(costOfDebt)) && Number(costOfDebt) >= 0 && Number(costOfDebt) <= 100;
  const validProjectionInputs = Boolean(growth.trim()) && Boolean(margin.trim()) && Boolean(shareChange.trim()) && Number.isFinite(Number(growth)) && Number(growth) > -100 && Number.isFinite(Number(margin)) && Number.isFinite(Number(shareChange)) && Number(shareChange) > -100;
  // An unchanged displayed prefill must use the original full-precision rate.
  const projectionRate = (text: string, historical: number) => text === (historical * 100).toFixed(4) ? historical : Number(text) / 100;
  const run = async () => {
    setBusy(true); setError(""); setSessionExpired(false); setResult(null);
    try {
      if (!preparation?.historical_assumptions || !validProjectionInputs) throw new Error("Enter valid revenue growth, EBIT margin and share count assumptions.");
      const peers = peerTickers.trim() ? peerTickers.trim().toUpperCase().split(/[\s,]+/).map(peer => peer.replace(/\./g, "-")) : [];
      if (peers.length && (peers.length < 2 || peers.length > 5 || new Set(peers).size !== peers.length || peers.includes(ticker.toUpperCase()) || peers.some(peer => !/^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$/.test(peer)))) throw new Error("Enter 2–5 distinct peer tickers, excluding the target company.");
      if (!(await hasActiveSession())) { setSessionExpired(true); return; }
      const { data, error: invokeError } = await supabase.functions.invoke("calculate-dcf", { timeout: peers.length ? 45000 : 15000, body: { ticker, beta: Number(beta),
        ...(peers.length ? { peer_tickers: peers } : {}),
        revenue_growth_rate: projectionRate(growth, preparation.historical_assumptions.revenue_growth_rate),
        ebit_margin: projectionRate(margin, preparation.historical_assumptions.ebit_margin),
        share_count_change: projectionRate(shareChange, preparation.historical_assumptions.share_count_change),
        ...(exitMultiple.trim() && Number.isFinite(Number(exitMultiple)) && Number(exitMultiple) > 0 ? { exit_multiple: Number(exitMultiple) } : {}),
        ...((requiresDebtCost || costOfDebt !== (preparation.cost_of_debt_input.suggested_rate === null ? "" : (preparation.cost_of_debt_input.suggested_rate * 100).toFixed(2))) && validDebtCost ? { cost_of_debt: Number(costOfDebt) / 100 } : {}) } });
      if (invokeError) {
        const response = (invokeError as { context?: Response }).context;
        if (response instanceof Response && response.status === 401) { setSessionExpired(true); return; }
        const detail = response instanceof Response ? await response.json().catch(() => null) : null;
        const missing = detail?.missing_fields?.length ? ` Missing: ${detail.missing_fields.join(", ")}.` : "";
        throw new Error((detail?.error || "Data temporarily unavailable, try again.") + missing);
      }
      setResult(data as Result);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to calculate DCF."); }
    finally { setBusy(false); }
  };
  const canRun = !busy && !preparing && Boolean(preparation) && preparation?.ticker === ticker && Boolean(ticker) && Boolean(beta.trim()) && Number.isFinite(Number(beta)) && validProjectionInputs && (!requiresDebtCost || validDebtCost);
  const clear = () => setResult(null);
  return (
    <section aria-label="Vantage DCF" className="mt-6 border-t border-border pt-5">
      <h2 className="text-foreground">DCF model</h2>
      <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="h-fit rounded-lg border border-border bg-card p-4 shadow-sm">
          <h3 className="text-foreground">Assumptions</h3>
          <div className="mt-3 space-y-4">
            <ModelInput id="dcf-ticker" label="Ticker" value={tickerText} onChange={setTickerText} onBlur={commitTicker} onEnter={commitTicker} placeholder="e.g. AAPL" mono disabled={busy} />
            <Group title="Cost of capital">
              <ModelInput id="dcf-beta" label="Beta" type="number" step="0.01" value={beta} onChange={(v) => { setBeta(v); clear(); }} placeholder="Auto (company beta)" disabled={busy}
                hint={preparation?.beta_input.suggested != null ? (preparation.beta_input.source === "company" ? "Company-reported beta" : `Peer average (${preparation.beta_input.peers_used ?? 0} peers)`) : undefined} />
              {(requiresDebtCost || preparation?.cost_of_debt_input.suggested_rate != null) && <ModelInput id="dcf-cost-of-debt" label="Cost of debt (pre-tax)" type="number" step="0.01" suffix="%" value={costOfDebt} onChange={(v) => { setCostOfDebt(v); clear(); }} disabled={busy}
                hint={`${preparation?.cost_of_debt_input.label ?? ""}. Edit to override.`} />}
            </Group>
            <Group title="Operating">
              <ModelInput id="dcf-growth" label="Revenue growth" type="number" step="0.01" suffix="%" value={growth} onChange={(v) => { setGrowth(v); clear(); }} disabled={busy || preparing} />
              <ModelInput id="dcf-margin" label="EBIT margin" type="number" step="0.01" suffix="%" value={margin} onChange={(v) => { setMargin(v); clear(); }} disabled={busy || preparing} />
              <ModelInput id="dcf-share-change" label="Share count change" type="number" step="0.01" suffix="%/yr" value={shareChange} onChange={(v) => { setShareChange(v); clear(); }} disabled={busy || preparing} />
            </Group>
            <Group title="Terminal value">
              <ModelInput id="dcf-exit-multiple" label="Exit multiple" type="number" step="0.1" suffix="x" value={exitMultiple} onChange={(v) => { setExitMultiple(v); clear(); }} placeholder="Auto (peer median)" disabled={busy} />
              <ModelInput id="dcf-peers" label="Peer tickers" value={peerTickers} onChange={(v) => { setPeerTickers(v); clear(); }} placeholder="Optional, 2–5 (e.g. MSFT, GOOGL)" mono disabled={busy} />
            </Group>
            <Button className="w-full" onClick={run} disabled={!canRun}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Run DCF
            </Button>
            {preparing && <p role="status" className="text-xs text-muted-foreground">Loading annual financial inputs and Treasury yield…</p>}
            {preparation && <p className="text-xs text-muted-foreground">Risk-free rate {fmtPct(preparation.treasury.rate, 2)} (Treasury 10-year, {preparation.treasury.date}){preparation.treasury.cache.stale ? " · stale, refresh unavailable" : ""}</p>}
          </div>
        </aside>

        <div className="min-w-0 space-y-5">
          {sessionExpired && <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-foreground">
            Your session has expired. Sign in again to run the model. <Link to="/auth" className="font-medium text-primary underline-offset-2 hover:underline">Sign in</Link>
          </div>}
          {error && <p role="alert" className="break-words rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
          {preparation?.company_type.warnings.map((w) => <Notice key={w}><span className="font-medium">{preparation.company_type.sic_description ?? "Company type"}:</span> {w}</Notice>)}
          {preparation?.preparation_note && <p role="alert" className="text-sm text-destructive">{preparation.preparation_note}</p>}
          {busy ? <ResultsSkeleton /> : result ? <Results result={result} preparation={preparation} /> : !error && !sessionExpired && (
            <div className="rounded-lg border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground shadow-sm">Choose a ticker and run the model</div>
          )}
          {preparation?.extraction_audit && !busy && <DcfExtractionAudit audit={preparation.extraction_audit} />}
        </div>
      </div>
    </section>
  );
}

/* ---------- presentation helpers (display only; no model math) ---------- */
const mm = (v: number | null | undefined) => fmtMoney(v, "m", 0).replace("$", "").replace("m", "");
const mmNeg = (v: number) => mm(-v);

function InfoTip({ text }: { text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={text} className="ml-1 inline-flex align-middle text-muted-foreground hover:text-foreground"><Info className="h-3 w-3" /></button>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs">{text}</TooltipContent>
    </Tooltip>
  );
}
function Group({ title, children }: { title: string; children: ReactNode }) {
  return <div><p className="mb-2 text-xs font-medium text-muted-foreground">{title}</p><div className="space-y-3">{children}</div></div>;
}
function ModelInput({ id, label, value, onChange, onBlur, onEnter, suffix, placeholder, type = "text", step, disabled, hint, mono }: {
  id: string; label: string; value: string; onChange: (v: string) => void; onBlur?: () => void; onEnter?: () => void; suffix?: string; placeholder?: string; type?: string; step?: string; disabled?: boolean; hint?: string; mono?: boolean;
}) {
  return (
    <div>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</Label>
      <div className="relative mt-1">
        <Input id={id} type={type} step={step} value={value} disabled={disabled} placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)} onBlur={onBlur} onKeyDown={(e) => { if (e.key === "Enter") onEnter?.(); }}
          className={cn("h-9 border-border bg-model-input text-right tabular-nums text-model-input-foreground placeholder:text-left placeholder:text-muted-foreground", suffix && "pr-12", mono && "text-left font-mono uppercase placeholder:font-sans placeholder:normal-case")} />
        {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>}
      </div>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
function Notice({ children }: { children: ReactNode }) {
  return <div role="alert" className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-2.5 text-xs text-foreground"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" /><div>{children}</div></div>;
}
function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card shadow-sm">
      <div className="flex items-baseline justify-between border-b border-border px-4 py-2.5"><h3 className="text-foreground">{title}</h3>{sub && <span className="text-xs text-muted-foreground">{sub}</span>}</div>
      <div className="p-4">{children}</div>
    </div>
  );
}
function ResultsSkeleton() {
  return <div className="space-y-5" aria-label="Loading results">
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
    <Skeleton className="h-72" /><Skeleton className="h-48" />
  </div>;
}

function Results({ result, preparation }: { result: Result; preparation: Preparation | null }) {
  const p = result.projections;
  const bridge = result.equity_bridge.numeric;
  const debt = bridge.debt;
  const shares = result.share_count_basis.value;
  const up = result.difference_pct >= 0;
  const g = result.terminal.gordon, x = result.terminal.exit_multiple;
  const exitLabel = result.assumptions.exit_multiple_source === "user_input" ? "User input"
    : result.assumptions.exit_multiple_source === "peer_median_ev_ebitda" ? `Peer median (${result.peer_comps.resolved.map((r) => r.ticker).join(", ")})`
    : result.assumptions.exit_multiple_source === "placeholder_company_trailing_ev_ebitda" ? "Fallback: company's own trailing EV/EBITDA" : "Unavailable";
  const summary: { label: string; value: number; tip: string; format: (value: number) => string; tone?: string }[] = [
    { label: "Enterprise value", value: result.enterprise_value, format: (value) => fmtMoney(value, "m", 0), tip: "Sum of discounted free cash flows plus discounted terminal value (Gordon growth)" },
    { label: "Equity value", value: result.equity_value, format: (value) => fmtMoney(value, "m", 0), tip: "Enterprise value + cash + investments − debt − preferred − NCI − other claims" },
    { label: "Value per share", value: result.implied_share_price, format: fmtPerShare, tip: "Equity value ÷ diluted shares" },
    { label: "Current price", value: result.current_price, format: fmtPerShare, tip: `Latest market quote (${result.market_price_source})` },
    { label: "Upside/(downside)", value: result.difference_pct, format: (value) => value >= 0 ? `+${Math.abs(value).toFixed(1)}%` : `(${Math.abs(value).toFixed(1)}%)`, tip: "Value per share ÷ current price − 1", tone: up ? "text-success" : "text-destructive" },
    { label: "TV % of EV", value: g.terminal_pct_of_ev, format: fmtPct, tip: "Present value of terminal value ÷ enterprise value" },
    { label: "WACC", value: result.wacc, format: fmtPct, tip: "Weighted average of cost of equity (CAPM) and after-tax cost of debt" },
  ];
  const rows: { label: string; tip: string; cells: string[]; strong?: boolean; italic?: boolean }[] = [
    { label: "Revenue", tip: "Prior-year revenue × (1 + growth)", cells: p.map((r) => mm(r.revenue)) },
    { label: "Growth %", tip: "Revenue ÷ prior-year revenue − 1", cells: p.map((r) => fmtPct(r.revenue_growth_rate)), italic: true },
    { label: "EBIT", tip: "Revenue × EBIT margin", cells: p.map((r) => mm(r.operating_income)) },
    { label: "Margin %", tip: "EBIT ÷ revenue", cells: p.map((r) => fmtPct(r.revenue ? r.operating_income / r.revenue : null)), italic: true },
    { label: "NOPAT", tip: "EBIT × (1 − tax rate)", cells: p.map((r) => mm(r.nopat)) },
    { label: "+ D&A", tip: "Depreciation and amortization, added back because it is non-cash", cells: p.map((r) => mm(r.depreciation_amortization)) },
    { label: "− CapEx", tip: "Capital expenditures, subtracted as cash spent on fixed assets", cells: p.map((r) => mmNeg(r.capex)) },
    { label: "− Change in NWC", tip: "Increase in net working capital, subtracted as cash tied up in operations", cells: p.map((r) => mmNeg(r.change_nwc)) },
    { label: "Unlevered FCF", tip: "Unlevered FCF = EBIT × (1 − tax) + D&A − CapEx − change in NWC", cells: p.map((r) => mm(r.ufcf)), strong: true },
    { label: "Discount factor", tip: "1 ÷ (1 + WACC) ^ year", cells: p.map((r) => (1 / (1 + result.wacc) ** r.year).toFixed(3)), italic: true },
    { label: "PV of FCF", tip: "Unlevered FCF × discount factor", cells: p.map((r) => mm(r.discounted_ufcf)) },
  ];
  const tvRows: [string, string, string, string][] = [
    ["Terminal value", "Gordon: year-5 FCF × (1 + g) ÷ (WACC − g). Exit: multiple × year-5 EBITDA", mm(g.terminal_value), x ? mm(x.terminal_value) : "—"],
    ["PV of TV", "Terminal value × year-5 discount factor", mm(g.discounted_terminal_value), x ? mm(x.discounted_terminal_value) : "—"],
    ["Enterprise value", "Sum of PV of FCF + PV of TV", mm(result.enterprise_value), x ? mm(x.enterprise_value) : "—"],
    ["Equity value", "Enterprise value + cash + investments − debt − preferred − NCI − other claims", mm(result.equity_value), x ? mm(x.equity_value) : "—"],
    ["Value per share", "Equity value ÷ diluted shares", fmtPerShare(result.implied_share_price), x ? fmtPerShare(x.implied_share_price) : "—"],
    ["TV % of EV", "PV of TV ÷ enterprise value", fmtPct(g.terminal_pct_of_ev), x ? fmtPct(x.terminal_pct_of_ev) : "—"],
    ["Implied exit multiple", "Gordon terminal value ÷ year-5 EBITDA", fmtMultiple(result.terminal.cross_checks.implied_multiple), x ? fmtMultiple(x.exit_multiple) : "—"],
    ["Implied growth g*", "Perpetual growth that makes the Gordon formula equal the exit-multiple terminal value", "2.5%", fmtPct(result.terminal.cross_checks.implied_growth_rate)],
  ];
  const wi = result.sensitivity.wacc_values.reduce((b, w, i, a) => Math.abs(w - result.wacc) < Math.abs(a[b] - result.wacc) ? i : b, 0);
  const gi = result.sensitivity.growth_values.reduce((b, v, i, a) => Math.abs(v - 0.025) < Math.abs(a[b] - 0.025) ? i : b, 0);
  const th = "whitespace-nowrap px-3 py-2 text-right font-medium";
  const td = "whitespace-nowrap px-3 py-1.5 text-right tabular-nums";
  const sticky = "sticky left-0 z-10 bg-card whitespace-nowrap px-3 py-1.5 text-left";
  return (
    <>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border shadow-sm sm:grid-cols-4 xl:grid-cols-7">
        {summary.map((metric) => <div key={metric.label} className="bg-card p-3">
          <p className="text-xs text-muted-foreground">{metric.label}<InfoTip text={metric.tip} /></p>
          <p className={cn("mt-1 text-lg font-semibold tabular-nums text-foreground", metric.label === "Value per share" && "hero-number", metric.tone)}>
            <CountUp value={metric.value} format={metric.format} />
          </p>
        </div>)}
      </div>
      {result.deviation_warning && <Notice>Value per share is {Math.abs(result.difference_pct).toFixed(1)}% {up ? "above" : "below"} the current price (more than 40%). The result is highly sensitive to growth, margin and discount-rate assumptions.</Notice>}

      <Card title="Projected free cash flow" sub="$ in millions">
        <div className="-m-4 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-border bg-muted/60 text-muted-foreground"><tr>
              <th className={cn(sticky, "bg-muted py-2 font-medium")}>Fiscal year</th>
              {p.map((r) => <th key={r.year} className={th}>FY{r.fiscal_year}E</th>)}
            </tr></thead>
            <tbody>{rows.map((r) => <tr key={r.label} className={cn("border-b border-border/60 last:border-0", r.strong && "border-t border-t-foreground/40 font-semibold")}>
              <td className={cn(sticky, r.italic && "text-muted-foreground")}>{r.label}<InfoTip text={r.tip} /></td>
              {r.cells.map((c, i) => <td key={i} className={cn(td, r.italic && "text-muted-foreground")}>{c}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </Card>

      <Card title="Terminal value" sub="$ in millions, except per share">
        <div className="-m-4 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-border bg-muted/60 text-muted-foreground"><tr>
              <th className="px-3 py-2 text-left font-medium" /><th className={th}>Gordon growth</th><th className={th}>Exit multiple</th>
            </tr></thead>
            <tbody>{tvRows.map(([l, tip, a, b]) => <tr key={l} className="border-b border-border/60 last:border-0">
              <td className="whitespace-nowrap px-3 py-1.5">{l}<InfoTip text={tip} /></td><td className={td}>{a}</td><td className={td}>{b}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p className="mt-6 text-xs text-muted-foreground">Exit multiple source: {exitLabel}{result.assumptions.exit_multiple != null ? ` · ${fmtMultiple(result.assumptions.exit_multiple)} EV/EBITDA` : ""}. Headline valuation uses Gordon growth.</p>
        {result.warnings.length > 0 && <div className="mt-3 space-y-2">{result.warnings.map((w) => <Notice key={w}>{w}</Notice>)}</div>}
      </Card>

      <Card title="Equity bridge" sub="$ in millions, except per share">
        <table className="w-full max-w-md text-sm">
          <tbody>
            {([
              ["Enterprise value", mm(result.enterprise_value), "Present value of operating cash flows and terminal value", "DCF"],
              ["+ Excess cash", mm(bridge.excessCash), "Cash and cash equivalents", result.equity_bridge.excess_cash.tag],
              ["+ Investments", mm(bridge.investments), "Current and non-current marketable securities", result.equity_bridge.investments.tag],
              ["− Debt", mmNeg(debt), "All interest-bearing debt, including finance leases", result.equity_bridge.debt.tag],
              ["− Preferred stock", mmNeg(bridge.preferred), "Preferred stock claim", result.equity_bridge.preferred.tag],
              ["− Noncontrolling interest", mmNeg(bridge.nci), "Noncontrolling-interest claim", result.equity_bridge.nci.tag],
              ["− Other claims", mmNeg(bridge.otherClaims), "Additional claims not listed above", result.equity_bridge.other_claims.tag],
            ] as const).map(([l, v, tip, tag]) => <tr key={l} className="border-b border-border/60"><td className="py-1.5">{l}<InfoTip text={tip} /><span className="ml-2 text-[10px] text-muted-foreground">{tag}</span></td><td className="whitespace-nowrap py-1.5 text-right tabular-nums">{v}</td></tr>)}
            <tr className="border-t border-foreground/40 font-semibold"><td className="py-1.5">= Equity value<InfoTip text="Enterprise value + cash + investments − debt − preferred − NCI − other claims" /></td><td className="py-1.5 text-right tabular-nums">{mm(result.equity_value)}</td></tr>
            <tr className="border-b border-border/60"><td className="py-1.5">÷ Diluted shares (m)<InfoTip text={`Audited FY${result.share_count_basis.fiscal_year} weighted-average diluted shares`} /></td><td className="py-1.5 text-right tabular-nums">{(shares / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}</td></tr>
            <tr className="font-semibold"><td className="py-1.5">= Value per share<InfoTip text="Equity value ÷ diluted shares" /></td><td className="py-1.5 text-right tabular-nums">{fmtPerShare(result.implied_share_price)}</td></tr>
          </tbody>
        </table>
      </Card>

      <Card title="Sensitivity: value per share" sub="WACC × terminal growth">
        <div className="-m-4 overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="bg-muted text-muted-foreground">
              <th className="sticky left-0 z-10 bg-muted px-3 py-2 text-left font-medium">WACC \ g</th>
              {result.sensitivity.growth_values.map((v) => <th key={v} className={th}>{fmtPct(v)}</th>)}
            </tr></thead>
            <tbody>{result.sensitivity.wacc_values.map((w, i) => <tr key={w} className="border-b border-border/60 last:border-0">
              <td className="sticky left-0 z-10 bg-muted px-3 py-1.5 font-medium text-muted-foreground">{fmtPct(w)}</td>
              {result.sensitivity.cells[i]?.map((c, j) => <td key={j} className={cn(td, i === wi && j === gi && "font-semibold text-foreground outline outline-2 -outline-offset-2 outline-primary")}>{c === null ? "—" : fmtPerShare(c)}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </Card>

      <Card title="Exit-multiple sensitivity: value per share" sub="Base multiple ±2x in 1x steps">
        <div className="-m-4 overflow-x-auto"><table className="w-full text-xs">
          <thead className="bg-muted text-muted-foreground"><tr><th className="px-3 py-2 text-left font-medium">Exit multiple</th>{result.exit_multiple_sensitivity.multiples.map(value => <th key={value} className={th}>{fmtMultiple(value)}</th>)}</tr></thead>
          <tbody><tr><td className="px-3 py-1.5">Value per share</td>{result.exit_multiple_sensitivity.cells.map((value, index) => <td key={index} className={td}>{value === null ? "—" : fmtPerShare(value)}</td>)}</tr></tbody>
        </table></div>
      </Card>

      <Collapsible className="rounded-lg border border-border bg-card shadow-sm">
        <CollapsibleTrigger className="group flex w-full items-center justify-between px-4 py-2.5 text-left">
          <h3 className="text-foreground">Model notes</h3><ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-5 border-t border-border p-4 text-xs">
          <div>
            <p className="mb-2 font-medium text-foreground">Assumptions used</p>
            <div className="overflow-x-auto"><table className="w-full text-left">
              <tbody>{assumptionRows(result, preparation).map(([l, v, s]) => <tr key={l} className="border-b border-border/60 align-top">
                <td className="whitespace-nowrap py-1.5 pr-3">{l}</td><td className="whitespace-nowrap py-1.5 pr-3 tabular-nums text-foreground">{v}</td><td className="py-1.5 text-muted-foreground">{s}</td>
              </tr>)}</tbody>
            </table></div>
          </div>
          {result.peer_comps && <div>
            <p className="mb-2 font-medium text-foreground">Peer EV/EBITDA {result.peer_comps.median === null ? "(no peer median)" : `· median ${fmtMultiple(result.peer_comps.median)}`}</p>
            {result.peer_comps.resolved.length > 0 && <div className="overflow-x-auto"><table className="w-full">
              <thead className="text-muted-foreground"><tr>{["Peer", "Year", "Price", "Market cap ($m)", "Debt ($m)", "Cash ($m)", "EBIT ($m)", "D&A ($m)", "EV/EBITDA"].map((h, i) => <th key={h} className={cn("whitespace-nowrap border-b border-border py-1.5 pr-3 font-medium", i ? "text-right" : "text-left")}>{h}</th>)}</tr></thead>
              <tbody>{result.peer_comps.resolved.map((r) => <tr key={r.ticker} className="border-b border-border/60">
                <td className="py-1.5 pr-3 font-mono">{r.ticker}</td>
                {[`FY${r.fiscal_year}`, fmtPerShare(r.current_price), mm(r.market_cap), mm(r.total_debt), mm(r.cash), mm(r.ebit), mm(r.depreciation_amortization), fmtMultiple(r.multiple)].map((v, i) => <td key={i} className="py-1.5 pr-3 text-right tabular-nums">{v}</td>)}
              </tr>)}</tbody>
            </table></div>}
            {result.peer_comps.fallback_reason && <p className="mt-2 text-muted-foreground">{result.peer_comps.fallback_reason}</p>}
            {result.peer_comps.dropped.map((d) => <p key={d.ticker} className="mt-1 text-muted-foreground">{d.ticker} dropped: {d.reason}</p>)}
          </div>}
          <div>
            <p className="mb-2 font-medium text-foreground">Balance sheet checks</p>
            <p className="text-muted-foreground">{p.every((r) => r.balance_check.balanced) ? `Assets equal liabilities plus equity in all ${p.length} projected years.` : `Imbalance in ${p.filter((r) => !r.balance_check.balanced).map((r) => `FY${r.fiscal_year} (gap ${fmtMoney(r.balance_check.gap, "raw", 2)})`).join(", ")}.`}</p>
          </div>
          <div className="space-y-1 text-muted-foreground">
            <p className="font-medium text-foreground">Notes</p>
            {result.model_notes.map((n) => <p key={n}>{n}</p>)}
            <p>Market price: {result.market_price_source}{result.market_price_as_of ? `, as of ${new Date(result.market_price_as_of).toLocaleString()}` : ""}.</p>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </>
  );
}
