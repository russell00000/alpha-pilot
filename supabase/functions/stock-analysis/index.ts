// stock-analysis: AI explanation of the valuation engine's result. The model sees ONLY the
// ValuationResult facts, analyst data and dated headlines; a validator rejects numbers,
// ratings or verdict wording that are not in that input.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { GatewayError } from "npm:@lovable.dev/ai-gateway@0.1.21";
import { generateText, TEXT_MODEL } from "../_shared/ai-text.ts";
import { fetchValuation } from "../_shared/valuation-fetch.ts";
import { valuationFacts, VERDICTS } from "../_shared/valuation-facts.ts";
import { boundedFetch } from "../_shared/bounded-fetch.ts";
import { allowedNumbers, coerceSections, dropOffending, validateSections, type AnalysisSections } from "../_shared/ai-validator.ts";
import { guard } from "../_shared/guard.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const Body = z.object({ symbol: z.string().trim().min(1).max(15).regex(/^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/) }).passthrough();
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Headlines that are themselves buy/sell calls are excluded so the AI never echoes a rating.
const RATING_HEADLINE = /\b(strong\s+)?(buy|sell|hold)\b|\bprice\s+target\b|\bupgrade|\bdowngrade/i;

async function headlines(ticker: string) {
  const key = Deno.env.get("FINNHUB_API_KEY");
  if (!key) return [];
  const to = new Date(), from = new Date(Date.now() - 14 * DAY_MS), d = (x: Date) => x.toISOString().slice(0, 10);
  try {
    const r = await boundedFetch(`https://finnhub.io/api/v1/company-news?symbol=${encodeURIComponent(ticker)}&from=${d(from)}&to=${d(to)}&token=${key}`);
    if (!r.ok) { await r.body?.cancel(); return []; }
    const items = await r.json();
    return (Array.isArray(items) ? items : []).filter((n) => n?.headline && n?.datetime && !RATING_HEADLINE.test(String(n.headline))).slice(0, 8)
      .map((n) => ({ headline: String(n.headline).slice(0, 220), source: String(n.source ?? "Unknown"), date: new Date(n.datetime * 1000).toISOString().slice(0, 10), url: typeof n.url === "string" ? n.url : null }));
  } catch { return []; }
}

const SYSTEM = `You explain an investment valuation to everyday investors in plain English. You are NOT the analyst: the valuation engine already decided the fair value, scenarios, verdict and confidence. Your job is to explain that result, never to change or second-guess it.

Rules:
- Use ONLY the facts in the user message. Copy every number exactly as it is written there (same $, %, x and decimals). Never calculate new numbers, never round differently, never use numbers from memory.
- Refer to the verdict with exactly this wording: the "verdict" field ("Undervalued", "Fairly valued" or "Overvalued"). Do not use any of the other two words.
- Never write Buy, Sell, Hold, Strong Buy, Strong Sell, outperform, underperform, any rating, or any price target of your own. Mention analyst price targets only if analyst.price_targets is present.
- Frame outcomes as scenarios ("in our bear scenario..."), never as predictions or guarantees.
- Short, plain sentences; explain jargon (e.g. "WACC, the return investors require").
- Headlines may be cited by source and date as context only.

Return strict JSON with exactly these keys:
{"summary": "2-3 sentences", "bull_case": ["..."], "bear_case": ["..."], "key_drivers_and_risks": ["..."], "what_the_valuation_assumes": ["..."], "what_would_change_our_view": ["..."]}
Each list has 2-4 items of one or two sentences.`;

function parseJson(text: string): unknown {
  const s = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try { return JSON.parse(s); } catch { return null; }
}

