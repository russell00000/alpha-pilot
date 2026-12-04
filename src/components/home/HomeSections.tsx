import { FormEvent, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Search } from "lucide-react";
import MarketOverview from "@/components/MarketOverview";
import TrendingNews from "@/components/TrendingNews";
import { Badge, DisplayTitle, Pill, RevealGroup, SectionHead, TypeMono, Widget, delay } from "@/components/relay/kit";
import { useMarketVerdicts, type MarketVerdict } from "@/hooks/useMarketVerdicts";
import { fmtPerShare, fmtSignedPct } from "@/lib/format";
import { cn } from "@/lib/utils";

/* Homepage sections in the Relay layout language: section head (badge, gradient title with one
   serif word, aside), hairline widgets with Fragment Mono captions, glass and accent pills.
   Every number shown comes from the valuation engine; illustrations carry no figures. */

/* ---------------- How we value a stock ---------------- */

const TYPES = ["Steady compounder", "Fast grower", "Cyclical", "Bank", "REIT", "Mature"];

function VisualClassify() {
  return (
    <div className="flex flex-wrap gap-2">
      {TYPES.map((t, i) => (
        <span key={t} className={cn("r-reveal rounded-full border px-3 py-1.5 text-[13px]", i === 1 ? "border-primary/50 bg-primary/10 text-foreground" : "border-white/10 text-muted-foreground")} style={delay(300 + i * 70)}>{t}</span>
      ))}
    </div>
  );
}

/** Illustration only: the company's multiple against the peer range (no figures). */
function VisualPeers() {
  const bars = [0.46, 0.58, 0.64, 0.7, 0.82];
  return (
    <div className="flex h-28 items-end gap-3" aria-hidden="true">
      {bars.map((h, i) => (
        <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
          <div className="r-reveal w-full rounded-t-md bg-white/[0.08]" style={{ height: `${h * 100}%`, ...delay(300 + i * 80) }} />
          <span className="r-mono text-[11px]">peer</span>
        </div>
      ))}
      <div className="flex h-full flex-1 flex-col items-center justify-end gap-2">
        <div className="r-reveal w-full rounded-t-md bg-primary/80" style={{ height: "66%", ...delay(760) }} />
        <span className="r-mono text-[11px] !text-primary">you</span>
      </div>
    </div>
  );
}

function VisualRange() {
  return (
    <div aria-hidden="true">
      <div className="relative h-2 rounded-full bg-white/[0.06]">
        <div className="r-reveal absolute inset-y-0 left-[18%] right-[22%] rounded-full bg-gradient-to-r from-destructive/60 via-primary/70 to-success/60" style={delay(360)} />
        <span className="r-reveal absolute left-[49%] top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-2 border-black bg-white" style={delay(600)} />
      </div>
      <div className="mt-3 flex justify-between"><span className="r-mono text-[12px]">bear</span><span className="r-mono text-[12px] !text-foreground">base</span><span className="r-mono text-[12px]">bull</span></div>
    </div>
  );
}

const steps = [
  { n: "01", label: "classify.business()", title: "Know the business", text: "Five years of filings decide what kind of company it is, and the type decides which methods fit.", Visual: VisualClassify },
  { n: "02", label: "compare.peers()", title: "Ask the market", text: "What do investors pay for comparable companies, today and on next year's earnings? Peer multiples set the value; an exit multiple carries it forward.", Visual: VisualPeers },
  { n: "03", label: "stress.scenarios()", title: "Stress and explain", text: "Bear, base and bull cases, a confidence level, and every input shown in plain English. Cash-flow models stay on as a cross-check.", Visual: VisualRange },
];

export function HowWeValue() {
  return (
    <section className="r-page r-section" aria-labelledby="how-we-value">
      <SectionHead badge="How we value" title={{ before: "One fair value, ", accent: "carefully", after: " earned." }}
        aside="We value every stock the way professional analysts do: with what the market pays for similar companies first, and the company's own cash flows as the check." />
      <RevealGroup className="mt-14 grid gap-4 md:grid-cols-3 md:gap-5">
        {steps.map(({ n, label, title, text, Visual }, i) => (
          <Widget key={n} className="r-reveal flex min-h-[25rem] flex-col p-7" style={delay(i * 120)}>
            <div className="flex items-center justify-between"><TypeMono text={label} ms={200 + i * 120} /><span className="r-mono">{n}</span></div>
            <div className="mt-10 flex-1"><Visual /></div>
            <h3 id={i === 0 ? "how-we-value" : undefined} className="mt-10 text-xl font-semibold tracking-[-0.02em] text-foreground">{title}</h3>
            <p className="r-body mt-2 text-[15px]">{text}</p>
          </Widget>
        ))}
      </RevealGroup>
      <div className="mt-8"><Pill to="/methodology" variant="glass" size="sm">Read the methodology <ArrowRight className="h-4 w-4" /></Pill></div>
    </section>
  );
}

/* ---------------- Featured valuations (engine numbers only) ---------------- */

const FEATURED = ["NVDA", "AAPL", "MSFT", "GOOGL", "AMZN", "META", "JPM", "KO", "COST", "XOM"];

/** Where the price sits against the bear→bull range would need scenario data; this bar shows price vs fair value only. */
function PriceVsValue({ price, fair }: { price: number | null; fair: number | null }) {
  if (!price || !fair) return null;
  const max = Math.max(price, fair) * 1.08;
  return (
    <div className="mt-6" aria-hidden="true">
      <div className="relative h-1.5 rounded-full bg-white/[0.06]">
        <div className="absolute inset-y-0 left-0 rounded-full bg-primary/70" style={{ width: `${(fair / max) * 100}%` }} />
        <span className="absolute top-1/2 h-3.5 w-[2px] -translate-y-1/2 bg-white" style={{ left: `${(price / max) * 100}%` }} />
      </div>
      <div className="mt-2 flex justify-between"><span className="r-mono text-[11px]">━ fair value</span><span className="r-mono text-[11px]">│ price</span></div>
    </div>
  );
}

