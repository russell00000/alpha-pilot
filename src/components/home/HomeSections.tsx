import { FormEvent, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Search } from "lucide-react";
import { Reveal, RevealItem } from "@/components/motion/Reveal";
import TiltCard from "@/components/motion/TiltCard";
import MarketOverview from "@/components/MarketOverview";
import TrendingNews from "@/components/TrendingNews";
import { useMarketVerdicts, type MarketVerdict } from "@/hooks/useMarketVerdicts";
import { fmtPerShare, fmtSignedPct } from "@/lib/format";
import { cn } from "@/lib/utils";

const serif = { fontFamily: "'Instrument Serif', serif" } as const;

/** Shared surface: a lit hairline edge and soft depth, no backdrop blur (blur re-renders are costly site-wide). */
const surface = "relative rounded-2xl border border-white/[0.07] bg-[linear-gradient(180deg,hsl(var(--card)/0.9),hsl(var(--card)/0.55))] shadow-[0_1px_0_rgba(255,255,255,0.05)_inset,0_24px_60px_-28px_rgba(0,0,0,0.7)]";

function SectionHead({ eyebrow, title, accent, sub, right }: { eyebrow: string; title: string; accent?: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 md:mb-10 md:flex-row md:items-end md:justify-between">
      <div className="max-w-[640px]">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-primary">{eyebrow}</p>
        <h2 className="mt-3 text-[30px] font-semibold leading-[1.05] tracking-[-0.03em] text-foreground md:text-[42px]">
          {title}{accent && <> <span className="font-normal italic tracking-normal" style={serif}>{accent}</span></>}
        </h2>
        {sub && <p className="mt-4 text-[15px] leading-7 text-muted-foreground">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

/* ---------------- How we value a stock ---------------- */

const steps = [
  { n: "01", title: "Know the business", text: "Every company is classified from five years of filings: steady compounder, fast grower, cyclical, bank or REIT. The type decides which methods fit." },
  { n: "02", title: "Ask the market, then check the cash", text: "Peers and the company's own trading history anchor the value. A discounted cash flow tests whether the business can earn it." },
  { n: "03", title: "Blend, stress and explain", text: "Methods are blended into one fair value, rerun as bear, base and bull cases, and explained in plain English with a confidence level." },
];

export function HowWeValue() {
  return (
    <section className="container px-4 py-20 md:px-6 md:py-28" aria-labelledby="how-we-value">
      <SectionHead eyebrow="Our approach" title="One fair value," accent="carefully earned."
        sub="We value every stock the way analysts do: with the market's own evidence first, and the company's cash flows as the check." />
      <Reveal className="grid gap-4 md:grid-cols-3 md:gap-5">
        {steps.map((s) => (
          <RevealItem key={s.n}>
            <TiltCard>
              <div className={cn(surface, "h-full p-6 md:p-7")}>
                <span className="font-mono text-xs text-primary/80">{s.n}</span>
                <h3 className="mt-6 text-lg font-semibold tracking-[-0.01em] text-foreground">{s.title}</h3>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">{s.text}</p>
              </div>
            </TiltCard>
          </RevealItem>
        ))}
      </Reveal>
      <Link to="/methodology" id="how-we-value" className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:text-primary-hover">
        Read the methodology <ArrowRight className="h-4 w-4" />
      </Link>
    </section>
  );
}

/* ---------------- Featured valuations (engine numbers only) ---------------- */

const FEATURED = ["NVDA", "AAPL", "MSFT", "GOOGL", "AMZN", "META", "JPM", "KO", "COST", "XOM"];

function VerdictChip({ verdict }: { verdict: string }) {
  const tone = verdict === "Undervalued" ? "bg-success/12 text-success ring-success/25" : verdict === "Overvalued" ? "bg-destructive/12 text-destructive ring-destructive/25" : "bg-secondary text-muted-foreground ring-border";
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium ring-1", tone)}>{verdict}</span>;
}

function ValuationCard({ ticker, v }: { ticker: string; v: MarketVerdict }) {
  const up = v.upside ?? null;
  return (
    <TiltCard>
      <Link to={`/stock/${ticker}`} className={cn(surface, "group block p-5 transition-colors hover:border-primary/30")}>
        <div className="flex items-center justify-between">
          <span className="font-mono text-[15px] font-semibold text-foreground">{ticker}</span>
          <VerdictChip verdict={v.verdict} />
        </div>
        <div className="mt-6 flex items-end justify-between gap-3">
          <div>
            <p className="text-[11px] text-muted-foreground">Fair value</p>
            <p className="hero-number mt-1 text-[26px] font-semibold tabular-nums leading-none">{fmtPerShare(v.fair_value ?? null)}</p>
          </div>
          <div className="text-right">
            <p className="text-[11px] text-muted-foreground">Price {fmtPerShare(v.price ?? null)}</p>
            <p className={cn("mt-1 text-sm font-medium tabular-nums", up === null ? "text-muted-foreground" : up >= 0 ? "text-success" : "text-destructive")}>{fmtSignedPct(up)}</p>
          </div>
        </div>
        <span className="mt-5 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors group-hover:text-primary">How we valued it <ArrowRight className="h-3.5 w-3.5" /></span>
      </Link>
    </TiltCard>
  );
}

export function FeaturedValuations() {
  const verdicts = useMarketVerdicts();
  const tickers = [...FEATURED.filter((t) => verdicts[t]), ...Object.keys(verdicts).filter((t) => !FEATURED.includes(t))].slice(0, 6);
  return (
    <section className="relative border-y border-border/60 bg-[radial-gradient(ellipse_at_top,hsl(var(--primary)/0.07),transparent_60%)]" aria-label="Latest valuations">
      <div className="container px-4 py-20 md:px-6 md:py-24">
        <SectionHead eyebrow="Latest valuations" title="What the numbers say" accent="today."
          right={<Link to="/screener" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:text-primary-hover">Screen every stock <ArrowRight className="h-4 w-4" /></Link>} />
        {tickers.length ? (
          <Reveal className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tickers.map((t) => <RevealItem key={t}><ValuationCard ticker={t} v={verdicts[t]} /></RevealItem>)}
          </Reveal>
        ) : (
          <div className={cn(surface, "p-8 text-sm text-muted-foreground")}>Our latest valuations appear here once they have been calculated. Search any ticker above to see one now.</div>
        )}
        <p className="mt-6 text-xs text-muted-foreground">Fair values come from our own model and can differ widely from the market. For educational purposes only. Not investment advice.</p>
      </div>
    </section>
  );
}

/* ---------------- Markets today ---------------- */

export function MarketsToday() {
  return (
    <section className="container px-4 py-20 md:px-6 md:py-24" aria-label="Markets today">
      <SectionHead eyebrow="Markets today" title="Movers and" accent="headlines." />
      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <Reveal><div className={cn(surface, "p-5 md:p-6")}><MarketOverview /></div></Reveal>
        <Reveal><div className={cn(surface, "p-5 md:p-6")}><TrendingNews /></div></Reveal>
      </div>
    </section>
  );
}

/* ---------------- Copilot + closing search ---------------- */

const prompts = ["Why is NVDA rated the way it is?", "Explain a discounted cash flow simply", "Which large caps look undervalued?"];

export function ClosingCta() {
  const [q, setQ] = useState("");
  const navigate = useNavigate();
  const submit = (e: FormEvent) => { e.preventDefault(); const s = q.trim().toUpperCase(); if (s) navigate(`/stock/${encodeURIComponent(s)}`); };
  return (
    <section className="container px-4 pb-24 md:px-6" aria-label="Get started">
      <div className={cn(surface, "overflow-hidden p-8 md:p-14")}>
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/10 blur-3xl" aria-hidden="true" />
        <div className="grid gap-10 md:grid-cols-2 md:items-center">
          <div>
            <h2 className="text-[30px] font-semibold leading-[1.05] tracking-[-0.03em] md:text-[42px]">
              Pick a stock. <span className="font-normal italic tracking-normal" style={serif}>See its worth.</span>
            </h2>
            <form onSubmit={submit} role="search" className="relative mt-7 max-w-[440px]">
              <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-primary" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ticker, e.g. AAPL" aria-label="Ticker"
                className="h-12 w-full rounded-lg border border-border bg-background/70 pl-12 pr-4 text-[15px] outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/25" />
            </form>
          </div>
          <div>
            <p className="text-sm font-medium text-foreground">Or ask the Copilot</p>
            <p className="mt-1 text-sm text-muted-foreground">It explains our valuations in plain English, using only our numbers.</p>
            <div className="mt-4 flex flex-col gap-2">
              {prompts.map((p) => (
                <Link key={p} to={`/chat?q=${encodeURIComponent(p)}`} className="group flex items-center justify-between rounded-lg border border-border/80 bg-background/40 px-4 py-3 text-sm text-foreground transition-colors hover:border-primary/40">
                  {p} <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
