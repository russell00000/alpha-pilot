import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { Reveal, RevealItem } from "@/components/motion/Reveal";

const items = [
  { n: "01", title: "Valuation", text: "Fair value from peer multiples and exit multiples, checked against a DCF.", to: "/markets" },
  { n: "02", title: "Research", text: "Screen stocks and read quotes, charts and filings.", to: "/screener" },
  { n: "03", title: "Portfolio", text: "Track holdings and review allocation and risk.", to: "/portfolio" },
];

/** The three main areas of the site as quiet cards. */
const QuickActions = () => (
  <Reveal className="grid grid-cols-1 gap-4 md:grid-cols-3">
    {items.map((item) => (
      <RevealItem key={item.title} className="h-full">
        <Link to={item.to} className="r-widget group flex h-full flex-col px-6 py-5 transition-colors hover:border-white/15 hover:bg-[#101113]">
          <div className="flex items-center justify-between">
            <span className="r-mono text-[12px]">{item.n}</span>
            <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
          </div>
          <p className="mt-6 text-lg font-semibold tracking-[-0.01em] text-foreground">{item.title}</p>
          <p className="r-body mt-1.5 text-[0.9375rem]">{item.text}</p>
        </Link>
      </RevealItem>
    ))}
  </Reveal>
);

export default QuickActions;
