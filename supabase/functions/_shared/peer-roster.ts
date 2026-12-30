// Only candidate symbols are reusable. Pricing inputs, eligibility and weights
// are recomputed. Invalidate on an issuer event or a change in screen rules.
export type Roster = {
  sic: number | null;
  sectorScreen: boolean;
  company: string[];
  industry: string[];
  sector: string[];
};
export function reusableRoster(value: unknown, stamp: string | null, now: number,
  sic: number | null, sectorScreen: boolean, priority: boolean): value is Roster {
  const age = stamp ? now - Date.parse(stamp) : NaN;
  if (priority || !Number.isFinite(age) || age < 0 || age >= 72 * 3600000 || !value) return false;
  const r = value as Roster;
  return r.sic === sic && r.sectorScreen === sectorScreen &&
    [r.company,r.industry,r.sector].every(group => Array.isArray(group) &&
      group.every(t => typeof t === "string" && /^[A-Z0-9][A-Z0-9.-]{0,14}$/.test(t))) &&
    r.company.length + r.industry.length + r.sector.length >= 4;
}
