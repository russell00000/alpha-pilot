/**
 * Curated peer sets, versioned in code so every change is reviewed and tested.
 * Order of precedence in the valuation function: user override > peer_sets table row > this list > automated screen.
 * A curated set skips the size and gross-margin screens but still goes through the 1.5×IQR outlier fences,
 * so one odd multiple never sets fair value.
 *
 * Rule for adding a set: name the companies an analyst covering the stock would compare it with (same business
 * model and scale), US-listed or with US listings Finnhub covers, at least 5 names, and a one-line rationale.
 */
export interface CuratedPeerSet { peers: string[]; rationale: string; updated_at: string }

const UPDATED = "2026-12-04";
const set = (peers: string, rationale: string): CuratedPeerSet => ({ peers: peers.split(",").map(s => s.trim()), rationale, updated_at: UPDATED });

export const CURATED_PEERS: Record<string, CuratedPeerSet> = {
  AAPL: set("MSFT,GOOGL,META,AMZN,NVDA,AVGO", "mega-cap platform technology (hardware makers price on far lower, commodity multiples)"),
  MSFT: set("AAPL,GOOGL,META,AMZN,ORCL,CRM,ADBE", "mega-cap software and cloud platforms"),
  GOOGL: set("META,MSFT,AMZN,AAPL,NFLX", "digital advertising and consumer platforms"),
  META: set("GOOGL,MSFT,AMZN,AAPL,NFLX", "digital advertising and consumer platforms"),
  AMZN: set("MSFT,GOOGL,META,WMT,COST,AAPL", "platform retail and cloud"),
  AMD: set("NVDA,AVGO,QCOM,INTC,MRVL,TXN,ADI", "large-cap semiconductor designers"),
  XOM: set("CVX,SHEL,TTE,BP,COP,EOG", "integrated oil majors and large producers"),
  CVX: set("XOM,SHEL,TTE,BP,COP,EOG", "integrated oil majors and large producers"),
  JPM: set("BAC,WFC,C,PNC,TFC,USB", "US money-center and large universal banks"),
  BAC: set("JPM,WFC,C,USB,PNC,TFC,MTB,FITB", "large US banks"),
  JNJ: set("MRK,PFE,ABBV,BMY,AMGN,NVS,AZN", "large-cap diversified pharma"),
  PG: set("KO,PEP,CL,KMB,UL,MDLZ", "global consumer staples"),
  KO: set("PEP,KDP,MNST,PG,MDLZ", "beverages and consumer staples"),
};

export function curatedPeersFor(ticker: string): CuratedPeerSet | null {
  const s = CURATED_PEERS[ticker.toUpperCase()];
  return s ? { ...s, peers: s.peers.filter(p => p !== ticker.toUpperCase()) } : null;
}
