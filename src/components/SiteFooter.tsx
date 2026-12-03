import { Link } from "react-router-dom";

/** Shared footer shown on every page. */
const SiteFooter = () => (
  <footer className="border-t border-border bg-card pb-16 md:pb-0">
    <div className="container px-4 md:px-6 py-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3 text-xs text-muted-foreground">
      <div className="space-y-1">
        <p>For educational purposes only. Not investment advice.</p>
        <p>Financials: SEC EDGAR. Prices may be delayed.</p>
      </div>
      <nav aria-label="Footer" className="flex items-center gap-5">
        <Link to="/methodology" className="hover:text-foreground">Methodology</Link>
        <Link to="/terms" className="hover:text-foreground">Terms</Link>
        <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
      </nav>
    </div>
  </footer>
);

export default SiteFooter;
