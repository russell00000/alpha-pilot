import { PEERS } from "./config.ts";
import type { PeerMetrics } from "./engine.ts";
import { isNum } from "./stats.ts";

/** A peer candidate with its source list and selection facts (gross margin as a decimal). */
export interface PeerCandidate extends PeerMetrics { gross_margin: number | null; source: "override" | "curated" | "company" | "industry" | "sector"; sic?: number | null }
export interface PeerDecision { ticker: string; source: PeerCandidate["source"]; market_cap: number | null; size_ratio: number | null;
  gross_margin: number | null; included: boolean; reason: string | null }
export interface PeerSelection { peers: PeerCandidate[]; decisions: PeerDecision[]; size_band: readonly [number, number]; mega_cap: boolean; notes: string[] }

/**
 * Pure peer screen. Overrides are used as given (only unusable rows drop).
 * Otherwise company-specific peers are screened first, then the industry list
 * fills in; each candidate must sit inside the size band, and mega caps also
 * need a gross margin within PEERS.mega_cap_gross_margin_pp of the target.
 */
export const isFinancialSic = (sic: number | null | undefined) => isNum(sic) && sic >= PEERS.financial_sic[0] && sic <= PEERS.financial_sic[1] && sic !== PEERS.reit_sic;
/**
 * Financial targets: a screened peer must share the target's 3-digit SIC
 * industry group (602x commercial banks for JPM); if fewer than
 * PEERS.min_multiples qualify, widen to SIC 6000–6099 (banks) only.
 * Payment networks, insurers and conglomerates never qualify.
 */
