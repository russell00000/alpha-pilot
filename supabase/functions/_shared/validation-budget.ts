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
export function freshInput(stamp: string | null, now: number) {
  const age = stamp ? now-Date.parse(stamp) : NaN;
  return age >= 0 && age < 6*3600000;
}
