import { useEffect, useRef, type CSSProperties, type ElementType, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

/**
 * Relay kit: the shared pieces of the GetLayers "Relay" template (public domain), ported to our
 * Vite + Tailwind v3 stack. Styles live in index.css (.r-*); motion is CSS, triggered once in view.
 */

/** Sets data-in on the element the first time it enters the viewport; children with .r-reveal / .r-type / .r-rule animate. */
export function useReveal<T extends HTMLElement>(margin = "0px 0px -12% 0px") {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (typeof IntersectionObserver === "undefined") { el.setAttribute("data-in", ""); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.setAttribute("data-in", ""); io.disconnect(); } }, { rootMargin: margin });
    io.observe(el); return () => io.disconnect();
  }, [margin]);
  return ref;
}

export function RevealGroup({ as: Tag = "div", className, children, ...rest }: { as?: ElementType; className?: string; children: ReactNode } & Record<string, unknown>) {
  const ref = useReveal<HTMLElement>();
  return <Tag ref={ref} className={className} {...rest}>{children}</Tag>;
}

export const delay = (ms: number) => ({ "--r-delay": `${ms}ms` }) as CSSProperties;

export function Badge({ children, live = false, className }: { children: ReactNode; live?: boolean; className?: string }) {
  return <span className={cn("r-badge", className)}><span className={cn("r-dot", live && "r-dot-live")} />{children}</span>;
}

/** Gradient title with one serif italic word. */
export function DisplayTitle({ as: Tag = "h2", before, accent, after = "", xl = false, className, style }: {
  as?: ElementType; before: string; accent: string; after?: string; xl?: boolean; className?: string; style?: CSSProperties;
}) {
  return <Tag className={cn("r-title", xl && "r-title-xl", className)} style={style}>{before}<span className="r-accent">{accent}</span>{after}</Tag>;
}

/** Section head: badge + title in a wide column, aside copy bottom-aligned to the right (stacks centred on narrow screens). */
export function SectionHead({ badge, title, aside, className }: { badge: string; title: { before: string; accent: string; after?: string }; aside?: ReactNode; className?: string }) {
  return (
    <RevealGroup as="header" className={cn("flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12", className)}>
      <div className="flex max-w-[47.5rem] flex-col items-start gap-4">
        <span className="r-reveal"><Badge>{badge}</Badge></span>
        <DisplayTitle {...title} className="r-reveal" style={delay(120)} />
      </div>
      {aside && <p className="r-body r-reveal max-w-[27.5rem] lg:pb-2" style={delay(240)}>{aside}</p>}
    </RevealGroup>
  );
}

type PillProps = { variant?: "accent" | "glass"; size?: "md" | "sm"; className?: string; children: ReactNode };
export function Pill({ to, variant = "accent", size = "md", className, children, ...rest }: PillProps & { to?: string; type?: "button" | "submit"; onClick?: () => void; onPointerEnter?: () => void; onFocus?: () => void; "aria-label"?: string }) {
  const cls = cn("r-pill", variant === "accent" ? "r-pill-accent" : "r-pill-glass", size === "sm" && "r-pill-sm", className);
  return to ? <Link to={to} className={cls}>{children}</Link> : <button className={cls} type={rest.type ?? "button"} onClick={rest.onClick} aria-label={rest["aria-label"]}>{children}</button>;
}

/** Mono readout that types itself in once its group is in view. */
export function TypeMono({ text, className, ms = 0 }: { text: string; className?: string; ms?: number }) {
  return <span className={cn("r-mono", className)}><span aria-hidden="true" className="r-type" style={{ ...delay(ms), "--r-ch": text.length } as CSSProperties}>{text}</span><span className="sr-only">{text}</span></span>;
}

export function Widget({ as: Tag = "article", to, glass, className, children, style }: { as?: ElementType; to?: string; glass?: boolean; className?: string; children: ReactNode; style?: CSSProperties }) {
  const cls = cn("r-widget", glass && "r-widget-glass", className);
  return to ? <Link to={to} className={cls} style={style}>{children}</Link> : <Tag className={cls} style={style}>{children}</Tag>;
}
