import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { hasActiveSession } from "@/lib/dcfSession";
import { fmtMoney, fmtMultiple, fmtPct, fmtPerShare } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Bridge { excessCash: number; investments: number; debt: number; preferred: number; nci: number; otherClaims: number }
interface Method {
  terminal_value: number; discounted_terminal_value: number; enterprise_value: number;
  equity_value: number; implied_share_price: number; upside_pct: number | null; terminal_pct_of_ev: number;
}
interface ManualResult {
  valuation: {
    pv_fcfs: number[]; pv_fcf_sum: number; equity_adjustment: number; bridge: Bridge; diluted_shares: number;
    gordon: (Method & { implied_exit_multiple: number | null }) | null;
    exit: (Method & { implied_growth_rate: number; exit_multiple: number; ebitda_n: number }) | null;
    tv_method_ev_difference_pct: number | null; tv_methods_differ_over_25pct: boolean;
  };
  sensitivity: { wacc_values: number[]; growth_values: number[]; cells: (number | null)[][]; exit_multiples: number[]; exit_multiple_cells: (number | null)[] };
}
const TEST_C = { fcfs: ["70", "75", "80", "85", "90"], wacc: "9", g: "3", exitMultiple: "8", ebitdaN: "190",
  bridge: { excessCash: "40", investments: "40", debt: "310", preferred: "0", nci: "0", otherClaims: "0" }, dilutedShares: "50", price: "18" };
const money = (value: number | null | undefined) => fmtMoney(value, "raw", 1);

