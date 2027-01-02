export interface Analysis {
  summary: string; bull_case: string[]; bear_case: string[]; key_drivers_and_risks: string[];
  what_the_valuation_assumes: string[]; what_would_change_our_view: string[];
  generated_at: string; valuation_as_of: string;
  headlines: { headline: string; source: string; date: string; url: string | null }[];
}

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

export function List({ title, items, tone }: { title: string; items: string[]; tone?: "up" | "down" }) {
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

/**
 * The AI explanation used to be one block at the bottom of the page, under its own
 * heading, ninth in the scroll -- after every chart and all of the methodology. The
 * reader met the reasoning long before the plain-English account of it.
 *
 * It is split here so each piece can sit beside the number it explains: the summary
 * under the fair value, the bull and bear cases with the scenario range, what would
 * change our view next to the engine's own confidence reasons. The model still only
 * ever renders text the edge function returned -- it computes nothing.
 */

/** Attribution line. Shown wherever a piece of the analysis appears first. */
export function AiStamp({ a }: { a: Analysis }) {
  return (
    <p className="text-xs text-muted-foreground">
      AI-generated · {when(a.generated_at)} · Explains our valuation of {when(a.valuation_as_of)}
    </p>
  );
}

/** One paragraph, in plain English, directly beneath the fair value. */
export function AiSummary({ a }: { a: Analysis }) {
  if (!a.summary) return null;
  return <p className="text-sm leading-relaxed text-foreground">{a.summary}</p>;
}

/** Bull and bear cases, placed with the scenario numbers they argue for. */
export function AiCases({ a }: { a: Analysis }) {
  if (!a.bull_case.length && !a.bear_case.length) return null;
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <List title="Bull case" items={a.bull_case} tone="up" />
      <List title="Bear case" items={a.bear_case} tone="down" />
    </div>
  );
}

/** What would move the verdict, and what it rests on. The most useful part, so it is not buried. */
export function AiWhatWouldChange({ a }: { a: Analysis }) {
  if (!a.what_would_change_our_view.length && !a.what_the_valuation_assumes.length) return null;
  return (
    <div className="space-y-5">
      <List title="What would change our view" items={a.what_would_change_our_view} />
      <List title="What this valuation assumes" items={a.what_the_valuation_assumes} />
    </div>
  );
}

/** Drivers and risks, and the headlines the model was given. Detail, so it folds away. */
export function AiDetail({ a }: { a: Analysis }) {
  return (
    <div className="space-y-5">
      <List title="Key drivers and risks" items={a.key_drivers_and_risks} />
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
    </div>
  );
}

/** Whole analysis in one block. Kept for anywhere that wants it undivided. */
export default function AiAnalysis({ analysis: a }: { analysis: Analysis }) {
  return (
    <div className="space-y-5" data-testid="ai-analysis">
      <AiStamp a={a} />
      <AiSummary a={a} />
      <AiCases a={a} />
      <AiWhatWouldChange a={a} />
      <AiDetail a={a} />
      <p className="text-xs text-muted-foreground">Scenarios, not predictions. For educational purposes only. Not investment advice.</p>
    </div>
  );
}
