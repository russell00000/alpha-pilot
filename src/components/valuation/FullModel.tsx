import { BetaBuild } from "./BetaBuild";
import { fmtCompactMoney, fmtMultiple, fmtPct, fmtPerShare } from "@/lib/format";
import type { DcfModel, FinancialLine } from "@/lib/valuation";
import { cn } from "@/lib/utils";
import { InfoTip } from "./parts";

const th = "px-3 py-2 text-right font-medium text-muted-foreground first:text-left";
const td = "px-3 py-2 text-right tabular-nums first:text-left";

function Row({ label, value, tip, strong }: { label: string; value: string; tip?: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 border-b border-border/50 py-1.5 text-sm last:border-0", strong && "font-semibold")}>
      <span className="flex items-center gap-1.5 text-muted-foreground">{label}{tip && <InfoTip>{tip}</InfoTip>}</span>
      <span className="tabular-nums text-foreground">{value}</span>
    </div>
  );
}
const tagOf = (l: FinancialLine | null) => (l ? `${l.tag}${l.period?.end ? ` · ${l.period.end}` : ""}${l.form ? ` · ${l.form}` : ""}` : "not reported");

export default function FullModel({ m, exitSource }: { m: DcfModel; exitSource: string }) {
  const w = m.wacc_build, t = m.terminal, b = m.equity_bridge;
  const sumPv = m.projections.reduce((s, p) => s + p.discounted_ufcf, 0);
  return (
    <div className="mt-4 space-y-6 border-t border-border pt-5">
      <div>
        <h4 className="mb-2 text-sm font-semibold text-foreground">Free cash flow schedule (base case, fiscal {m.fiscal_year} actuals → 5 projected years)</h4>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-border"><th className={th}>Fiscal year</th>{m.projections.map((p) => <th key={p.year} className={th}>FY{p.fiscal_year}</th>)}</tr></thead>
            <tbody>
              {([["Revenue", "revenue"], ["Revenue growth", "revenue_growth_rate"], ["EBIT", "ebit"], ["NOPAT", "nopat"], ["+ D&A", "depreciation_amortization"], ["− CapEx", "capex"], ["− Δ NWC", "change_nwc"], ["Unlevered FCF", "ufcf"], ["PV of FCF", "discounted_ufcf"]] as const).map(([label, key]) => (
                <tr key={key} className={cn("border-b border-border/50", key === "ufcf" && "font-semibold")}>
                  <td className={td}>{label}</td>
                  {m.projections.map((p) => <td key={p.year} className={td}>{key === "revenue_growth_rate" ? fmtPct(p[key]) : fmtCompactMoney(p[key])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <h4 className="mb-2 text-sm font-semibold text-foreground">WACC build</h4>
          <Row label="Risk-free rate (10-yr Treasury)" value={fmtPct(w.risk_free_rate, 2)} />
          <Row label={`Beta (${w.beta_detail?.used === "bottom_up" ? "bottom-up" : w.beta_detail ? "Blume-adjusted" : "provider"})`} value={w.beta.toFixed(2)} />
          {w.beta_detail && <BetaBuild b={w.beta_detail} className="mb-2 rounded-md border border-border bg-secondary/30 p-2" />}
          <Row label={`Equity risk premium (${w.erp_fallback === false && w.erp_as_of ? `implied, as of ${w.erp_as_of}` : "fallback"})`} value={fmtPct(w.equity_risk_premium, 2)}
            tip={w.erp_fallback === false ? `${w.erp_source ?? "Damodaran implied ERP"}.` : "Market-implied ERP unavailable, so the 5.0% fallback is used."} />
          <Row label="Cost of equity" value={fmtPct(w.cost_of_equity, 2)} tip="Risk-free rate + beta × equity risk premium." />
          <Row label={`Cost of debt${w.cost_of_debt_estimated ? " (estimated)" : ""}`} value={fmtPct(w.cost_of_debt, 2)}
            tip={w.cost_of_debt_estimated ? "Interest expense isn't separately disclosed, so this is an estimate: risk-free rate + 1%." : "Risk-free rate + a synthetic credit spread from interest coverage (Damodaran table)."} />
          <Row label="Tax rate" value={fmtPct(w.tax_rate, 1)} />
          <Row label="After-tax cost of debt" value={fmtPct(w.after_tax_cost_of_debt, 2)} tip="Cost of debt × (1 − tax rate)." />
          <Row label="Equity / debt weights" value={`${fmtPct(w.equity_weight)} / ${fmtPct(w.debt_weight)}`} tip="Market value: diluted shares × price for equity; audited interest-bearing debt." />
          <Row label="WACC" value={fmtPct(w.wacc, 2)} strong tip="Equity weight × cost of equity + debt weight × after-tax cost of debt." />
        </div>
        <div>
          <h4 className="mb-2 text-sm font-semibold text-foreground">Terminal value, both ways</h4>
          <Row label={`Sum of PV of ${m.projections.length}-year FCF`} value={fmtCompactMoney(sumPv)} />
          <Row label="Gordon: terminal growth" value={fmtPct(t.growth_rate, 1)} />
          <Row label="Gordon: terminal value" value={fmtCompactMoney(t.gordon.terminal_value)} tip="Final-year FCF × (1 + g) ÷ (WACC − g)." />
          <Row label="Gordon: PV of terminal value" value={fmtCompactMoney(t.gordon.discounted_terminal_value)} />
          <Row label="Gordon: TV % of EV" value={fmtPct(t.gordon.terminal_pct_of_ev)} />
          <Row label="Gordon: implied exit multiple" value={fmtMultiple(t.gordon.implied_multiple)} />
          {t.exit ? (<>
            <Row label={`Exit: multiple (${exitSource})`} value={fmtMultiple(t.exit.exit_multiple)} />
            <Row label="Exit: terminal value" value={fmtCompactMoney(t.exit.terminal_value)} tip="Exit multiple × year-5 EBITDA." />
            <Row label="Exit: PV of terminal value" value={fmtCompactMoney(t.exit.discounted_terminal_value)} />
            <Row label="Exit: TV % of EV" value={fmtPct(t.exit.terminal_pct_of_ev)} />
            <Row label="Exit: implied perpetual growth" value={fmtPct(t.cross_checks.implied_growth_rate, 2)} />
          </>) : <p className="py-2 text-sm text-muted-foreground">Exit-multiple terminal value unavailable (no peer EV/EBITDA median).</p>}
        </div>
      </div>

      <div>
        <h4 className="mb-2 text-sm font-semibold text-foreground">Equity bridge (Gordon case, audited SEC lines)</h4>
        <Row label="Enterprise value" value={fmtCompactMoney(m.enterprise_value)} strong />
        {([["+ Cash and equivalents", b.excess_cash, b.numeric.excessCash], ["+ Marketable securities", b.investments, b.numeric.investments], ["− Interest-bearing debt", b.debt, -b.numeric.debt], ["− Preferred stock", b.preferred, -b.numeric.preferred], ["− Noncontrolling interest", b.nci, -b.numeric.nci]] as const).map(([label, line, val]) => (
          <div key={label} className="flex flex-col gap-0.5 border-b border-border/50 py-1.5 text-sm sm:flex-row sm:items-center sm:justify-between">
            <span className="text-muted-foreground">{label} <span className="ml-1 break-all font-mono text-[11px] text-muted-foreground/80">{tagOf(line)}</span></span>
            <span className="tabular-nums text-foreground">{fmtCompactMoney(val)}</span>
          </div>
        ))}
        <Row label="Equity value" value={fmtCompactMoney(m.equity_value)} strong />
        <Row label="Value per share (Gordon)" value={fmtPerShare(m.implied_share_price)} strong />
        {b.notes.length > 0 && <ul className="mt-2 space-y-1 text-xs text-muted-foreground">{b.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div>
          <h4 className="mb-2 text-sm font-semibold text-foreground">Sensitivity: value per share (Gordon), WACC × terminal growth</h4>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <thead><tr className="border-b border-border"><th className={th}>WACC \ g</th>{m.sensitivity.growth_values.map((g) => <th key={g} className={th}>{fmtPct(g, 1)}</th>)}</tr></thead>
              <tbody>{m.sensitivity.wacc_values.map((wv, i) => (
                <tr key={wv} className="border-b border-border/50">
                  <td className={cn(td, "text-muted-foreground")}>{fmtPct(wv, 1)}</td>
                  {m.sensitivity.cells[i].map((c, j) => <td key={j} className={cn(td, i === 2 && j === 2 && "font-semibold text-primary")}>{fmtPerShare(c)}</td>)}
                </tr>))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <h4 className="mb-2 text-sm font-semibold text-foreground">Exit multiple → value per share</h4>
          <table className="w-full text-sm">
            <tbody>{m.exit_multiple_sensitivity.multiples.map((x, i) => (
              <tr key={x} className="border-b border-border/50"><td className={cn(td, "text-muted-foreground")}>{fmtMultiple(x)}</td><td className={cn(td, i === 2 && "font-semibold text-primary")}>{fmtPerShare(m.exit_multiple_sensitivity.cells[i])}</td></tr>))}
            </tbody>
          </table>
        </div>
      </div>
      <details className="text-xs text-muted-foreground"><summary className="cursor-pointer text-sm text-foreground">Model notes</summary><ul className="mt-2 list-disc space-y-1 pl-4">{m.model_notes.map((n) => <li key={n}>{n}</li>)}</ul></details>
    </div>
  );
}
