import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DisplayTitle, Pill, TypeMono, delay } from "@/components/relay/kit";
import { cn } from "@/lib/utils";
import { INTRO } from "./intro-config";

/**
 * Cinematic intro over the homepage: a door at night ("Step inside") → the film plays shot by shot
 * → the closing headline → the overlay fades away onto the homepage, whose hero shows the same skyline.
 * Shown once per browser (localStorage, guarded); Skip is always available; reduced motion never sees it.
 */
type Phase = "welcome" | "travel" | "arrive" | "done";

const seen = () => { try { return localStorage.getItem(INTRO.seenKey) === "1"; } catch { return false; } };
const markSeen = () => { try { localStorage.setItem(INTRO.seenKey, "1"); } catch { /* storage unavailable: show again next time */ } };

export function shouldShowIntro() {
  if (typeof window === "undefined") return false;
  if (new URLSearchParams(window.location.search).has("intro")) return true;   // ?intro forces it (QA)
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return !seen();
}

export default function IntroSequence({ onDone }: { onDone: () => void }) {
  const [phase, setPhase] = useState<Phase>("welcome");
  const [shot, setShot] = useState(0);
  const [flash, setFlash] = useState(false);
  const [headline, setHeadline] = useState(false);
  const vids = useRef<(HTMLVideoElement | null)[]>([]);
  const shots = INTRO.shots;

  const finish = useCallback(() => {
    markSeen();
    setPhase("arrive");
    window.setTimeout(() => { setPhase("done"); onDone(); }, 1100);
  }, [onDone]);

  // Lock page scroll while the intro is up.
  useEffect(() => {
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = prev; };
  }, []);

  // Escape skips.
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") finish(); };
    window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on);
  }, [finish]);

  const start = () => {
    setFlash(true);
    window.setTimeout(() => setFlash(false), 900);
    setPhase("travel"); setShot(0);
    const v = vids.current[0];
    if (v) { v.currentTime = 0; void v.play().catch(() => finish()); } else finish();
    if (INTRO.headlineAt === 0) window.setTimeout(() => setHeadline(true), INTRO.headlineDelayMs);
  };

  const onEnded = (i: number) => {
    const next = i + 1;
    if (next >= shots.length) { setHeadline(true); window.setTimeout(finish, 1800); return; }
    setShot(next);
    if (next === INTRO.headlineAt) window.setTimeout(() => setHeadline(true), INTRO.headlineDelayMs);
    const v = vids.current[next];
    if (v) { v.currentTime = 0; void v.play().catch(() => finish()); }
  };

  if (phase === "done") return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Welcome to Vantage"
      className={cn("fixed inset-0 z-[200] overflow-hidden bg-black transition-opacity duration-1000", phase === "arrive" ? "pointer-events-none opacity-0" : "opacity-100")}>
      {/* Welcome loop */}
      <video className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-700", phase === "welcome" ? "opacity-100" : "opacity-0")}
        src={INTRO.idle.src} poster={INTRO.idle.poster} autoPlay muted loop playsInline preload="auto" aria-hidden="true" />
      {/* Film shots, stacked; only the current one is visible. */}
      {shots.map((s, i) => (
        <video key={s.src} ref={(el) => (vids.current[i] = el)} src={s.src} muted playsInline preload="auto" aria-hidden="true"
          onEnded={() => onEnded(i)}
          className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-500", phase !== "welcome" && shot === i ? "opacity-100" : "opacity-0")} />
      ))}
      {/* Light bloom as we pass through the door. */}
      <div aria-hidden className={cn("pointer-events-none absolute inset-0 transition-opacity", flash ? "opacity-100 duration-300" : "opacity-0 duration-700")}
        style={{ background: "radial-gradient(ellipse 60% 70% at 50% 55%, rgba(255,244,214,0.95), rgba(255,226,170,0.35) 45%, transparent 75%)" }} />
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.55) 0%, transparent 30%, transparent 60%, rgba(0,0,0,0.7) 100%)" }} />

      {/* Welcome copy */}
      <div data-in="" className={cn("absolute inset-x-0 bottom-0 r-page pb-[12vh] transition-opacity duration-500", phase === "welcome" ? "opacity-100" : "pointer-events-none opacity-0")}>
        <TypeMono text="Welcome to Vantage" className="!text-white/80" ms={300} />
        <DisplayTitle as="h1" xl before="Every stock has a price. " accent="Few know its worth" after="." className="r-reveal mt-5 max-w-[52rem]" style={delay(200)} />
        <div className="r-reveal mt-8 flex flex-wrap items-center gap-3" style={delay(450)}>
          <Pill onClick={start}>Step inside</Pill>
          <Pill variant="glass" onClick={finish}>Skip to homepage</Pill>
        </div>
      </div>

      {/* Closing headline over the skyline */}
      <div aria-hidden className={cn("pointer-events-none absolute inset-0 transition-opacity duration-1000", headline ? "opacity-100" : "opacity-0")}
        style={{ background: "radial-gradient(ellipse 55% 42% at 50% 50%, rgba(0,0,0,0.62), rgba(0,0,0,0.25) 60%, transparent 85%)" }} />
      <div data-in={headline ? "" : undefined} className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center">
        {headline && (
          <div>
            <DisplayTitle as="p" xl before="Find out what a stock is " accent="worth" after="," className="r-reveal mx-auto max-w-[56rem]" />
            <p className="r-reveal r-lead mt-4 !text-white/80" style={delay(350)}>not just the price.</p>
          </div>
        )}
      </div>

      {phase !== "welcome" && (
        <button onClick={finish} className="r-mono absolute right-6 top-6 z-10 rounded-full border border-white/15 bg-black/40 px-4 py-2 !text-white/80 backdrop-blur-md hover:!text-white">Skip intro →</button>
      )}
    </div>,
    document.body,
  );
}
