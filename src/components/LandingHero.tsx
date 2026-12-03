import { FormEvent, Suspense, lazy, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { top100Stocks, topETFs, topMutualFunds } from "@/data/top-stocks";

const MarketGlobe = lazy(() => import("@/components/hero/MarketGlobe"));
const exactSymbols = new Set(
  [...top100Stocks, ...topETFs, ...topMutualFunds].map((asset) => asset.symbol.toUpperCase()),
);

const GlobePlaceholder = () => (
  <div
    className="h-full min-h-[280px] w-full md:min-h-[430px]"
    style={{ background: "radial-gradient(circle at 50% 45%, hsl(var(--primary) / 0.09), transparent 62%)" }}
    aria-hidden="true"
  />
);

const LandingHero = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const search = query.trim();
    if (!search) return;
    const symbol = search.toUpperCase();
    if (exactSymbols.has(symbol)) {
      navigate(`/stock/${encodeURIComponent(symbol)}`);
      return;
    }
    navigate(`/markets?search=${encodeURIComponent(search)}`);
  };

  return (
    <section className="relative isolate overflow-hidden border-b border-border">
      <div className="container relative px-4 md:px-6">
        <div className="relative grid min-h-[590px] items-center gap-4 py-10 md:min-h-[540px] md:grid-cols-[minmax(0,1.05fr)_minmax(380px,0.95fr)] md:py-12">
          <div className="relative z-10 mt-[235px] max-w-[650px] md:mt-0">
            <p className="text-xs font-medium text-primary">Vantage</p>
            <h1 className="mt-3 text-[32px] font-semibold leading-[1.08] tracking-[-0.035em] md:text-[48px]">
              See what a stock is worth, not just what it costs.
            </h1>
            <p className="mt-5 max-w-[590px] text-sm leading-6 text-muted-foreground md:text-[15px]">
              Live markets, our own valuation of every stock, and Wall Street targets, explained in plain English.
            </p>

            <form onSubmit={submitSearch} className="relative mt-7 max-w-[560px]" role="search">
              <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 z-10 h-5 w-5 -translate-y-1/2 text-primary" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search any ticker"
                aria-label="Search any ticker"
                autoComplete="off"
                className="h-14 w-full rounded-lg border border-border bg-background/70 pl-12 pr-20 text-base text-foreground shadow-elevated outline-none backdrop-blur-xl transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/25"
              />
              <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-border bg-card px-2 py-1 font-sans text-[11px] font-medium text-muted-foreground">
                Enter
              </kbd>
            </form>
            <Link
              to="/methodology"
              className="mt-4 inline-flex text-sm font-medium text-primary underline-offset-4 hover:text-primary-hover hover:underline"
            >
              How we value stocks
            </Link>
          </div>

          <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[310px] opacity-45 md:-right-24 md:left-auto md:top-1/2 md:z-0 md:h-[500px] md:w-[650px] md:-translate-y-1/2 md:opacity-100 lg:-right-36 lg:w-[720px]">
            <Suspense fallback={<GlobePlaceholder />}>
              <MarketGlobe />
            </Suspense>
          </div>
        </div>
      </div>
    </section>
  );
};

export default LandingHero;
