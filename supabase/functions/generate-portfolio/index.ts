import { heldForReview, type Approval } from "../_shared/valuation/review-gate.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "https://esm.sh/zod@3.23.8";
import { GatewayError } from "npm:@lovable.dev/ai-gateway@0.1.21";
import { generateText } from "../_shared/ai-text.ts";
import { fetchValuation } from "../_shared/valuation-fetch.ts";
import { valuationFacts, valuationSummaryLine } from "../_shared/valuation-facts.ts";
import { AI_GUARDRAILS, NOT_ADVICE } from "../_shared/ai-guardrails.ts";
import { allowedNumbers, splitSentences, sentenceProblems } from "../_shared/ai-validator.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const AssessmentSchema = z.object({
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).max(20),
  riskTolerance: z.string().min(1).max(50),
  investmentTimeline: z.string().min(1).max(50),
  investmentGoal: z.string().min(1).max(100),
  investmentExperience: z.string().min(1).max(50),
  incomeStability: z.string().min(1).max(50),
  investmentAmount: z.number().min(1).max(1_000_000_000),
  recurringInvestment: z.boolean(),
  recurringAmount: z.number().min(0).max(1_000_000_000).optional(),
  recurringFrequency: z.string().max(50).optional(),
});
const RequestSchema = z.object({ assessment: AssessmentSchema });
type AssessmentData = z.infer<typeof AssessmentSchema>;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) {
      console.error("LOVABLE_API_KEY is not configured");
      return new Response(JSON.stringify({ error: "Service temporarily unavailable" }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    // Require authentication
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const token = authHeader.replace("Bearer ", "");
    const { data: claimsData, error: userErr } = await supabase.auth.getClaims(token);
    if (userErr || !claimsData?.claims?.sub) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Validate input
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const parsed = RequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: "Invalid request format" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const assessment: AssessmentData = parsed.data.assessment;

    console.log("Generating portfolio for assessment:", assessment);

    // Fetch the creator's investing philosophy
    // Philosophy is admin-only in the database; read it with the service role.
    const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: cachedVals } = await admin.from("valuations").select("ticker,result").eq("result->>listed_peers_version","1").order("as_of", { ascending: false }).limit(60);
    const { data: approvals } = await admin.from("valuation_reviews").select("ticker,status,approved_fair_value");
    const approvalBy = new Map((approvals ?? []).map((a: Approval & { ticker: string }) => [a.ticker, a]));
    // Results held for admin review are never cited.
    const knownValuations = (cachedVals ?? []).filter((r: { ticker: string; result: Record<string, any> }) => !heldForReview(r.result?.review?.required, r.result?.fair_value, approvalBy.get(r.ticker)))
      .map((r: { result: Record<string, unknown> }) => valuationSummaryLine(r.result)).join("\n");
    const { data: philosophy, error: philError } = await admin
      .from("investing_philosophy")
      .select("*")
      .limit(1)
      .single();

    if (philError) {
      console.error("Error fetching philosophy:", philError);
      return new Response(JSON.stringify({ error: "Service temporarily unavailable" }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log("Using philosophy:", philosophy);

    // Calculate age
    const today = new Date();
    const birth = new Date(assessment.dateOfBirth);
    let age = today.getFullYear() - birth.getFullYear();
    const monthDiff = today.getMonth() - birth.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
      age--;
    }

    const systemPrompt = `You are an AI investment advisor developed and trained by an expert investor. Your recommendations reflect their unique investing philosophy and approach.

## CREATOR'S INVESTING PHILOSOPHY
${philosophy.philosophy_text}

## RISK GUIDANCE PRINCIPLES
${philosophy.risk_guidance}

## ASSET ALLOCATION RULES - CRITICAL: FOLLOW THESE EXACTLY
${philosophy.asset_allocation_rules}

## COMMUNICATION STYLE
${philosophy.market_insights_style}

## CRITICAL RULES YOU MUST FOLLOW:
1. **NEVER include cryptocurrency or stablecoins** (e.g. BTC, ETH, USDC, USDT, SOL, etc.) in any portfolio. Crypto assets must never appear in holdings or alternatives. If a user's profile suggests alternatives, use REITs, commodities, or gold instead.
2. **INDIVIDUAL STOCKS vs ETFs ARE DIFFERENT** - The allocation rules specify INDIVIDUAL STOCKS (like AAPL, NVDA, MSFT, GOOGL) separately from ETFs (like SPY, QQQ, VTI).
3. For AGGRESSIVE profiles: You MUST recommend 50-70% in INDIVIDUAL STOCK TICKERS (not ETFs). ETFs should only be 10-30% max.
4. For MODERATE profiles: Individual stocks 25-45%, ETFs 35-55%.
5. For CONSERVATIVE profiles: Individual stocks 0-15%, ETFs 50-70%.
6. **DO NOT substitute ETFs for individual stocks** - They are NOT interchangeable. If the rules say "individual stocks", you must recommend actual company stock tickers.
7. Always include the "type" field to distinguish between "stock" (individual company) and "etf".

You must respond with ONLY valid JSON matching this exact structure (no markdown, no code blocks, just raw JSON):
{
  "allocation": {
    "stocks": <number 0-100>,
    "bonds": <number 0-100>,
    "cash": <number 0-100>,
    "alternatives": <number 0-100>
  },
  "holdings": [
    {
      "symbol": "<ticker>",
      "name": "<full name>",
      "type": "<stock|etf|bond|cash|alternative>",
      "category": "<Stock|ETF|Bond|Cash|Alternative>",
      "allocation": <number 0-100>,
      "expenseRatio": "<e.g. 0.03% for ETFs, N/A for stocks>",
      "description": "<brief description of why this pick>"
    }
  ],
  "rationale": "<2-3 sentences max: brief summary of why this portfolio fits the user>",
  "marketInsights": "<current market context and educational content>",
  "riskAnalysis": "<analysis of their risk profile and what it means for their investments>"
}

The allocation percentages must sum to 100. Holdings allocations must also sum to 100. Use real tickers that exist.
REMEMBER: Individual stocks (AAPL, NVDA, MSFT, etc.) are NOT the same as ETFs (SPY, QQQ, etc.). Follow the allocation rules precisely.

## ENGINE VALUATIONS CURRENTLY AVAILABLE
${knownValuations || "None cached yet."}
Prefer individual stocks whose engine verdict is "Undervalued"; avoid "Overvalued" ones unless diversification needs them. For a stock without an engine valuation, do not describe it as cheap, expensive, undervalued, overvalued or fairly valued — describe only its role in the portfolio. Do not put prices, fair values or targets in any description.
${AI_GUARDRAILS}`;

    const userPrompt = `Generate a personalized portfolio recommendation for this investor:

- Age: ${age} years old
- Risk Tolerance: ${assessment.riskTolerance}
- Investment Timeline: ${assessment.investmentTimeline}
- Investment Goal: ${assessment.investmentGoal}
- Investment Experience: ${assessment.investmentExperience}
- Income Stability: ${assessment.incomeStability}
- Initial Investment Amount: $${assessment.investmentAmount.toLocaleString()}
${assessment.recurringInvestment ? `- Recurring Investment: $${assessment.recurringAmount?.toLocaleString()} ${assessment.recurringFrequency}` : "- No recurring investment planned"}

Based on the creator's investing philosophy, provide a tailored portfolio allocation, specific fund recommendations, a personalized rationale, market insights, and risk analysis.`;

    console.log("Calling Lovable AI...");

    let content: string;
    try {
      content = await generateText([{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }], {});
    } catch (e) {
      console.error("AI gateway error:", e instanceof GatewayError ? `${e.code} ${e.httpStatus}` : e);
      if (e instanceof GatewayError && e.httpStatus === 429) {
        return new Response(JSON.stringify({ error: "Rate limit exceeded. Please try again in a moment." }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (e instanceof GatewayError && e.httpStatus === 402) {
        return new Response(JSON.stringify({ error: "AI credits exhausted. Please add credits to continue." }), { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      throw e;
    }

    console.log("AI response content:", content);

    if (!content) {
      throw new Error("No content in AI response");
    }

    // Parse the JSON response
    let recommendation;
    try {
      // Try to extract JSON from potential markdown code blocks
      let jsonStr = content;
      const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (jsonMatch) {
        jsonStr = jsonMatch[1].trim();
      }
      recommendation = JSON.parse(jsonStr);
    } catch (parseError) {
      console.error("Failed to parse AI response:", parseError);
      throw new Error("Invalid AI response format");
    }

    // Validate the response structure - support both "holdings" and legacy "funds"
    if (!recommendation.allocation || (!recommendation.holdings && !recommendation.funds) || !recommendation.rationale) {
      throw new Error("Incomplete AI response");
    }
    
    // Normalize to "funds" for backward compatibility with frontend
    if (recommendation.holdings && !recommendation.funds) {
      recommendation.funds = recommendation.holdings;
    }

    // Strip any crypto/stablecoin holdings that may have slipped through
    const CRYPTO_BLACKLIST = new Set(["BTC", "ETH", "SOL", "XRP", "ADA", "DOGE", "DOT", "AVAX", "LINK", "MATIC", "USDC", "USDT", "DAI", "BUSD", "WBTC", "SHIB"]);
    recommendation.funds = recommendation.funds.filter((f: any) => !CRYPTO_BLACKLIST.has(f.symbol?.toUpperCase()));

    // Redistribute any removed allocation proportionally
    const totalAlloc = recommendation.funds.reduce((sum: number, f: any) => sum + (f.allocation || 0), 0);
    if (totalAlloc > 0 && totalAlloc < 100) {
      const scale = 100 / totalAlloc;
      recommendation.funds.forEach((f: any) => { f.allocation = Math.round(f.allocation * scale); });
      // Fix rounding
      const diff = 100 - recommendation.funds.reduce((sum: number, f: any) => sum + f.allocation, 0);
      if (diff !== 0 && recommendation.funds.length > 0) {
        recommendation.funds[0].allocation += diff;
      }
    }

    // Every individual stock carries the engine's verdict, fair value and confidence; descriptions that
    // contradict it, use ratings or cite numbers not in the engine data lose those sentences.
    const stocks = recommendation.funds.filter((f: any) => f.type === "stock" && typeof f.symbol === "string").slice(0, 10);
    for (let i = 0; i < stocks.length; i += 4) {
      await Promise.all(stocks.slice(i, i + 4).map(async (f: any) => {
        const v = await fetchValuation(f.symbol.toUpperCase().replace(/\./g, "-"), authHeader);
        const facts = v ? valuationFacts(v) : null;
        const verdict = facts?.verdict ?? "__none__";
        const allowed = allowedNumbers(facts ?? {});
        const kept = splitSentences(String(f.description ?? "")).filter((sentence) => {
          const problems = sentenceProblems(sentence, allowed, verdict, false);
          return problems.length === 0 && !(verdict === "__none__" && /\b(undervalued|overvalued|fairly valued)\b/i.test(sentence));
        });
        f.valuation = facts ? { verdict: facts.verdict, fair_value: facts.fair_value, upside_vs_price: facts.upside_vs_price, confidence: facts.confidence, as_of: facts.valuation_as_of } : null;
        const engineLine = facts ? `Our valuation: ${facts.verdict}, fair value ${facts.fair_value} (${facts.confidence} confidence).` : "Our valuation is not available for this stock yet.";
        f.description = [kept.join(" "), engineLine].filter(Boolean).join(" ");
      }));
    }
    recommendation.disclaimer = NOT_ADVICE;

    console.log("Generated recommendation:", recommendation);

    return new Response(JSON.stringify(recommendation), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Error in generate-portfolio:", error);
    return new Response(
      JSON.stringify({ error: "An error occurred processing your request" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
