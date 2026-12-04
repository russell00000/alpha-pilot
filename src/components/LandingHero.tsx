import { FormEvent, Suspense, lazy, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import "@fontsource/instrument-serif/400-italic.css";
import { top100Stocks, topETFs, topMutualFunds } from "@/data/top-stocks";
import { useMarketVerdicts } from "@/hooks/useMarketVerdicts";
import { fmtPerShare, fmtSignedPct } from "@/lib/format";
import { cn } from "@/lib/utils";

const GlassCity = lazy(() => import("@/components/hero/GlassCity"));
const POSTER = "/hero/glass-city-poster.webp";
const exactSymbols = new Set([...top100Stocks, ...topETFs, ...topMutualFunds].map((a) => a.symbol.toUpperCase()));
const EXAMPLE_TICKER = "NVDA";

function useMedia(q: string) {
  const [m, setM] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q); const on = () => setM(mq.matches); mq.addEventListener("change", on); return () => mq.removeEventListener("change", on); }, [q]);
  return m;
}

/** Example card: numbers only from the engine's cached ValuationResult; without one, the card shows no numbers. */
function ExampleCard({ visible }: { visible: boolean }) {
  const verdicts = useMarketVerdicts();
  const ticker = verdicts[EXAMPLE_TICKER] ? EXAMPLE_TICKER : Object.keys(verdicts)[0] ?? EXAMPLE_TICKER;
  const v = verdicts[ticker];
  const tone = v?.verdict === "Undervalued" ? "bg-success/15 text-success" : v?.verdict === "Overvalued" ? "bg-destructive/15 text-destructive" : "bg-secondary text-muted-foreground";
  return (
    <div data-testid="hero-example-card" aria-hidden={!visible}
      className={cn("glass-panel w-[290px] rounded-[10px] border border-border/70 bg-card/55 p-4 shadow-elevated backdrop-blur-xl transition-all duration-700",
        visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0")}>
      <p className="text-[11px] text-muted-foreground">Example: our valuation of {ticker}</p>
      <div className="mt-2 flex items-baseline justify-between">
        <Link to={`/stock/${ticker}`} tabIndex={visible ? 0 : -1} className="font-mono text-lg font-semibold text-foreground hover:text-primary">{ticker}</Link>
        {v?.verdict && <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", tone)}>{v.verdict}</span>}
      </div>
      {v ? (
        <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
          <div><dt className="text-muted-foreground">Price</dt><dd className="mt-0.5 tabular-nums text-foreground">{fmtPerShare(v.price ?? null)}</dd></div>
          <div><dt className="text-muted-foreground">Fair value</dt><dd className="hero-number mt-0.5 tabular-nums text-primary">{fmtPerShare(v.fair_value ?? null)}</dd></div>
          <div><dt className="text-muted-foreground">Upside</dt><dd className={cn("mt-0.5 tabular-nums", (v.upside ?? 0) >= 0 ? "text-success" : "text-destructive")}>{fmtSignedPct(v.upside)}</dd></div>
        </dl>
      ) : <p className="mt-3 text-xs text-muted-foreground">Our valuation appears here once it has been calculated.</p>}
      {v?.as_of && <p className="mt-3 text-[10px] text-muted-foreground">As of {new Date(v.as_of).toLocaleDateString("en-US", { dateStyle: "medium" })} · not investment advice</p>}
    </div>
  );
}

const LandingHero = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const mobile = useMedia("(max-width: 767px)");
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const section = useRef<HTMLElement>(null), headline = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  const [load3d, setLoad3d] = useState(false);
  const [active, setActive] = useState(true);
  const [cardOn, setCardOn] = useState(false);

  // Lazy-load the 3D chunk after first paint (idle), never for reduced motion.
  useEffect(() => {
    if (reduced) return;
    const start = () => setLoad3d(true);
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const id = w.requestIdleCallback ? w.requestIdleCallback(start, { timeout: 1500 }) : window.setTimeout(start, 600);
    return () => { if (!w.requestIdleCallback) clearTimeout(id); };
  }, [reduced]);

  // Pause rendering off-screen.
  useEffect(() => {
    const el = section.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setActive(e.isIntersecting));
    io.observe(el); return () => io.disconnect();
  }, []);

  // Scroll → film progress (ref only; headline styled directly; card toggles on threshold crossing).
  useEffect(() => {
    if (reduced) { setCardOn(true); return; }
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = section.current; if (!el) return;
      const r = el.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - window.innerHeight)));
      progress.current = p;
      if (headline.current) { headline.current.style.opacity = String(Math.max(0, 1 - p * 1.7)); headline.current.style.transform = `translate3d(0, ${-p * 70}px, 0)`; }
      setCardOn((on) => (p > 0.8) !== on ? p > 0.8 : on);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", on, { passive: true }); window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, [reduced]);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const search = query.trim(); if (!search) return;
    const symbol = search.toUpperCase();
    navigate(exactSymbols.has(symbol) ? `/stock/${encodeURIComponent(symbol)}` : `/markets?search=${encodeURIComponent(search)}`);
  };

  return (
    <section ref={section} className="relative isolate border-b border-border" style={{ height: reduced ? "auto" : mobile ? "120vh" : "150vh" }} aria-label="Vantage">
      <div className={cn("overflow-hidden bg-background", reduced ? "relative min-h-[640px]" : "sticky top-0 h-[100svh]")}>
        <img src={POSTER} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />
        {load3d && <Suspense fallback={null}><GlassCity progress={progress} mobile={mobile} active={active} /></Suspense>}
        <div className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(90deg, hsl(var(--background) / 0.92) 0%, hsl(var(--background) / 0.6) 38%, transparent 70%), linear-gradient(0deg, hsl(var(--background) / 0.85), transparent 30%)" }} />

        <div className="container relative z-10 flex h-full flex-col justify-center px-4 py-16 md:px-6">
          <div className="max-w-[620px]">
            <div ref={headline} style={{ willChange: "transform, opacity" }}>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-primary">Vantage</p>
              <h1 className="mt-3 text-[40px] font-semibold leading-[1.02] tracking-[-0.035em] md:text-[64px]">
                Know what it's <span className="font-normal italic tracking-normal" style={{ fontFamily: "'Instrument Serif', serif" }}>worth</span>.
              </h1>
              <p className="mt-5 max-w-[540px] text-sm leading-6 text-muted-foreground md:text-[15px]">
                Live markets, our own valuation of every stock, and Wall Street targets, explained in plain English.
              </p>
            </div>
            <form onSubmit={submitSearch} className="relative mt-7 max-w-[520px]" role="search">
              <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 z-10 h-5 w-5 -translate-y-1/2 text-primary" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search any ticker" aria-label="Search any ticker" autoComplete="off"
                className="h-14 w-full rounded-lg border border-border bg-background/60 pl-12 pr-20 text-base text-foreground shadow-elevated outline-none backdrop-blur-xl transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/25" />
              <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-border bg-card px-2 py-1 font-sans text-[11px] font-medium text-muted-foreground">Enter</kbd>
            </form>
            <Link to="/methodology" className="mt-4 inline-flex text-sm font-medium text-primary underline-offset-4 hover:text-primary-hover hover:underline">How we value stocks</Link>
          </div>
        </div>

        <div className={cn("absolute z-10", mobile || reduced ? "bottom-6 left-4 right-4 flex justify-center md:left-auto md:right-10 md:justify-end" : "right-[8%] top-[30%]")}>
          <ExampleCard visible={cardOn} />
        </div>
      </div>
    </section>
  );
};

export default LandingHero;
