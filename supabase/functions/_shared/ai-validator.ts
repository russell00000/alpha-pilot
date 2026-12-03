// Pure validator: every number in AI text must come from the input facts; no ratings, targets or other verdict wording.
export interface NumToken { raw: string; value: number; decimals: number; unit: "%" | "x" | "$" | ""; scale: number }

const TOKEN = /(?<![\w.])([+\-−]?)(\$?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:\s?(%|x|×)(?![A-Za-z])|\s?(trillion|billion|million|bn|T|B|M)(?![A-Za-z]))?/g;
const SCALE: Record<string, number> = { trillion: 1e12, T: 1e12, billion: 1e9, bn: 1e9, B: 1e9, million: 1e6, M: 1e6 };

export function extractNumbers(text: string): NumToken[] {
  const out: NumToken[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const int = m[3].replace(/,/g, ""), frac = m[4] ?? "";
    const value = Number(`${int}${frac ? "." + frac : ""}`) * (m[1] === "-" || m[1] === "−" ? -1 : 1);
    const unit = m[5] === "%" ? "%" : m[5] ? "x" : m[2] ? "$" : "";
    out.push({ raw: m[0].trim(), value, decimals: frac.length, unit, scale: m[6] ? SCALE[m[6]] : 1 });
  }
  return out;
}

/** Every number in the facts: raw numeric leaves plus numbers written inside strings. */
export function allowedNumbers(facts: unknown): number[] {
  const out: number[] = [];
  const walk = (x: unknown) => {
    if (typeof x === "number" && Number.isFinite(x)) out.push(x);
    else if (typeof x === "string") for (const t of extractNumbers(x)) out.push(t.value * t.scale, ...(t.unit === "%" ? [t.value / 100] : []));
    else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") Object.values(x).forEach(walk);
  };
  walk(facts);
  return out;
}

const close = (a: number, b: number, decimals: number) => Math.abs(a - b) <= 0.5 * 10 ** -decimals + 1e-9;

export function numberAllowed(t: NumToken, allowed: number[]): boolean {
  // Small counts like "5-year", "12-month", "3 methods" are wording, not data.
  if (t.unit === "" && t.scale === 1 && t.decimals === 0 && Math.abs(t.value) <= 12) return true;
  const target = Math.abs(t.value);
  return allowed.some((a0) => {
    const a = Math.abs(a0);
    const candidates = t.scale !== 1 ? [a / t.scale] : t.unit === "%" ? [a * 100, a] : [a];
    return candidates.some((c) => close(c, target, t.decimals));
  });
}

const RATING = /\b(strong\s+buy|strong\s+sell|buy|sell|hold|outperform|underperform|overweight|underweight)\b/i;
const TARGET = /\bprice\s+targets?\b|\bour\s+target\b|\btarget\s+price\b/i;
const GUARANTEE = /\bguarantee[sd]?\b|\brisk[- ]free\s+return\b|\bcan'?t\s+lose\b/i;
const VERDICT_WORDS = /\b(undervalued|overvalued|fairly\s+valued)\b/gi;

export interface SentenceIssue { sentence: string; problems: string[] }

export function sentenceProblems(sentence: string, allowed: number[], verdict: string, analystTargetsPresent: boolean): string[] {
  const problems: string[] = [];
  for (const t of extractNumbers(sentence)) if (!numberAllowed(t, allowed)) problems.push(`number "${t.raw}" is not in the input data`);
  const r = sentence.match(RATING);
  if (r) problems.push(`uses rating word "${r[0]}"`);
  if (TARGET.test(sentence) && !analystTargetsPresent) problems.push("mentions a price target, but none is in the input");
  if (GUARANTEE.test(sentence)) problems.push("implies a guarantee");
  for (const m of sentence.matchAll(VERDICT_WORDS)) {
    if (m[0].replace(/\s+/g, " ").toLowerCase() !== verdict.toLowerCase()) problems.push(`verdict wording "${m[0]}" differs from our verdict "${verdict}"`);
  }
  return problems;
}

export const splitSentences = (text: string) => text.split(/(?<=[.!?])\s+(?=["'(\[$A-Z0-9])/).map((s) => s.trim()).filter(Boolean);

export interface AnalysisSections {
  summary: string; bull_case: string[]; bear_case: string[]; key_drivers_and_risks: string[];
  what_the_valuation_assumes: string[]; what_would_change_our_view: string[];
}
export const LIST_KEYS = ["bull_case", "bear_case", "key_drivers_and_risks", "what_the_valuation_assumes", "what_would_change_our_view"] as const;

export function coerceSections(raw: unknown): AnalysisSections | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.summary !== "string") return null;
  const list = (x: unknown) => Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, 6) : [];
  return { summary: o.summary, ...Object.fromEntries(LIST_KEYS.map((k) => [k, list(o[k])])) } as AnalysisSections;
}

export function validateSections(s: AnalysisSections, allowed: number[], verdict: string, targetsPresent: boolean): SentenceIssue[] {
  const texts = [s.summary, ...LIST_KEYS.flatMap((k) => s[k])];
  return texts.flatMap(splitSentences).map((sentence) => ({ sentence, problems: sentenceProblems(sentence, allowed, verdict, targetsPresent) }))
    .filter((i) => i.problems.length > 0);
}

/** Removes every sentence with a problem; empties list items that lose all sentences. */
export function dropOffending(s: AnalysisSections, allowed: number[], verdict: string, targetsPresent: boolean): { sections: AnalysisSections; dropped: string[] } {
  const dropped: string[] = [];
  const clean = (text: string) => splitSentences(text).filter((sentence) => {
    const bad = sentenceProblems(sentence, allowed, verdict, targetsPresent).length > 0;
    if (bad) dropped.push(sentence);
    return !bad;
  }).join(" ");
  const out = { summary: clean(s.summary) } as AnalysisSections;
  for (const k of LIST_KEYS) out[k] = s[k].map(clean).filter(Boolean);
  return { sections: out, dropped };
}
