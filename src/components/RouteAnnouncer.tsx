import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

/**
 * Every route shared one document title, so browser tabs, history entries and
 * bookmarks were indistinguishable, and a screen reader was told nothing when
 * navigation changed the page under it -- the usual single-page-app gap, since
 * there is no document load to announce.
 *
 * The homepage keeps the title from index.html: that one is branding and the
 * page search engines index. Every other route gets its own.
 */

const BRAND = "Vantage";

// Captured before React first renders, so it survives later updates.
const HOME_TITLE = typeof document !== "undefined" ? document.title : BRAND;

const NAMES: Record<string, string> = {
  "/markets": "Markets",
  "/screener": "Screener",
  "/portfolio": "Portfolio",
  "/chat": "Chat",
  "/terms": "Terms of service",
  "/privacy": "Privacy",
  "/auth": "Sign in",
  "/alerts": "Price alerts",
  "/practice": "Practice",
  "/practice/risk": "Practice risk",
  "/analysis": "Portfolio analysis",
  "/methodology": "Methodology",
  "/admin/philosophy": "Admin — philosophy",
  "/admin/model": "Admin — model",
};

export function pageNameFor(pathname: string): string | null {
  if (pathname === "/" || pathname === "/index") return null; // keep HOME_TITLE

  const stock = /^\/stock\/([^/]+)$/.exec(pathname);
  if (stock) return `${decodeURIComponent(stock[1]).toUpperCase()} valuation`;

  if (pathname.startsWith("/chat/")) return "Chat";

  return NAMES[pathname] ?? "Page not found";
}

export function RouteAnnouncer() {
  const { pathname } = useLocation();
  const [message, setMessage] = useState("");
  const isFirstRender = useRef(true);

  useEffect(() => {
    const name = pageNameFor(pathname);
    document.title = name ? `${name} · ${BRAND}` : HOME_TITLE;

    // The first page needs no announcement: the browser reads the title when
    // the document loads. Only a navigation inside the app is silent.
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setMessage(`${name ?? BRAND}, page loaded`);
  }, [pathname]);

  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </div>
  );
}

export default RouteAnnouncer;
