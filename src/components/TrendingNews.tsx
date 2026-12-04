import { useState, useEffect, useCallback } from "react";
import { ArrowUpRight } from "lucide-react";
import { SectionLabel, Unavailable } from "@/components/home/SectionLabel";
import { supabase } from "@/integrations/supabase/client";

interface NewsItem {
  title: string;
  source: string;
  time: string;
  category: string;
  url: string;
  summary?: string;
  image?: string;
  domain?: string;
}


const TrendingNews = () => {
  const [news, setNews] = useState<NewsItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const fetchNews = useCallback(async (showLoading = true) => {
    if (showLoading) setIsLoading(true);
    setError(null);
    
    try {
      const { data, error: fetchError } = await supabase.functions.invoke("market-news");
      if (fetchError) throw new Error("Failed to fetch news");
      if (data?.error) throw new Error(data.error);
      
      if (data?.data && Array.isArray(data.data) && data.data.length > 0) {
        // Defensive client-side dedupe by url + normalized title, cap per source.
        const seenUrl = new Set<string>();
        const seenTitle = new Set<string>();
        const perSource = new Map<string, number>();
        const cleaned: NewsItem[] = [];
        for (const item of data.data as NewsItem[]) {
          const u = (item.url ?? "").split("?")[0];
          const t = (item.title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          if (!u || !t || seenUrl.has(u) || seenTitle.has(t)) continue;
          const src = item.source ?? "Unknown";
          if ((perSource.get(src) ?? 0) >= 2) continue;
          perSource.set(src, (perSource.get(src) ?? 0) + 1);
          seenUrl.add(u);
          seenTitle.add(t);
          cleaned.push(item);
        }
        setNews(cleaned);
        setLastUpdated(new Date());
      } else {
        setNews([]);
        setError("No news right now");
      }
    } catch (err) {
      console.warn("News unavailable:", err);
      setError("Unable to load news");
      setNews([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNews();
    const interval = setInterval(() => fetchNews(false), 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [fetchNews]);

  return (
    <div>
      <SectionLabel eyebrow="News · markets" title="Market news" updated={lastUpdated} onRefresh={() => fetchNews()} refreshing={isLoading} refreshLabel="Refresh news" />
      {error && !isLoading ? (
        <Unavailable label="News is unavailable right now." onRetry={() => fetchNews()} />
      ) : isLoading ? (
        <div className="r-widget divide-y divide-white/[0.05]" aria-label="Loading news">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="animate-pulse px-6 py-5">
              <div className="h-3 w-40 rounded bg-white/[0.06]" />
              <div className="mt-3 h-4 w-3/4 rounded bg-white/[0.06]" />
            </div>
          ))}
        </div>
      ) : (
        <ul className="r-widget divide-y divide-white/[0.05]">
          {news.map((item, index) => {
            const domain = item.domain || (() => { try { return new URL(item.url).hostname.replace(/^www\./, ""); } catch { return ""; } })();
            const logo = domain ? `https://www.google.com/s2/favicons?domain=${domain}&sz=64` : "";
            return (
              <li key={`${item.url}-${index}`}>
                <a href={item.url} target="_blank" rel="noopener noreferrer" className="group flex items-start gap-4 px-6 py-5 transition-colors hover:bg-white/[0.025]">
                  <span className="mt-0.5 hidden h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/[0.08] bg-white/[0.03] sm:flex">
                    {logo ? <img src={logo} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-4 w-4 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="r-mono flex flex-wrap items-center gap-x-2 text-[12px]">
                      <span className="text-foreground/80">{item.source}</span><span aria-hidden>·</span><span>{item.time}</span>
                      {item.category && <><span aria-hidden>·</span><span>{item.category}</span></>}
                    </span>
                    <span className="mt-1.5 block text-[1.0625rem] font-medium leading-snug text-foreground transition-colors group-hover:text-primary">{item.title}</span>
                    {item.summary && <span className="r-body mt-1.5 line-clamp-2 block text-sm">{item.summary}</span>}
                  </span>
                  <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default TrendingNews;