Deno.serve(async (req) => {
  const gate = guard(req, { perMinute: 20, burst: 10 });
  if (gate.reject) return gate.reject;
  /* Shadows the module-level constant so every reply below echoes the
     caller's origin only when the allow-list permits it. */
  const corsHeaders = gate.cors;
  if (req.method !== "POST") return reply({ error: "Use POST with a symbol." }, 405);
  const authorization = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (!authorization.startsWith("Bearer ")) return reply({ error: "Sign in to see the AI analysis." }, 401);
  const { data: claims } = await createClient(url, anon).auth.getClaims(authorization.slice(7));
  if (!claims?.claims?.sub) return reply({ error: "Sign in to see the AI analysis." }, 401);
  let raw: unknown;
  try { raw = await req.json(); } catch { return reply({ error: "Invalid JSON body." }, 400); }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return reply({ error: "Send a valid symbol.", fields: parsed.error.flatten().fieldErrors }, 400);
  const ticker = parsed.data.symbol.toUpperCase().replace(/\./g, "-");
  const db = createClient(url, service, { auth: { persistSession: false } });

  const valuation = await fetchValuation(ticker, authorization);
  if (!valuation) return reply({ error: "Our valuation is not available for this ticker, so there is no AI analysis to explain it." }, 422);
  const verdict = valuation.verdict?.label as string;
  if (!VERDICTS.includes(verdict as typeof VERDICTS[number])) return reply({ error: "Our valuation has insufficient data for this ticker, so there is no AI analysis." }, 422);

  // Cache per ticker; regenerate when the ValuationResult changes (new as_of) or daily.
  const { data: cached } = await db.from("ai_analyses").select("valuation_as_of,generated_at,result").eq("ticker", ticker).maybeSingle();
  if (cached && Date.parse(cached.valuation_as_of) === Date.parse(valuation.as_of) && Date.now() - Date.parse(cached.generated_at) < DAY_MS) {
    return reply({ data: cached.result, cache: { hit: true } });
  }

  const news = await headlines(ticker);
  const facts = { ...valuationFacts(valuation), recent_headlines: news.map(({ url: _u, ...h }) => h) };
  const allowed = allowedNumbers(facts);
  const targetsPresent = Boolean(facts.analyst.price_targets);
  const user = `FACTS (the only data you may use):\n${JSON.stringify(facts, null, 1)}`;

  let sections: AnalysisSections | null = null, attempts = 0, dropped: string[] = [], firstErrors: string[] = [];
  try {
    const messages = [{ role: "system" as const, content: SYSTEM }, { role: "user" as const, content: user }];
    sections = coerceSections(parseJson(await generateText(messages, { maxTokens: 1300, json: true })));
    attempts = 1;
    const issues = sections ? validateSections(sections, allowed, verdict, targetsPresent) : [{ sentence: "(output)", problems: ["output was not valid JSON with the required keys"] }];
    if (issues.length) {
      firstErrors = issues.flatMap((i) => i.problems.map((p) => `"${i.sentence}": ${p}`));
      const retry = coerceSections(parseJson(await generateText([...messages,
        { role: "assistant", content: JSON.stringify(sections ?? {}) },
        { role: "user", content: `Your answer broke the rules. Fix these problems and return the full JSON again:\n- ${firstErrors.join("\n- ")}` }],
        { maxTokens: 1300, json: true })));
      attempts = 2;
      if (retry) sections = retry;
    }
  } catch (e) {
    console.error("stock-analysis generation failed", e instanceof GatewayError ? `${e.code} ${e.httpStatus}` : e);
    if (e instanceof GatewayError && e.httpStatus === 429) return reply({ error: "AI analysis is busy. Try again in a minute." }, 429);
    if (e instanceof GatewayError && e.httpStatus === 402) return reply({ error: "AI analysis is paused: AI credits are used up." }, 402);
    return reply({ error: "AI analysis is temporarily unavailable." }, 503);
  }
  if (!sections) return reply({ error: "AI analysis could not be generated in the required format." }, 503);
  if (validateSections(sections, allowed, verdict, targetsPresent).length) ({ sections, dropped } = dropOffending(sections, allowed, verdict, targetsPresent));

  const result = { ...sections, ticker, verdict, generated_at: new Date().toISOString(), valuation_as_of: valuation.as_of, model: TEXT_MODEL,
    headlines: news, validation: { attempts, first_pass_errors: firstErrors.length, dropped_sentences: dropped } };
  const { error: writeError } = await db.from("ai_analyses").upsert({ ticker, valuation_as_of: valuation.as_of, generated_at: result.generated_at, result });
  if (writeError) console.error("ai_analyses write failed", writeError.message);
  return reply({ data: result, cache: { hit: false } });
});
