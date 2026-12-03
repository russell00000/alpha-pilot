interface Props {
  analysis: {
    summary: string; bull_case: string[]; bear_case: string[]; key_drivers_and_risks: string[];
    what_the_valuation_assumes: string[]; what_would_change_our_view: string[];
    generated_at: string; valuation_as_of: string;
    headlines: { headline: string; source: string; date: string; url: string | null }[];
  };
}

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

function List({ title, items, tone }: { title: string; items: string[]; tone?: "up" | "down" }) {
  if (!items.length) return null;
  return (
    <div className={tone ? `rounded-lg border p-4 ${tone === "up" ? "border-success/20 bg-success/5" : "border-destructive/20 bg-destructive/5"}` : ""}>
      <h4 className={`mb-2 text-sm font-semibold ${tone === "up" ? "text-success" : tone === "down" ? "text-destructive" : "text-foreground"}`}>{title}</h4>
      <ul className="space-y-1.5">
        {items.map((item, i) => <li key={i} className="text-sm leading-relaxed text-muted-foreground">{item}</li>)}
      </ul>
    </div>
  );
}

/** Renders the validated AI explanation of the engine's ValuationResult. Displays text only; never computes numbers. */
export default function AiAnalysis({ analysis: a }: Props) {
  return (
    <div className="space-y-5" data-testid="ai-analysis">
      <p className="text-xs text-muted-foreground">
        AI-generated analysis · {when(a.generated_at)} · Based on our valuation as of {when(a.valuation_as_of)}
      </p>
      {a.summary && <p className="text-sm leading-relaxed text-foreground">{a.summary}</p>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <List title="Bull case" items={a.bull_case} tone="up" />
        <List title="Bear case" items={a.bear_case} tone="down" />
      </div>
      <List title="Key drivers and risks" items={a.key_drivers_and_risks} />
      <List title="What the valuation assumes" items={a.what_the_valuation_assumes} />
      <List title="What would change our view" items={a.what_would_change_our_view} />
      {a.headlines.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-semibold text-foreground">Headlines considered</h4>
          <ul className="space-y-1">
            {a.headlines.map((h, i) => (
              <li key={i} className="text-xs text-muted-foreground">
                {h.url ? <a href={h.url} target="_blank" rel="noreferrer" className="text-foreground hover:underline">{h.headline}</a> : <span className="text-foreground">{h.headline}</span>} · {h.source} · {h.date}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Scenarios, not predictions. For educational purposes only. Not investment advice.</p>
    </div>
  );
}
