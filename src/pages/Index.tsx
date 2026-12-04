import { useCallback, useRef, useState } from "react";
import Header from "@/components/Header";
import QuickActions from "@/components/QuickActions";
import MarketOverview from "@/components/MarketOverview";
import AIChat from "@/components/AIChat";
import TrendingNews from "@/components/TrendingNews";
import LandingHero from "@/components/LandingHero";
import TickerBar from "@/components/TickerBar";
import Reveal from "@/components/motion/Reveal";
import FilmIntro, { shouldShowIntro } from "@/components/intro/FilmIntro";

/** Homepage: the intro film on a first visit, the skyline hero, then the original working sections
 * (quick actions, market overview beside a resizable AI chat, trending news). */
const Index = () => {
  const [intro, setIntro] = useState(shouldShowIntro);
  // Chat panel width as % of the row (lg+ only). Min 28, Max 60.
  const [chatPct, setChatPct] = useState(40);
  const rowRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const onDragStart = useCallback((e: React.PointerEvent) => {
    draggingRef.current = true;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, []);

  const onDragMove = useCallback((e: React.PointerEvent) => {
    if (!draggingRef.current || !rowRef.current) return;
    const rect = rowRef.current.getBoundingClientRect();
    const pct = ((rect.right - e.clientX) / rect.width) * 100;
    setChatPct(Math.min(60, Math.max(28, pct)));
  }, []);

  const onDragEnd = useCallback((e: React.PointerEvent) => {
    draggingRef.current = false;
    try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* Capture may already be released. */ }
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }, []);

  return (
    <div className="relative min-h-screen bg-background">
      {intro && <FilmIntro onDone={() => setIntro(false)} />}
      <Header />
      <div className="r-film-chrome relative z-40"><TickerBar /></div>

      <main className="relative">
        <LandingHero />

        <section className="r-page pt-10 md:pt-14">
          <QuickActions />
        </section>

        <section ref={rowRef} className="r-page mt-14 flex flex-col gap-6 md:mt-20 lg:flex-row">
          <div className="w-full min-w-0 lg:w-auto lg:flex-1">
            <Reveal>
              <MarketOverview />
            </Reveal>
          </div>
          <div
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            onPointerCancel={onDragEnd}
            className="hidden lg:flex items-center justify-center w-2 -mx-2 cursor-col-resize touch-none"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize panels"
          >
            <div className="h-20 w-px bg-border" />
          </div>
          <div className="w-full min-w-0 lg:w-auto lg:pt-[5.25rem]" style={{ flexBasis: `${chatPct}%`, flexGrow: 0, flexShrink: 0 }}>
            <AIChat onResetSize={() => setChatPct(40)} />
          </div>
        </section>

        <section className="r-page mt-14 pb-20 md:mt-20 md:pb-28">
          <Reveal>
            <TrendingNews />
          </Reveal>
        </section>
      </main>
    </div>
  );
};

export default Index;