export function financialSicGate(targetSic: number, candidates: PeerCandidate[]) {
  const group = Math.floor(targetSic / 10);
  const same = candidates.filter(c => isNum(c.sic) && Math.floor(c.sic / 10) === group);
  const widened = targetSic >= PEERS.bank_sic[0] && targetSic <= PEERS.bank_sic[1] && same.length < PEERS.min_multiples;
  const allowed = new Set((widened ? candidates.filter(c => isNum(c.sic) && c.sic >= PEERS.bank_sic[0] && c.sic <= PEERS.bank_sic[1]) : same).map(c => c.ticker));
  const reason = (c: PeerCandidate) => !isNum(c.sic) ? "SEC SIC code unavailable (required for financial peers)"
    : widened ? `SIC ${c.sic} outside banks (${PEERS.bank_sic[0]}–${PEERS.bank_sic[1]})` : `SIC ${c.sic} outside target industry group ${group}x`;
  return { allowed, widened, group, reason };
}
export function selectPeers(target: { ticker: string; market_cap: number | null; gross_margin: number | null; sic?: number | null },
  candidates: PeerCandidate[], mode: boolean | "override" | "curated" | "screen" = "screen", curatedRationale?: string): PeerSelection {
  const unscreened = mode === true || mode === "override" || mode === "curated";
  const override = unscreened;
  const gate = !unscreened && isFinancialSic(target.sic) ? financialSicGate(target.sic as number, candidates) : null;
  const cap = target.market_cap;
  const mega = isNum(cap) && cap > PEERS.mega_cap_threshold;
  const band = mega ? PEERS.mega_cap_size_band : PEERS.size_band;
  const decisions: PeerDecision[] = [], peers: PeerCandidate[] = [], seen = new Set<string>([target.ticker]);
  for (const c of candidates) {
    if (seen.has(c.ticker)) continue;
    seen.add(c.ticker);
    const ratio = isNum(cap) && isNum(c.market_cap) && cap > 0 ? c.market_cap / cap : null;
    let reason: string | null = null;
    if (!override) {
      if (ratio === null) reason = "Market cap unavailable";
      else if (ratio < band[0] || ratio > band[1]) reason = `Market cap ${ratio.toFixed(2)}× target, outside ${band[0]}×–${band[1]}×`;
      else if (gate && !gate.allowed.has(c.ticker)) reason = gate.reason(c);
      // Sector-wide candidates (mega caps) must share the target's 2-digit SIC major group, so software never values a chipmaker.
      else if (!gate && c.source === "sector") {
        if (!isNum(target.sic)) reason = "Target SEC SIC code unavailable (required for sector-wide peers)";
        else if (!isNum(c.sic)) reason = "SEC SIC code unavailable (required for sector-wide peers)";
        else if (Math.floor(c.sic / 100) !== Math.floor(target.sic / 100)) reason = `SIC ${c.sic} outside target major group ${Math.floor(target.sic / 100)}xx (sector-wide peer)`;
      }
      if (reason === null && mega && isNum(target.gross_margin)) {
        if (!isNum(c.gross_margin)) reason = "Gross margin unavailable (required for mega-cap peers)";
        else if (Math.abs(c.gross_margin - target.gross_margin) > PEERS.mega_cap_gross_margin_pp)
          reason = `Gross margin ${(c.gross_margin * 100).toFixed(1)}% vs target ${(target.gross_margin * 100).toFixed(1)}%, more than ${PEERS.mega_cap_gross_margin_pp * 100}pp apart`;
      }
    }
    const included = reason === null && peers.length < PEERS.max_peers;
    if (reason === null && !included) reason = `Peer limit of ${PEERS.max_peers} reached`;
    decisions.push({ ticker: c.ticker, source: c.source, market_cap: c.market_cap, size_ratio: ratio, gross_margin: c.gross_margin, included, reason });
    if (included) peers.push(c);
  }
  // Non-mega caps: when the 0.2×–5× band leaves too few, widen to the mega-cap band (noted).
  let widened = false;
  if (!override && !mega && peers.length < PEERS.min_multiples) {
    const wide = PEERS.mega_cap_size_band;
    for (const d of decisions) {
      if ((gate && !gate.allowed.has(d.ticker)) || d.included || d.size_ratio === null || d.size_ratio < wide[0] || d.size_ratio > wide[1] || peers.length >= PEERS.min_multiples + 2) continue;
      d.included = true; d.reason = `Added: band widened to ${wide[0]}×–${wide[1]}× because fewer than ${PEERS.min_multiples} peers fit ${band[0]}×–${band[1]}×`;
      peers.push(candidates.find(c => c.ticker === d.ticker)!); widened = true;
    }
  }
  const notes = mode === "curated"
    ? [`Curated peer set: ${candidates.map(c => c.ticker).join(", ")} (${curatedRationale ?? "no rationale"}). Size and margin screens not applied; outlier removal still applies.`]
    : override
    ? [`Peers set by override: ${candidates.map(c => c.ticker).join(", ")}. Size and margin screens not applied.`]
    : [`Screen: market cap ${band[0]}×–${band[1]}× target${mega ? `, gross margin within ${PEERS.mega_cap_gross_margin_pp * 100}pp when the target reports one (mega cap > $${PEERS.mega_cap_threshold / 1e9}B)` : ""}; company-specific peers first, then industry${mega ? " and sector" : ""} lists.`];
  if (gate) notes.push(gate.widened ? `Financial peers: fewer than ${PEERS.min_multiples} shared SIC group ${gate.group}x, so the screen widened to banks (SIC ${PEERS.bank_sic[0]}–${PEERS.bank_sic[1]}) only.` : `Financial peers restricted to SIC industry group ${gate.group}x.`);
  if (widened) notes.push(`Fewer than ${PEERS.min_multiples} peers fit ${band[0]}×–${band[1]}×; closest company-specific peers within ${PEERS.mega_cap_size_band[0]}×–${PEERS.mega_cap_size_band[1]}× were added.`);
  if (peers.length < PEERS.min_multiples) notes.push(`Only ${peers.length} peers passed the screen; comps methods need at least ${PEERS.min_multiples} usable multiples after outlier removal and will be dropped.`);
  return { peers, decisions, size_band: band, mega_cap: mega, notes };
}

// A full company panel cannot be displaced by subsequent groups. Financial
// screens depend on the whole SIC distribution, so always load those groups.
export function companyPanelFull(target: Parameters<typeof selectPeers>[0], company: PeerCandidate[]) {
  return company.length >= PEERS.max_peers && !isFinancialSic(target.sic) &&
    selectPeers(target, company).peers.length === PEERS.max_peers;
}
