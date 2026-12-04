import { describe, expect, test } from "bun:test";
import { CURATED_PEERS, curatedPeersFor } from "./curated-peers.ts";

describe("curated peer sets", () => {
  test("every set has at least 5 distinct peers, never itself, and a rationale", () => {
    for (const [ticker, s] of Object.entries(CURATED_PEERS)) {
      expect(s.peers.length).toBeGreaterThanOrEqual(5);
      expect(new Set(s.peers).size).toBe(s.peers.length);
      expect(s.peers).not.toContain(ticker);
      expect(s.peers.every(p => /^[A-Z][A-Z.-]{0,5}$/.test(p))).toBe(true);
      expect(s.rationale.length).toBeGreaterThan(10);
    }
  });
  test("lookup is case-insensitive and returns null when there is no set", () => {
    expect(curatedPeersFor("aapl")!.peers).toContain("MSFT");
    expect(curatedPeersFor("ZZZZ")).toBeNull();
  });
});
