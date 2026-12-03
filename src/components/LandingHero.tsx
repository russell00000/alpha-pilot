import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

/** Plain, left-aligned homepage introduction. */
const LandingHero = () => (
  <section className="border-b border-border bg-card">
    <div className="container px-4 md:px-6 py-12 md:py-16">
      <div className="max-w-2xl">
        <p className="text-xs font-medium text-muted-foreground">Vantage</p>
        <h1 className="mt-2 text-foreground">Company valuation and market research</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Build a discounted cash flow model from SEC filings, check it against peers, and see how sensitive the value is to your assumptions.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Button asChild>
            <Link to="/markets">Open DCF model</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link to="/auth">Sign in</Link>
          </Button>
        </div>
      </div>
    </div>
  </section>
);

export default LandingHero;
