/**
 * Shared request guard for the public edge functions.
 *
 * Context: ten of the eighteen functions run with `verify_jwt = false`, and
 * several of those spend money on every call — `ai-chat`, `stock-analysis`,
 * `stock-forecast`, `stock-why-moved`, `voice-transcribe` and `voice-speak`
 * all bill the LOVABLE_API_KEY gateway. Every one of them also answered
 * `Access-Control-Allow-Origin: *` with no throttle of any kind, so a single
 * script could run up the bill unattended.
 *
 * They cannot simply be closed: the landing page, the market pages and the
 * dashboard analyst all work before sign-in, by design. So this adds the two
 * controls that do not change who may use the product:
 *
 *   1. An origin allow-list, so a browser on someone else's site cannot call
 *      the paid endpoints from their page using your quota.
 *   2. A per-IP token bucket, so one caller cannot issue thousands of
 *      requests a minute.
 *
 * Neither is a substitute for authentication. A direct `curl` sends no
 * Origin header and can rotate IPs. They remove the cheap abuse paths; for a
 * hard limit the endpoint has to require a JWT.
 *
 * ---------------------------------------------------------------------------
 * CONFIGURATION
 *
 * Set ALLOWED_ORIGINS in the Supabase function secrets to a comma-separated
 * list, e.g.
 *
 *     ALLOWED_ORIGINS=https://vantage-portfolio-solutions.lovable.app,http://localhost:8080
 *
 * While it is UNSET these helpers stay permissive (`*`) and log a warning, so
 * deploying this file cannot take a working site down. Set it to switch the
 * allow-list on.
 * ---------------------------------------------------------------------------
 */

const BASE_HEADERS = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

let warned = false;

function allowList(): string[] {
  const raw = Deno.env.get("ALLOWED_ORIGINS") ?? "";
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** CORS headers for this request, honouring ALLOWED_ORIGINS when it is set. */
export function corsHeadersFor(req: Request): Record<string, string> {
  const list = allowList();
  const origin = req.headers.get("origin");

  if (list.length === 0) {
    if (!warned) {
      warned = true;
      console.warn(
        "[guard] ALLOWED_ORIGINS is unset — falling back to 'Access-Control-Allow-Origin: *'. " +
          "Set it to your site's origins to restrict browser callers.",
      );
    }
    return { ...BASE_HEADERS, "Access-Control-Allow-Origin": "*" };
  }

  if (origin && list.includes(origin)) {
    return { ...BASE_HEADERS, "Access-Control-Allow-Origin": origin };
  }

  // Unknown or absent origin: echo the first allowed origin so the browser
  // refuses to hand the response to the calling page.
  return { ...BASE_HEADERS, "Access-Control-Allow-Origin": list[0] };
}

/** True when the request came from a browser page we do not serve. */
export function originRejected(req: Request): boolean {
  const list = allowList();
  if (list.length === 0) return false;
  const origin = req.headers.get("origin");
  // No Origin header at all is a server-to-server or tooling call; those are
  // judged by the rate limiter, not here.
  if (!origin) return false;
  return !list.includes(origin);
}

/* ------------------------------------------------------------------ */
/* Per-IP token bucket.                                                */
/*                                                                      */
/* In-memory, so the budget is per warm edge instance rather than       */
/* global. That is deliberate: it costs no database round-trip on the   */
/* hot path, and an attacker spread across instances still hits a much  */
/* lower ceiling than the none that existed before.                     */
/* ------------------------------------------------------------------ */

type Bucket = { tokens: number; last: number };
const buckets = new Map<string, Bucket>();
const MAX_TRACKED = 5_000;

export interface RateLimit {
  /** Sustained requests per minute. */
  perMinute: number;
  /** Maximum burst above the sustained rate. */
  burst?: number;
}

export function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for") ?? "";
  // Left-most entry is the original client; the rest are proxies.
  const ip = fwd.split(",")[0]?.trim();
  return ip || req.headers.get("cf-connecting-ip") || "unknown";
}

/**
 * Consumes one token. Returns null when allowed, or the number of seconds to
 * wait when the caller is over budget.
 */
export function rateLimited(req: Request, limit: RateLimit): number | null {
  const { perMinute } = limit;
  const burst = limit.burst ?? perMinute;
  const key = clientKey(req);
  const now = Date.now();
  const refillPerMs = perMinute / 60_000;

  // Cheap eviction so a long-lived instance cannot grow without bound.
  if (buckets.size > MAX_TRACKED) {
    for (const [k, b] of buckets) {
      if (now - b.last > 300_000) buckets.delete(k);
      if (buckets.size <= MAX_TRACKED / 2) break;
    }
  }

  const bucket = buckets.get(key) ?? { tokens: burst, last: now };
  bucket.tokens = Math.min(burst, bucket.tokens + (now - bucket.last) * refillPerMs);
  bucket.last = now;

  if (bucket.tokens < 1) {
    buckets.set(key, bucket);
    return Math.ceil((1 - bucket.tokens) / refillPerMs / 1000);
  }

  bucket.tokens -= 1;
  buckets.set(key, bucket);
  return null;
}

/**
 * One call at the top of a handler. Returns a Response to send back when the
 * request should not proceed (preflight, blocked origin, over budget), or
 * null when the handler should carry on.
 */
export function guard(
  req: Request,
  limit: RateLimit,
): { cors: Record<string, string>; reject: Response | null } {
  const cors = corsHeadersFor(req);

  if (req.method === "OPTIONS") {
    return { cors, reject: new Response("ok", { headers: cors }) };
  }

  if (originRejected(req)) {
    console.warn(`[guard] blocked origin: ${req.headers.get("origin")}`);
    return {
      cors,
      reject: new Response(JSON.stringify({ error: "Origin not allowed" }), {
        status: 403,
        headers: { ...cors, "Content-Type": "application/json" },
      }),
    };
  }

  const retryAfter = rateLimited(req, limit);
  if (retryAfter !== null) {
    return {
      cors,
      reject: new Response(
        JSON.stringify({ error: "Too many requests. Please slow down." }),
        {
          status: 429,
          headers: {
            ...cors,
            "Content-Type": "application/json",
            "Retry-After": String(retryAfter),
          },
        },
      ),
    };
  }

  return { cors, reject: null };
}
