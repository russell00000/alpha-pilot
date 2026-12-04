import { FormEvent, Suspense, lazy, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Search } from "lucide-react";
import { Badge, DisplayTitle, Pill, TypeMono, delay, useReveal } from "@/components/relay/kit";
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
  const tone = v?.verdict === "Undervalued" ? "text-success" : v?.verdict === "Overvalued" ? "text-destructive" : "text-muted-foreground";
  return (
    <div data-testid="hero-example-card" aria-hidden={!visible}
      className={cn("r-widget r-widget-glass w-[320px] p-5 transition-all duration-700", visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0")}>
      <div className="flex items-center justify-between">
        <span className="r-mono">Our valuation · {ticker}</span>
        {v?.verdict && <span className={cn("r-mono", tone)}>{v.verdict}</span>}
      </div>
      {v ? (
        <>
          <p className="mt-5 text-[2.5rem] font-semibold leading-none tracking-[-0.04em] tabular-nums text-foreground">{fmtPerShare(v.fair_value ?? null)}</p>
          <p className="r-mono mt-2">fair value per share</p>
          <div className="r-rule mt-5" />
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div><dt className="r-mono">Price</dt><dd className="r-mono-ink mt-1 text-sm">{fmtPerShare(v.price ?? null)}</dd></div>
            <div><dt className="r-mono">Upside</dt><dd className={cn("r-mono-ink mt-1 text-sm", (v.upside ?? 0) >= 0 ? "!text-success" : "!text-destructive")}>{fmtSignedPct(v.upside)}</dd></div>
          </dl>
          <Link to={`/stock/${ticker}`} tabIndex={visible ? 0 : -1} className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:text-primary">See how we valued it <ArrowRight className="h-4 w-4" /></Link>
        </>
      ) : <p className="r-body mt-4 text-sm">Our valuation appears here once it has been calculated.</p>}
      {v?.as_of && <p className="r-mono mt-4 text-[11px]">As of {new Date(v.as_of).toLocaleDateString("en-US", { dateStyle: "medium" })} · not investment advice</p>}
    </div>
  );
}

const LandingHero = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const mobile = useMedia("(max-width: 767px)");
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const section = useRef<HTMLElement>(null), headline = useRef<HTMLDivElement>(null);
  const copy = useReveal<HTMLDivElement>("0px");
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
    <section ref={section} className="relative isolate" style={{ height: reduced ? "auto" : mobile ? "120vh" : "150vh" }} aria-label="Vantage">
      <div className={cn("overflow-hidden bg-black", reduced ? "relative min-h-[640px]" : "sticky top-0 h-[100svh]")}>
        <img src={POSTER} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />
        {load3d && <Suspense fallback={null}><GlassCity progress={progress} mobile={mobile} active={active} /></Suspense>}
        <div className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(90deg, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.55) 36%, transparent 68%), linear-gradient(0deg, #000 0%, transparent 32%)" }} />

        <div ref={copy} className="r-page relative z-10 flex h-full flex-col justify-center py-16">
          <div className="max-w-[40rem]">
            <div ref={headline} style={{ willChange: "transform, opacity" }}>
              <p className="r-reveal inline-flex h-9 items-center gap-3 rounded-full border border-white/10 bg-black/40 pl-3 pr-4 backdrop-blur-md">
                <span aria-hidden className="h-1.5 w-1.5 bg-primary" />
                <TypeMono text="Peer comparables + exit multiples" className="!text-foreground/80" ms={200} />
              </p>
              <DisplayTitle as="h1" xl before="Know what it's " accent="worth" after="." className="r-reveal mt-7" style={delay(120)} />
              <p className="r-lead r-reveal mt-6 max-w-[33rem]" style={delay(240)}>
                Search any stock. See the price, our fair value and the evidence behind it, in plain English.
              </p>
            </div>
            <form onSubmit={submitSearch} className="r-reveal relative mt-9 max-w-[34rem]" style={delay(360)} role="search">
              <Search aria-hidden="true" className="pointer-events-none absolute left-5 top-1/2 z-10 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search any ticker, e.g. NVDA" aria-label="Search any ticker" autoComplete="off" className="r-input pr-36" />
              <Pill type="submit" size="sm" className="!absolute right-1.5 top-1/2 -translate-y-1/2">Value it</Pill>
            </form>
            <div className="r-reveal mt-5 flex flex-wrap items-center gap-4" style={delay(480)}>
              <Pill to="/methodology" variant="glass" size="sm">How we value stocks</Pill>
              <Badge>Not investment advice</Badge>
            </div>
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
