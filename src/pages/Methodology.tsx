import Header from "@/components/Header";

const sections: { title: string; body: string[] }[] = [
  { title: "Our approach", body: [
    "We estimate what a company's shares are worth from its own reported results, compare that with today's market price, and explain the gap in plain English. Every number comes from real filings or market data; when something is missing we say so rather than guess.",
  ] },
  { title: "How we classify companies", body: [
    "Different businesses need different tools, so we first decide what kind of company we are looking at: a fast grower, a still-unprofitable grower, a steady compounder, a mature business, a cyclical company whose profits swing with its industry, a bank or financial firm, or a real-estate investment trust.",
    "We look at the company's history — how fast revenue has grown, how steady its profit margins have been, and whether it generates cash — together with its industry. Cyclical businesses are recognised before fast growers, so a boom year is never mistaken for permanent growth.",
  ] },
  { title: "Which methods we use", body: [
    "Market-based valuation comes first: the prices investors pay for similar companies capture a lot that no forecast can. We look at how the market values a carefully chosen group of peers relative to their earnings, cash profits and sales, adjust for how fast each grows and how profitable it is, and apply that to the company. We also compare with the company's own typical valuation over recent years.",
    "Discounted cash flow is our cross-check: we project the cash the business can generate and translate it into today's value, using a market-implied equity risk premium. Most companies get a longer projection that gradually settles to a modest long-term growth rate, and we show what growth today's price implies.",
    "Banks and financial firms are valued on earnings and book value instead of cash flow, and real-estate trusts on the cash their properties produce. For cyclical companies we pair average, mid-cycle profits with average, through-cycle valuations, never peak ones.",
  ] },
  { title: "How we blend them", body: [
    "When forecasts are available, our standard starting mix for fair value is 40% forward EV/EBITDA, 30% forward P/E, 20% discounted cash flow and 10% historical multiples. Industrials lean toward EBITDA, consumer staples toward earnings, and software toward earnings and free cash flow. We redistribute unavailable weights among eligible methods. Banks use book value and earnings, REITs use FFO and book value, and loss-making growth companies use sales. Cyclicals retain normalized mid-cycle values.",
    "We time-weight current and next fiscal-year revenue and EPS estimates. Projected EBITDA and free cash flow assume constant trailing margins. Each peer multiple uses the same horizon as its company metric. After excluding outliers, at least four peers are required. We adjust peer multiples for forecast revenue growth and EBITDA margin outside financials. The geometric blend retains more of the company’s own multiple when peer counts are low or growth, EBITDA margins and cash flow margins differ. If forecast EPS times diluted shares exceeds projected EBITDA, we halve the starting EBITDA weight when blending it with earnings. Enterprise value is adjusted for net claims before division by diluted shares.",
    "The 12-month peer estimate rolls the forward metrics ahead one year. Beyond the last fiscal estimate we halve the logarithmic growth rate. We count less similar peers as fractional observations and blend the resulting group with the company’s current multiple. Four effective peers receive half the weight. A comparable, recent series of consecutive annual EV/EBITDA multiples can contribute 10% of the target. We apply the historical median to the next 12 months of EBITDA because those results will be trailing at the target date. This component is excluded when it differs from the peer estimate by more than 40%. If dated estimates are insufficient, legacy comparisons may use trailing metrics and a forward P/E fallback. A move over 40% requires at least two projected methods within 15% of one another, five analyst opinions and support from the analyst range or mean. Estimates more than 40% from consensus are withheld.",
  ] },
  { title: "Scenarios", body: [
    "Alongside our base case we show a more pessimistic and a more optimistic scenario with their main assumptions, such as growth, margins and the rate used to value future cash. These are possibilities, not predictions.",
  ] },
  { title: "Confidence and verdict", body: [
    "We call a stock Undervalued, Fairly valued or Overvalued by comparing our fair value with the current price. Our confidence reflects how complete the data is, how closely the methods agree, and how much of the value depends on the distant future. We also check what growth today's price implies and lower confidence when that differs sharply from our view. When a result for a large company is far from both the market price and analysts' views, we review it before publishing a verdict.",
  ] },
  { title: "Data sources", body: [
    "Company financials come from annual reports filed with the SEC. Prices and peer data come from market-data providers, and interest rates from the U.S. Treasury. Prices may be delayed.",
  ] },
];

const Methodology = () => (
  <div className="min-h-screen bg-background">
    <Header />
    <main className="container max-w-3xl px-4 py-10 md:px-6">
      <h1>Methodology</h1>
      <p className="mt-3 text-sm text-muted-foreground">A plain-English overview of how we value companies.</p>
      <div className="mt-8 space-y-8">
        {sections.map((s) => (
          <section key={s.title}>
            <h2 className="text-lg font-semibold text-foreground">{s.title}</h2>
            <div className="mt-2 space-y-3 text-sm leading-relaxed text-muted-foreground">{s.body.map((p) => <p key={p}>{p}</p>)}</div>
          </section>
        ))}
      </div>
      <p className="mt-10 text-xs text-muted-foreground">For educational purposes only. Not investment advice.</p>
    </main>
  </div>
);

export default Methodology;