export default function ManualDcfPanel() {
  const [inputs, setInputs] = useState(TEST_C);
  const [result, setResult] = useState<ManualResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sessionExpired, setSessionExpired] = useState(false);
  const set = (key: "wacc" | "g" | "exitMultiple" | "ebitdaN" | "dilutedShares" | "price", value: string) => {
    setInputs(prev => ({ ...prev, [key]: value })); setResult(null); setError("");
  };
  const setBridge = (key: keyof Bridge, value: string) => {
    setInputs(prev => ({ ...prev, bridge: { ...prev.bridge, [key]: value } })); setResult(null); setError("");
  };
  const load = (growth: string) => {
    setInputs({ ...TEST_C, g: growth }); setResult(null); setError(""); setSessionExpired(false);
  };
  const numeric = (value: string) => Number(value);
  const valid = [...inputs.fcfs, inputs.wacc, inputs.g, inputs.exitMultiple, inputs.ebitdaN, inputs.dilutedShares, inputs.price,
    ...Object.values(inputs.bridge)].every(value => value.trim() !== "" && Number.isFinite(Number(value)));
  const run = async () => {
    if (!valid) { setError("Enter a finite number in every field."); return; }
    setBusy(true); setError(""); setSessionExpired(false); setResult(null);
    try {
      const manual = {
        fcfs: inputs.fcfs.map(numeric), wacc: numeric(inputs.wacc) / 100, g: numeric(inputs.g) / 100,
        exitMultiple: numeric(inputs.exitMultiple), ebitdaN: numeric(inputs.ebitdaN),
        bridge: Object.fromEntries(Object.entries(inputs.bridge).map(([key, value]) => [key, numeric(value)])) as unknown as Bridge,
        dilutedShares: numeric(inputs.dilutedShares), price: numeric(inputs.price),
      };
      if (!(await hasActiveSession())) { setSessionExpired(true); return; }
      const { data, error: invokeError } = await supabase.functions.invoke("calculate-dcf", { timeout: 15000, body: { action: "manual", manual } });
      if (invokeError) {
        const response = (invokeError as { context?: Response }).context;
        if (response instanceof Response && response.status === 401) { setSessionExpired(true); return; }
        const detail = response instanceof Response ? await response.json().catch(() => null) : null;
        throw new Error(detail?.error || "Manual valuation unavailable.");
      }
      setResult(data as ManualResult);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Manual valuation unavailable."); }
    finally { setBusy(false); }
  };
  return (
    <section aria-label="Manual DCF model" className="mt-6 border-t border-border pt-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2>Manual model</h2><p className="mt-1 text-sm text-muted-foreground">Example inputs: Test C Keystone. All five FCFs and bridge values use the same currency unit.</p></div>
        <div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => load("3")}>Load Test C</Button><Button variant="outline" size="sm" onClick={() => load("0")}>Load Test D</Button></div>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="h-fit space-y-4 rounded-lg border border-border bg-card p-4 shadow-sm">
          <Group title="Forecast free cash flow">
            <div className="grid grid-cols-5 gap-2">{inputs.fcfs.map((value, index) => <Field key={index} id={`manual-fcf-${index}`} label={`Y${index + 1}`} value={value} onChange={value => {
              const fcfs = [...inputs.fcfs]; fcfs[index] = value; setInputs(prev => ({ ...prev, fcfs })); setResult(null);
            }} />)}</div>
          </Group>
          <Group title="Valuation">
            <Field id="manual-wacc" label="WACC" value={inputs.wacc} onChange={value => set("wacc", value)} suffix="%" />
            <Field id="manual-g" label="Terminal growth" value={inputs.g} onChange={value => set("g", value)} suffix="%" />
            <Field id="manual-exit" label="Exit multiple" value={inputs.exitMultiple} onChange={value => set("exitMultiple", value)} suffix="x" />
            <Field id="manual-ebitda" label="Terminal EBITDA" value={inputs.ebitdaN} onChange={value => set("ebitdaN", value)} />
          </Group>
          <Group title="Equity bridge">
            {(Object.keys(inputs.bridge) as (keyof Bridge)[]).map(key => <Field key={key} id={`manual-${key}`} label={{ excessCash: "Excess cash", investments: "Investments", debt: "Debt", preferred: "Preferred", nci: "NCI", otherClaims: "Other claims" }[key]} value={inputs.bridge[key]} onChange={value => setBridge(key, value)} />)}
          </Group>
          <Group title="Shares and market">
            <Field id="manual-shares" label="Diluted shares" value={inputs.dilutedShares} onChange={value => set("dilutedShares", value)} />
            <Field id="manual-price" label="Current price" value={inputs.price} onChange={value => set("price", value)} />
          </Group>
          <Button className="w-full" disabled={busy || !valid} onClick={run}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Run manual DCF</Button>
        </div>
        <div className="min-w-0 space-y-5">
          {sessionExpired && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">Your session has expired. Sign in again to run the model. <Link to="/auth" className="text-primary underline">Sign in</Link></p>}
          {error && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}
          {busy ? <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">Calculating every terminal method and sensitivity cell…</div>
            : result ? <ManualResults result={result} wacc={numeric(inputs.wacc) / 100} price={numeric(inputs.price)} />
            : !error && !sessionExpired && <div className="rounded-lg border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">Run the example or enter your own assumptions</div>}
        </div>
      </div>
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <div><p className="mb-2 text-xs font-medium text-muted-foreground">{title}</p><div className="space-y-3">{children}</div></div>;
}
function Field({ id, label, value, onChange, suffix }: { id: string; label: string; value: string; onChange: (value: string) => void; suffix?: string }) {
  return <div><Label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</Label><div className="relative mt-1">
    <Input id={id} type="number" step="any" value={value} onChange={event => onChange(event.target.value)} className={cn("h-9 border-border bg-model-input px-2 text-right tabular-nums text-model-input-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none", suffix && "pr-9")} />
    {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>}
  </div></div>;
}
function Card({ title, children }: { title: string; children: ReactNode }) {
  return <div className="rounded-lg border border-border bg-card shadow-sm"><h3 className="border-b border-border px-4 py-2.5">{title}</h3><div className="overflow-x-auto p-4">{children}</div></div>;
}
const th = "whitespace-nowrap px-3 py-2 text-right font-medium";
const td = "whitespace-nowrap px-3 py-1.5 text-right tabular-nums";
function ManualResults({ result, wacc, price }: { result: ManualResult; wacc: number; price: number }) {
  const { valuation: v, sensitivity: s } = result;
  const g = v.gordon, x = v.exit;
  if (!g) return null;
  const summary: [string, string, string?][] = [
    ["Enterprise value", money(g.enterprise_value)], ["Equity value", money(g.equity_value)], ["Value per share", fmtPerShare(g.implied_share_price)],
    ["Current price", fmtPerShare(price)], ["Upside/(downside)", g.upside_pct === null ? "—" : `${g.upside_pct >= 0 ? "+" : ""}${g.upside_pct.toFixed(1)}%`, g.upside_pct !== null ? g.upside_pct >= 0 ? "text-success" : "text-destructive" : undefined],
    ["TV % of EV", fmtPct(g.terminal_pct_of_ev)], ["WACC", fmtPct(wacc)],
  ];
  const tvRows: [string, string, string][] = [
    ["Terminal value", money(g.terminal_value), x ? money(x.terminal_value) : "—"],
    ["PV of TV", money(g.discounted_terminal_value), x ? money(x.discounted_terminal_value) : "—"],
    ["Enterprise value", money(g.enterprise_value), x ? money(x.enterprise_value) : "—"],
    ["Equity value", money(g.equity_value), x ? money(x.equity_value) : "—"],
    ["Value per share", fmtPerShare(g.implied_share_price), x ? fmtPerShare(x.implied_share_price) : "—"],
    ["TV % of EV", fmtPct(g.terminal_pct_of_ev), x ? fmtPct(x.terminal_pct_of_ev) : "—"],
    ["Implied exit multiple", fmtMultiple(g.implied_exit_multiple, 2), x ? fmtMultiple(x.exit_multiple, 2) : "—"],
    ["Implied growth g*", "—", x ? fmtPct(x.implied_growth_rate, 2) : "—"],
  ];
  const bridgeRows: [string, number][] = [["Enterprise value", g.enterprise_value], ["+ Excess cash", v.bridge.excessCash], ["+ Investments", v.bridge.investments],
    ["- Debt", -v.bridge.debt], ["- Preferred", -v.bridge.preferred], ["- NCI", -v.bridge.nci], ["- Other claims", -v.bridge.otherClaims]];
  return <>
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4 xl:grid-cols-7">
      {summary.map(([label, value, tone]) => <div key={label} className="bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className={cn("mt-1 text-lg font-semibold tabular-nums", tone)}>{value}</p></div>)}
    </div>
    {v.tv_methods_differ_over_25pct && <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-warning">Gordon and exit enterprise values differ by more than 25%.</p>}
    <Card title="PV of forecast FCF"><table className="w-full text-xs"><thead className="bg-muted text-muted-foreground"><tr><th className={th}>Year</th>{v.pv_fcfs.map((_, i) => <th key={i} className={th}>{i + 1}</th>)}</tr></thead><tbody><tr><td className={td}>PV of FCF</td>{v.pv_fcfs.map((value, i) => <td key={i} className={td}>{money(value)}</td>)}</tr><tr className="border-t border-foreground/40 font-semibold"><td className={td}>Sum PV</td><td className={td} colSpan={5}>{money(v.pv_fcf_sum)}</td></tr></tbody></table></Card>
    <Card title="Terminal value"><table className="w-full text-xs"><thead className="bg-muted text-muted-foreground"><tr><th className="px-3 py-2 text-left font-medium" /><th className={th}>Gordon growth</th><th className={th}>Exit multiple</th></tr></thead><tbody>{tvRows.map(([label, a, b]) => <tr key={label} className="border-b border-border/60 last:border-0"><td className="px-3 py-1.5">{label}</td><td className={td}>{a}</td><td className={td}>{b}</td></tr>)}</tbody></table></Card>
    <Card title="Equity bridge"><table className="w-full max-w-lg text-sm"><tbody>{bridgeRows.map(([label, value]) => <tr key={label} className="border-b border-border/60"><td className="py-1.5">{label}</td><td className="py-1.5 text-right tabular-nums">{money(value)}</td></tr>)}<tr className="border-t border-foreground/40 font-semibold"><td className="py-1.5">= Equity value</td><td className="py-1.5 text-right tabular-nums">{money(g.equity_value)}</td></tr><tr><td className="py-1.5">/ Diluted shares</td><td className="py-1.5 text-right tabular-nums">{v.diluted_shares.toLocaleString()}</td></tr><tr className="font-semibold"><td className="py-1.5">= Value per share</td><td className="py-1.5 text-right tabular-nums">{fmtPerShare(g.implied_share_price)}</td></tr></tbody></table></Card>
    <Card title="Sensitivity: value per share"><table className="w-full text-xs"><thead><tr className="bg-muted text-muted-foreground"><th className="px-3 py-2 text-left font-medium">WACC \ g</th>{s.growth_values.map(value => <th key={value} className={th}>{fmtPct(value)}</th>)}</tr></thead><tbody>{s.wacc_values.map((rate, i) => <tr key={rate} className="border-b border-border/60"><td className="bg-muted px-3 py-1.5 font-medium text-muted-foreground">{fmtPct(rate)}</td>{s.cells[i]?.map((value, j) => <td key={j} className={cn(td, i === 2 && j === 2 && "outline outline-2 -outline-offset-2 outline-primary")}>{value === null ? "—" : fmtPerShare(value)}</td>)}</tr>)}</tbody></table></Card>
    <Card title="Exit-multiple sensitivity: value per share"><table className="w-full text-xs"><thead className="bg-muted text-muted-foreground"><tr><th className="px-3 py-2 text-left font-medium">Exit multiple</th>{s.exit_multiples.map(value => <th key={value} className={th}>{fmtMultiple(value)}</th>)}</tr></thead><tbody><tr><td className="px-3 py-1.5">Value per share</td>{s.exit_multiple_cells.map((value, i) => <td key={i} className={td}>{value === null ? "—" : fmtPerShare(value)}</td>)}</tr></tbody></table></Card>
  </>;
}
