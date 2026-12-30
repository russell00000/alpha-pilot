export class BudgetWait extends Error {
  constructor() { super("Validation request budget reserved"); this.name="BudgetWait"; }
}
export type Feed = "market" | "estimates" | "chart";
export function budgetGuard(claim:(feed: Feed)=>Promise<boolean>) {
  let exhausted = false;
  return async (feed: Feed) => {
    if (exhausted || !await claim(feed)) {
      exhausted = true;
      throw new BudgetWait();
    }
  };
}
export function afterEvent(stamp: string | null, invalidated?: string | null) {
  return invalidated == null || (stamp !== null && Date.parse(stamp)>Date.parse(invalidated));
}
export function freshInput(stamp: string | null, now: number, invalidated?: string | null) {
  const age = stamp ? now-Date.parse(stamp) : NaN;
  return afterEvent(stamp,invalidated) && age >= 0 && age < 6*3600000;
}
