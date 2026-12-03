import { Link } from "react-router-dom";

const items = [
  { title: "Valuation", text: "Run a DCF model from SEC filings and compare it with peers.", to: "/markets" },
  { title: "Research", text: "Screen stocks and read quotes, charts and ratings.", to: "/screener" },
  { title: "Portfolio", text: "Track holdings and review allocation and risk.", to: "/portfolio" },
];

/** Compact three-column list of the main areas of the site. */
const QuickActions = () => (
  <div className="grid grid-cols-1 divide-y divide-border rounded-md border border-border bg-card md:grid-cols-3 md:divide-x md:divide-y-0">
    {items.map((item) => (
      <Link key={item.title} to={item.to} className="block px-4 py-3 hover:bg-muted/50">
        <p className="text-sm font-semibold text-primary">{item.title}</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{item.text}</p>
      </Link>
    ))}
  </div>
);

export default QuickActions;
