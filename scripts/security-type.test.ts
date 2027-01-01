import { expect, test } from "bun:test";
import { securityType } from "../src/lib/securityType";

test("a listing can render before a quote and takes priority over misclassified quotes", () => {
  expect(securityType("BRK.B", "stock")).toBe("stock");
  expect(securityType("IWM", "etf", "stock")).toBe("etf");
  expect(securityType("FUND", "mutual_fund", "stock")).toBe("mutual_fund");
});
test("failed lookups never default to a company", () => {
  expect(securityType("UNKNOWN")).toBeNull();
  expect(securityType("SPY")).toBe("etf");
  expect(securityType("QQQ", null, "stock")).toBe("etf");
  expect(securityType("BTC", null, "crypto")).toBe("crypto");
});
