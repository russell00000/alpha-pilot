import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { DisplayTitle, Pill, TypeMono, delay } from "@/components/relay/kit";
import { cn } from "@/lib/utils";
import { INTRO } from "./intro-config";

/**
 * Homepage intro, played as one smooth film (scripts/build-intro-film.py retimes the clips to a steady cruise and
 * synthesises in-between frames, 60 fps on desktop). Welcome over a slow loop of the door → "Step inside" (or a
 * scroll / swipe / key) plays the film → the message rests on the dusk rooftops → the edges darken → the homepage,
 * whose hero shows the same frame, blends in as this overlay fades. Skip any time; never for reduced motion.
 * The stage is written to body[data-film] only when it changes; the homepage chrome reads it to wait for arrival.
 */
type Stage = "welcome" | "film" | "message" | "settle" | "arrive";

export function shouldShowIntro() {
  if (typeof window === "undefined") return false;
  if (new URLSearchParams(window.location.search).has("intro")) return true;   // ?intro forces it (QA)
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try { return localStorage.getItem(INTRO.seenKey) !== "1"; } catch { return true; }
}

export default function FilmIntro({ onDone }: { onDone: () => void }) {
  const [stage, setStage] = useState<Stage>("welcome");
  // The desktop film is 9.4 MB. preload="auto" fetched all of it the moment
  // this overlay mounted -- before the reader had chosen between "Step inside"
  // and "Skip to homepage" -- so everyone who skipped paid for it anyway. Both
  // files are faststart (moov ahead of mdat), so playback streams and does not
  // need the whole file buffered first.
  const [warm, setWarm] = useState(false);
  // The message rises over the film's last seconds, so motion never stops dead.
  const [messageUp, setMessageUp] = useState(false);
  const film = useRef<HTMLVideoElement>(null);
  const timers = useRef<number[]>([]);
  const small = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  const src = small ? INTRO.film.mobile : INTRO.film.desktop;
  const at = (ms: number, fn: () => void) => { timers.current.push(window.setTimeout(fn, ms)); };

  const arrive = useCallback(() => {
    try { localStorage.setItem(INTRO.seenKey, "1"); } catch { /* storage unavailable: show again next time */ }
    setStage("arrive");
    at(INTRO.film.fadeMs, onDone);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDone]);

  /** Fires on every frame: lifts the message once the film is within its lead of the end. */
  const onProgress = useCallback(() => {
    const v = film.current; if (!v || !Number.isFinite(v.duration)) return;
    const leftMs = ((v.duration - v.currentTime) / (v.playbackRate || 1)) * 1000;
    if (leftMs <= INTRO.film.messageLeadMs) setMessageUp(true);
  }, []);

  const finishFilm = useCallback(() => {
    setMessageUp(true);
    setStage("message");
    at(INTRO.film.messageMs, () => setStage("settle"));
    at(INTRO.film.messageMs + INTRO.film.settleMs, arrive);
  }, [arrive]);

  const start = useCallback(() => {
    if (stage !== "welcome") return;
    const v = film.current; if (!v) return arrive();
    setWarm(true);
    setStage("film");
    v.currentTime = 0;
    v.playbackRate = INTRO.film.playbackRate;
    void v.play().catch(() => arrive());
  }, [stage, arrive]);

  // Page stays put while the film plays; a scroll, swipe or key on the welcome starts it.
  useEffect(() => {
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const go = (e: Event) => { if (e instanceof KeyboardEvent && e.key === "Escape") { arrive(); return; } start(); };
    window.addEventListener("wheel", go, { passive: true });
    window.addEventListener("touchmove", go, { passive: true });
    window.addEventListener("keydown", go);
    return () => {
      document.documentElement.style.overflow = prev;
      window.removeEventListener("wheel", go); window.removeEventListener("touchmove", go); window.removeEventListener("keydown", go);
    };
  }, [start, arrive]);

  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);

  useEffect(() => {
    document.body.dataset.film = stage;
    return () => { delete document.body.dataset.film; };
  }, [stage]);

  const playing = stage === "film" || stage === "message" || stage === "settle" || stage === "arrive";
  return createPortal(
    <div aria-label="Welcome to Vantage" role="dialog" aria-modal={stage !== "arrive"}
      className={cn("fixed inset-0 z-[200] overflow-hidden bg-black transition-opacity ease-out", stage === "arrive" ? "pointer-events-none opacity-0" : "opacity-100")}
      style={{ transitionDuration: `${INTRO.film.fadeMs}ms` }}>
      {/* Welcome shows the film's exact first frame as a still, so "Step inside" starts with no jump or sway */}
      <img className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-300", playing ? "opacity-0" : "opacity-100")}
        style={{ objectPosition: `${INTRO.film.focusX * 100}% 50%` }}
        src={INTRO.film.poster} alt="" aria-hidden="true" decoding="async" fetchPriority="high" />
      <video ref={film} className={cn("absolute inset-0 h-full w-full object-cover", playing ? "opacity-100" : "opacity-0")}
        style={{ objectPosition: `${INTRO.film.focusX * 100}% 50%` }}
        src={src} muted playsInline preload={warm ? "auto" : "metadata"} aria-hidden="true" onTimeUpdate={onProgress} onEnded={finishFilm} />

      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.45) 0%, transparent 26%, transparent 45%, rgba(0,0,0,0.82) 100%)" }} />

      {/* Welcome */}
      <div data-in="" className={cn("r-page absolute inset-x-0 bottom-0 pb-[11vh] transition-all duration-700", stage === "welcome" ? "opacity-100" : "pointer-events-none translate-y-3 opacity-0")}>
        <TypeMono text="Welcome to Vantage" className="!text-white/80" ms={300} />
        <DisplayTitle as="h1" xl before="Every stock has a price. " accent="Few know its worth" after="." className="r-reveal mt-5 max-w-[52rem]" style={delay(200)} />
        <div className="r-reveal mt-8 flex flex-wrap items-center gap-3" style={delay(450)}>
          {/* Hover or keyboard focus is enough intent to start buffering. */}
          <Pill onClick={start} onPointerEnter={() => setWarm(true)} onFocus={() => setWarm(true)}>Step inside</Pill>
          <Pill variant="glass" onClick={arrive}>Skip to homepage</Pill>
        </div>
      </div>

      {/* Message on the dusk rooftops */}
      <div aria-hidden className={cn("pointer-events-none absolute inset-0 transition-opacity duration-1000", messageUp ? "opacity-100" : "opacity-0")}
        style={{ background: "linear-gradient(0deg, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.35) 38%, transparent 62%)" } as CSSProperties} />
      <div data-in={messageUp ? "" : undefined} className="r-page pointer-events-none absolute inset-x-0 bottom-0 pb-[12vh]">
        <div className={cn("max-w-[44rem] transition-opacity duration-700", messageUp ? "opacity-100" : "opacity-0")}>
          <p className="r-reveal r-mono !text-white/70">Vantage</p>
          <div className="r-rule mt-4 w-24 !bg-white/30" />
          <p className="r-reveal mt-6 text-[clamp(2rem,3.6vw,3.4rem)] font-semibold leading-[1.08] tracking-[-0.035em] text-white" style={delay(120)}>
            Find out what a stock is worth,
            <span className="block text-[1.08em] font-normal italic tracking-[-0.01em] text-white/80" style={{ fontFamily: "var(--font-serif)" }}>not just the price.</span>
          </p>
        </div>
      </div>

      {/* Settle: edges darken gently inward, matching the homepage hero's own shading, so the hand-off is invisible. */}
      <div aria-hidden className={cn("pointer-events-none absolute inset-0 transition-opacity ease-out", stage === "settle" || stage === "arrive" ? "opacity-100" : "opacity-0")}
        style={{ background: INTRO.film.settleShade, transitionDuration: `${INTRO.film.settleMs}ms` }} />

      {stage !== "welcome" && stage !== "arrive" && (
        <button onClick={arrive} className="r-mono absolute right-6 top-6 z-10 rounded-full border border-white/15 bg-black/50 px-4 py-2 !text-white/80 hover:!text-white">Skip intro →</button>
      )}
    </div>,
    document.body,
  );
}
