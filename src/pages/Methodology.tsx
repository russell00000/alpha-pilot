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
    "For eligible stocks, we assume half the gap between the company’s forward P/E and the adjusted peer multiple closes in logarithmic terms. This geometric mean retains part of a premium or discount. It makes the earnings valuation partly dependent on the market price. Analyst targets are checks, not inputs to that average.",
    "For mature companies and steady compounders, direct peer comparisons start at 70%, a discounted forward earnings estimate at 15% and exit-multiple DCF at 15%. We emphasize earnings for steady businesses and EV/EBITDA when net claims are high relative to EBITDA. For cyclical businesses, mid-cycle peer values start at 80% and DCF at 20%. If a method lacks reliable data, or fails one of our sanity checks, it is left out and the others share its weight. You can always see which methods were used, what each said, and how much each counted.",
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
