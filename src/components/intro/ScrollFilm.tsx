import { useEffect, useRef, useState, type CSSProperties } from "react";
import { DisplayTitle, Pill, TypeMono, delay } from "@/components/relay/kit";
import { cn } from "@/lib/utils";
import { INTRO } from "./intro-config";

/**
 * Scroll-driven intro film (GetLayers Studio "Sequences" technique): the clips are cut into still frames and
 * drawn to a pinned canvas, so the film moves exactly as fast as the visitor scrolls. Door → street → rooftops →
 * skyline, then the page continues into the skyline hero. Scroll position lives in refs; React state only flips on
 * thresholds, so nothing re-renders per frame.
 */
export function shouldShowIntro() {
  if (typeof window === "undefined") return false;
  if (new URLSearchParams(window.location.search).has("intro")) return true;   // ?intro forces it (QA)
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try { return localStorage.getItem(INTRO.seenKey) !== "1"; } catch { return true; }
}

const pad = (n: number) => String(n).padStart(4, "0");

/** Maps page progress (0–1) to film progress, giving each clip its own share of the scroll (door gets the most). */
function filmAt(p: number) {
  const shares = INTRO.sequence.shares;           // e.g. [0.45, 0.3, 0.25]
  let acc = 0;
  for (let i = 0; i < shares.length; i++) {
    if (p <= acc + shares[i] || i === shares.length - 1) {
      const local = Math.min(1, Math.max(0, (p - acc) / shares[i]));
      return (i + local) / shares.length;
    }
    acc += shares[i];
  }
  return 1;
}

export default function ScrollFilm({ onSkip }: { onSkip: () => void }) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const frames = useRef<(HTMLImageElement | null)[]>([]);
  const [stage, setStage] = useState<"welcome" | "travel" | "headline">("welcome");
  const [loaded, setLoaded] = useState(false);
  const small = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  const set = small ? INTRO.sequence.mobile : INTRO.sequence.desktop;
  const count = INTRO.sequence.count;

  // Load frames: every 6th first (so scrubbing works at once), then fill in the rest.
  useEffect(() => {
    let cancelled = false;
    frames.current = new Array(count).fill(null);
    const load = (i: number) => new Promise<void>((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => { if (!cancelled) frames.current[i] = img; resolve(); };
      img.onerror = () => resolve();
      img.src = `${set}/f${pad(i + 1)}.webp`;
    });
    const order = [...Array(count).keys()].sort((a, b) => (a % 6 === 0 ? 0 : 1) - (b % 6 === 0 ? 0 : 1) || a - b);
    (async () => {
      await load(0); if (!cancelled) { setLoaded(true); draw(0); }
      for (let k = 0; k < order.length && !cancelled; k += 6) await Promise.all(order.slice(k, k + 6).map(load));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [set, count]);

  const nearest = (i: number) => {
    for (let d = 0; d < count; d++) {
      if (frames.current[i - d]) return frames.current[i - d];
      if (frames.current[i + d]) return frames.current[i + d];
    }
    return null;
  };

  const draw = (idx: number) => {
    const c = canvas.current, img = nearest(idx); if (!c || !img) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth * dpr, h = c.clientHeight * dpr;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext("2d"); if (!ctx) return;
    const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);      // object-fit: cover
    const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
    // Phones: keep the door / street centre in view rather than the left edge.
    ctx.drawImage(img, (w - dw) * INTRO.sequence.focusX, (h - dh) / 2, dw, dh);
  };

  useEffect(() => {
    let raf = 0, last = -1;
    const tick = () => {
      raf = 0;
      const el = section.current; if (!el) return;
      const r = el.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - window.innerHeight)));
      const f = filmAt(p);
      const idx = Math.round(f * (count - 1));
      if (idx !== last) { last = idx; draw(idx); }
      const next = p < 0.04 ? "welcome" : f > INTRO.sequence.headlineFrom ? "headline" : "travel";
      setStage((s) => (s === next ? s : next));
      if (p > 0.98) { try { localStorage.setItem(INTRO.seenKey, "1"); } catch { /* ignore */ } }
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(tick); };
    const onResize = () => { last = -1; on(); };
    tick();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", onResize);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", onResize); cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  const stepInside = () => {
    const el = section.current; if (!el) return;
    window.scrollTo({ top: el.offsetTop + (el.offsetHeight - window.innerHeight) * INTRO.sequence.shares[0], behavior: "smooth" });
  };

  return (
    <section ref={section} aria-label="Welcome to Vantage" className="relative z-[60] bg-black" style={{ height: `${INTRO.sequence.scrollScreens * 100}svh` }}>
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        <img src={INTRO.idle.poster} alt="" aria-hidden className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-700", loaded ? "opacity-0" : "opacity-100")} />
        <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full" />
        <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.5) 0%, transparent 28%, transparent 45%, rgba(0,0,0,0.85) 100%)" }} />

        <div data-in="" className={cn("r-page absolute inset-x-0 bottom-0 pb-[11vh] transition-all duration-700", stage === "welcome" ? "opacity-100" : "pointer-events-none translate-y-4 opacity-0")}>
          <TypeMono text="Welcome to Vantage" className="!text-white/80" ms={300} />
          <DisplayTitle as="h1" xl before="Every stock has a price. " accent="Few know its worth" after="." className="r-reveal mt-5 max-w-[52rem]" style={delay(200)} />
          <div className="r-reveal mt-8 flex flex-wrap items-center gap-3" style={delay(450)}>
            <Pill onClick={stepInside}>Step inside</Pill>
            <Pill variant="glass" onClick={onSkip}>Skip to homepage</Pill>
          </div>
          <p className="r-reveal r-mono mt-8 !text-white/60" style={delay(700)}>Scroll to walk through ↓</p>
        </div>

        <div aria-hidden className={cn("pointer-events-none absolute inset-0 transition-opacity duration-1000", stage === "headline" ? "opacity-100" : "opacity-0")}
          style={{ background: "radial-gradient(ellipse 55% 42% at 50% 50%, rgba(0,0,0,0.55), transparent 80%)" } as CSSProperties} />
        <div data-in={stage === "headline" ? "" : undefined} className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center">
          <div className={cn("transition-opacity duration-700", stage === "headline" ? "opacity-100" : "opacity-0")}>
            <DisplayTitle as="p" xl before="Find out what a stock is " accent="worth" after="," className="r-reveal mx-auto max-w-[56rem]" />
            <p className="r-reveal r-lead mt-4 !text-white/85" style={delay(300)}>not just the price.</p>
          </div>
        </div>

        {stage !== "welcome" && (
          <button onClick={onSkip} className="r-mono absolute right-6 top-6 z-10 rounded-full border border-white/15 bg-black/50 px-4 py-2 !text-white/80 hover:!text-white">Skip intro →</button>
        )}
      </div>
    </section>
  );
}
