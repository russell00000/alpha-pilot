import { FormEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Search } from "lucide-react";
import { Badge, DisplayTitle, Pill, TypeMono, delay, useReveal } from "@/components/relay/kit";
import "@fontsource/instrument-serif/400-italic.css";
import { top100Stocks, topETFs, topMutualFunds } from "@/data/top-stocks";
import { useMarketVerdicts } from "@/hooks/useMarketVerdicts";
import { fmtPerShare, fmtSignedPct } from "@/lib/format";
import { cn } from "@/lib/utils";

import { INTRO } from "@/components/intro/intro-config";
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
  // Show a stock whose valuation is finished (a fair value and a verdict), preferring the default example
  const ready = (t: string) => verdicts[t]?.fair_value != null && ["Undervalued", "Fairly valued", "Overvalued"].includes(verdicts[t]?.verdict ?? "");
  const ticker = ready(EXAMPLE_TICKER) ? EXAMPLE_TICKER : Object.keys(verdicts).find(ready) ?? EXAMPLE_TICKER;
  const v = verdicts[ticker];
  if (!ready(ticker)) return null; // no finished valuation to show yet: keep the hero clean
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

/** Homepage hero: the skyline the intro film ends on (video loop when available, else the still with a slow drift). */
const LandingHero = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const mobile = useMedia("(max-width: 767px)");
  const copy = useReveal<HTMLDivElement>("0px");
  // The skyline fills the whole first screen, under the nav and ticker, so it lines up exactly with the intro
  // film's final frame (no shift at the hand-off).
  const hero = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = hero.current; if (!el) return;
    const fit = () => { el.style.marginTop = "0px"; const top = el.getBoundingClientRect().top + window.scrollY; el.style.marginTop = `-${top}px`; };
    fit(); window.addEventListener("resize", fit); return () => window.removeEventListener("resize", fit);
  }, []);
  const [cardOn, setCardOn] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setCardOn(true), 900); return () => clearTimeout(t); }, []);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const search = query.trim(); if (!search) return;
    const symbol = search.toUpperCase();
    navigate(exactSymbols.has(symbol) ? `/stock/${encodeURIComponent(symbol)}` : `/markets?search=${encodeURIComponent(search)}`);
  };

  return (
    <section ref={hero} className="r-hero relative isolate h-[100svh] min-h-[640px] overflow-hidden bg-black" aria-label="Vantage">
      {INTRO.skyline.video
        ? <video className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: `${INTRO.film.focusX * 100}% 50%` }} src={INTRO.skyline.video} poster={INTRO.skyline.image} autoPlay muted loop playsInline aria-hidden="true" />
        : <img src={INTRO.skyline.image} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: `${INTRO.film.focusX * 100}% 50%` }} />}
      <div className="pointer-events-none absolute inset-0" style={{ background: INTRO.skyline.shade }} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3" style={{ background: "linear-gradient(0deg, #000, transparent)" }} />

      <div ref={copy} className="r-arrive r-page relative z-10 flex h-full flex-col justify-center py-16">
        <div className="max-w-[40rem]">
          <p className="r-reveal inline-flex h-9 items-center gap-3 rounded-full border border-white/10 bg-black/55 pl-3 pr-4">
            <span aria-hidden className="h-1.5 w-1.5 bg-primary" />
            <TypeMono text="Peer comparables + exit multiples" className="!text-foreground/80" ms={200} />
          </p>
          <DisplayTitle as="h1" xl before="Search a stock. See what it's " accent="worth" after="." className="r-reveal mt-7" style={delay(120)} />
          <p className="r-lead r-reveal mt-6 max-w-[33rem]" style={delay(240)}>
            Our fair value next to the price, with the evidence behind it, in plain English.
          </p>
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

      {/* Only beside the copy when there is room for both; narrower screens keep the hero clear */}
      <div className={cn("r-arrive absolute z-10", mobile ? "hidden" : "right-[5%] top-[30%] hidden min-[1200px]:block")}>
        <ExampleCard visible={cardOn} />
      </div>
    </section>
  );
};

export default LandingHero;
