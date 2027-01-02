export const YAHOO_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

// Yahoo requires a crumb + cookie for authenticated endpoints (quoteSummary, v7 quote).
let yahooCrumb: string | null = null;
let yahooCookie: string | null = null;
let yahooCrumbFetchedAt = 0;
const YAHOO_CRUMB_TTL = 30 * 60 * 1000;

export function sessionSetupCost(now=Date.now()) {
  return yahooCrumb && yahooCookie && now-yahooCrumbFetchedAt<YAHOO_CRUMB_TTL ? 0 : 2;
}

// Charge both setup requests on scheduled cache misses. Keep budget errors
// separate from ordinary transport failures so the job is deferred.
export async function getYahooCrumb(beforeRequest?: () => Promise<void>): Promise<{ crumb: string; cookie: string } | null> {
  const now = Date.now();
  if (yahooCrumb && yahooCookie && sessionSetupCost(now) === 0) {
    return { crumb: yahooCrumb, cookie: yahooCookie };
  }
  const request = async (url: string, options: RequestInit) => {
    await beforeRequest?.();
    const response = await fetch(url,options).catch(()=>null);
    if (beforeRequest && (response?.status === 429 || response?.status === 403)) {
      await response.body?.cancel().catch(()=>{});
      throw new Error("Estimates session 429 or access denied");
    }
    return response;
  };
  const seed = await request("https://fc.yahoo.com/", {
    signal: AbortSignal.timeout(3500),
    headers: { "User-Agent": YAHOO_UA, "Accept": "*/*" },
    redirect: "manual",
  });
  if (!seed) return null;
  await seed.body?.cancel().catch(()=>{});
  const cookie = (seed.headers.get("set-cookie") || "")
    .split(/,(?=[^ ]+=)/)
    .map((c) => c.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
  if (!cookie) return null;
  const crumbResp = await request("https://query2.finance.yahoo.com/v1/test/getcrumb", {
    signal: AbortSignal.timeout(3500),
    headers: { "User-Agent": YAHOO_UA, "Cookie": cookie, "Accept": "*/*" },
  });
  if (!crumbResp?.ok) {
    await crumbResp?.body?.cancel().catch(()=>{});
    return null;
  }
  const crumb = (await crumbResp.text().catch(()=>"")).trim();
  if (!crumb || crumb.length > 32) return null;
  yahooCrumb = crumb;
  yahooCookie = cookie;
  yahooCrumbFetchedAt = now;
  return { crumb, cookie };
}
