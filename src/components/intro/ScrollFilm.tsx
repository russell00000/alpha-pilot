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

/** Page progress (0–1) → film progress (0–1); the last `hold` of the scroll rests on the final frame. */
const filmAt = (pageP: number) => Math.min(1, pageP / (1 - INTRO.sequence.hold));

/** Film progress → fractional frame index through the cumulative motion curve (constant perceived camera speed). */
function frameFor(f: number, cum: number[] | null, count: number) {
  if (!cum || cum.length !== count) return f * (count - 1);
  let lo = 0, hi = count - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= f) lo = mid; else hi = mid; }
  const span = cum[hi] - cum[lo];
  return lo + (span > 0 ? (f - cum[lo]) / span : 0);
}

type Stage = "welcome" | "travel" | "headline" | "settle" | "arrive";

export default function ScrollFilm({ onSkip }: { onSkip: () => void }) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const frames = useRef<(HTMLImageElement | null)[]>([]);
  const [stage, setStage] = useState<Stage>("welcome");
  const motion = useRef<number[] | null>(null);
  const [loaded, setLoaded] = useState(false);
  const small = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  const set = small ? INTRO.sequence.mobile : INTRO.sequence.desktop;
  const count = INTRO.sequence.count;

  // Load frames: every 6th first (so scrubbing works at once), then fill in the rest.
  useEffect(() => {
    let cancelled = false;
    frames.current = new Array(count).fill(null);
    fetch(INTRO.sequence.motion).then(r => r.ok ? r.json() : null).then(j => { if (!cancelled && Array.isArray(j)) motion.current = j; }).catch(() => {});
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

  /** Draws film position `pos` (fractional frame index), cross-fading the two nearest frames for a smooth glide. */
  const draw = (pos: number) => {
    const c = canvas.current; if (!c) return;
    const i0 = Math.floor(pos), t = pos - i0;
    const a = nearest(i0), b = t > 0.02 ? frames.current[Math.min(count - 1, i0 + 1)] : null;
    if (!a) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth * dpr, h = c.clientHeight * dpr;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext("2d"); if (!ctx) return;
    const paint = (img: HTMLImageElement, alpha: number) => {
      const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);      // object-fit: cover
      const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, (w - dw) * INTRO.sequence.focusX, (h - dh) / 2, dw, dh);
    };
    paint(a, 1);
    if (b) paint(b, t);
    ctx.globalAlpha = 1;
  };

  // The camera eases toward the scroll position every animation frame (the "glide"), so wheel steps never jump.
  useEffect(() => {
    let raf = 0, pos = 0, target = 0, lastDrawn = -1, running = false;
    const measure = () => {
      const el = section.current; if (!el) return 0;
      const r = el.getBoundingClientRect();
      return Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - window.innerHeight)));
    };
    const loop = () => {
      const p = measure();
      const f = filmAt(p);
      target = frameFor(f, motion.current, count);
      pos += (target - pos) * INTRO.sequence.ease;
      if (Math.abs(target - pos) < 0.01) pos = target;
      if (Math.abs(pos - lastDrawn) > 0.005) { lastDrawn = pos; draw(pos); }
      const q = INTRO.sequence;
      const next: Stage = p < 0.03 ? "welcome" : p >= q.arriveFrom ? "arrive" : p >= q.settleFrom ? "settle" : f >= q.headlineFrom ? "headline" : "travel";
      setStage((s) => (s === next ? s : next));
      if (p > 0.98) { try { localStorage.setItem(INTRO.seenKey, "1"); } catch { /* ignore */ } }
      // keep animating only while catching up; scroll events restart the loop
      if (pos !== target) raf = requestAnimationFrame(loop); else running = false;
    };
    const kick = () => { if (!running) { running = true; raf = requestAnimationFrame(loop); } };
    const onResize = () => { lastDrawn = -1; kick(); };
    pos = frameFor(filmAt(measure()), motion.current, count); draw(pos); kick();
    window.addEventListener("scroll", kick, { passive: true });
    window.addEventListener("resize", onResize);
    return () => { window.removeEventListener("scroll", kick); window.removeEventListener("resize", onResize); cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  // The homepage (nav, hero copy) reads this to stay hidden until arrival, then blend in over the final frame.
  // Written only when the stage changes, never per frame.
  useEffect(() => {
    document.body.dataset.film = stage;
    return () => { delete document.body.dataset.film; };
  }, [stage]);

  const stepInside = () => {
    const el = section.current; if (!el) return;
    window.scrollTo({ top: el.offsetTop + (el.offsetHeight - window.innerHeight) * 0.3, behavior: "smooth" });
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
          style={{ background: "linear-gradient(0deg, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.35) 38%, transparent 62%)" } as CSSProperties} />
        {/* Arrival: the edges darken gently inward and the left side deepens for the homepage copy. */}
        <div aria-hidden className={cn("pointer-events-none absolute inset-0 transition-opacity duration-[1600ms] ease-out", stage === "settle" || stage === "arrive" ? "opacity-100" : "opacity-0")}
          style={{ background: "radial-gradient(ellipse 75% 70% at 60% 45%, transparent 35%, rgba(0,0,0,0.72) 100%), linear-gradient(90deg, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.35) 40%, transparent 70%)" } as CSSProperties} />
        <div data-in={stage === "headline" ? "" : undefined} className="r-page pointer-events-none absolute inset-x-0 bottom-0 pb-[12vh]">
          <div className={cn("max-w-[44rem] transition-opacity duration-700", stage === "headline" ? "opacity-100" : "opacity-0")}>
            <p className="r-reveal r-mono !text-white/70">Vantage</p>
            <div className="r-rule mt-4 w-24 !bg-white/30" />
            <p className="r-reveal mt-6 text-[clamp(2rem,3.6vw,3.4rem)] font-semibold leading-[1.08] tracking-[-0.035em] text-white" style={delay(120)}>
              Find out what a stock is worth,
              <span className="block text-[1.08em] font-normal italic tracking-[-0.01em] text-white/80" style={{ fontFamily: "var(--font-serif)" }}>not just the price.</span>
            </p>
          </div>
        </div>

        {(stage === "travel" || stage === "headline" || stage === "settle") && (
          <button onClick={onSkip} className="r-mono absolute right-6 top-6 z-10 rounded-full border border-white/15 bg-black/50 px-4 py-2 !text-white/80 hover:!text-white">Skip intro →</button>
        )}
      </div>
    </section>
  );
}