function ValuationWidget({ ticker, v, i }: { ticker: string; v: MarketVerdict; i: number }) {
  const up = v.upside ?? null;
  const tone = v.verdict === "Undervalued" ? "text-success" : v.verdict === "Overvalued" ? "text-destructive" : "text-muted-foreground";
  return (
    <Widget to={`/stock/${ticker}`} className="r-reveal group block p-6" style={delay(i * 90)}>
      <div className="flex items-center justify-between">
        <span className="r-mono-ink text-[15px]">{ticker}</span>
        <span className={cn("r-mono", tone)}>{v.verdict}</span>
      </div>
      <p className="mt-8 text-[2.6rem] font-semibold leading-none tracking-[-0.045em] tabular-nums text-foreground">{fmtPerShare(v.fair_value ?? null)}</p>
      <p className="r-mono mt-2">fair value · price {fmtPerShare(v.price ?? null)} · <span className={cn(up === null ? "" : up >= 0 ? "!text-success" : "!text-destructive")}>{fmtSignedPct(up)}</span></p>
      <PriceVsValue price={v.price ?? null} fair={v.fair_value ?? null} />
      <span className="mt-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors group-hover:text-foreground">How we valued it <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></span>
    </Widget>
  );
}

export function FeaturedValuations() {
  const verdicts = useMarketVerdicts();
  const tickers = [...FEATURED.filter((t) => verdicts[t]), ...Object.keys(verdicts).filter((t) => !FEATURED.includes(t))].slice(0, 6);
  return (
    <section className="r-page r-section" aria-label="Latest valuations">
      <SectionHead badge="Latest valuations" title={{ before: "What the numbers say ", accent: "today", after: "." }}
        aside="Fair values from our own model, next to the market price. They can differ widely from the market, and that is the point." />
      <RevealGroup className="mt-14">
        {tickers.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tickers.map((t, i) => <ValuationWidget key={t} ticker={t} v={verdicts[t]} i={i} />)}
          </div>
        ) : (
          <Widget className="r-reveal p-8"><p className="r-body">Our latest valuations appear here once they have been calculated. Search any ticker above to see one now.</p></Widget>
        )}
        <div className="r-reveal mt-8 flex flex-wrap items-center justify-between gap-4" style={delay(300)}>
          <p className="r-mono text-[12px]">For educational purposes only · not investment advice</p>
          <Pill to="/screener" variant="glass" size="sm">Screen every stock <ArrowRight className="h-4 w-4" /></Pill>
        </div>
      </RevealGroup>
    </section>
  );
}

/* ---------------- Markets today ---------------- */

export function MarketsToday() {
  return (
    <section className="r-page r-section" aria-label="Markets today">
      <SectionHead badge="Markets today" title={{ before: "Movers and ", accent: "headlines", after: "." }} aside="Live quotes and the stories moving them." />
      <RevealGroup className="mt-14 grid gap-4 lg:grid-cols-[1.35fr_1fr] lg:gap-5">
        <Widget className="r-reveal p-6 md:p-7"><TypeMono text="market.overview()" /><div className="mt-5"><MarketOverview /></div></Widget>
        <Widget className="r-reveal p-6 md:p-7" style={delay(120)}><TypeMono text="news.trending()" ms={120} /><div className="mt-5"><TrendingNews /></div></Widget>
      </RevealGroup>
    </section>
  );
}

/* ---------------- Closing panel ---------------- */

const prompts = ["Why is NVDA valued the way it is?", "Explain an exit multiple simply", "Which large caps look undervalued?"];

export function ClosingCta() {
  const [q, setQ] = useState("");
  const navigate = useNavigate();
  const submit = (e: FormEvent) => { e.preventDefault(); const s = q.trim().toUpperCase(); if (s) navigate(`/stock/${encodeURIComponent(s)}`); };
  return (
    <section className="r-page pb-28" aria-label="Get started">
      <RevealGroup className="relative overflow-hidden rounded-[32px] border border-white/[0.07] bg-[#060607] px-6 py-20 text-center md:px-16 md:py-28">
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-[28rem] w-[56rem] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: "radial-gradient(closest-side, hsl(var(--primary) / 0.16), transparent)" } as CSSProperties} />
        <span className="r-reveal relative"><Badge live>Ready when you are</Badge></span>
        <DisplayTitle before="Pick a stock. See its " accent="worth" after="." xl className="r-reveal relative mx-auto mt-6 max-w-[48rem]" style={delay(120)} />
        <form onSubmit={submit} role="search" className="r-reveal relative mx-auto mt-10 max-w-[30rem]" style={delay(240)}>
          <Search aria-hidden="true" className="pointer-events-none absolute left-5 top-1/2 z-10 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ticker, e.g. AAPL" aria-label="Ticker" className="r-input pr-32" />
          <Pill type="submit" size="sm" className="!absolute right-1.5 top-1/2 -translate-y-1/2">Value it</Pill>
        </form>
        <div className="r-reveal relative mt-10" style={delay(360)}>
          <p className="r-mono">or ask the Copilot · it only cites our numbers</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {prompts.map((p) => <Pill key={p} to={`/chat?q=${encodeURIComponent(p)}`} variant="glass" size="sm">{p}</Pill>)}
          </div>
        </div>
      </RevealGroup>
    </section>
  );
}
