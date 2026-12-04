import { useState } from "react";
import Header from "@/components/Header";
import LandingHero from "@/components/LandingHero";
import TickerBar from "@/components/TickerBar";
import { ClosingCta, FeaturedValuations, HowWeValue, MarketsToday } from "@/components/home/HomeSections";
import ScrollFilm, { shouldShowIntro } from "@/components/intro/ScrollFilm";
import { INTRO } from "@/components/intro/intro-config";

/** Homepage: the scroll-driven intro film on a first visit (door → street → skyline), then the skyline hero and the editorial page. */
const Index = () => {
  const [intro, setIntro] = useState(shouldShowIntro);
  return (
    <div className="relative min-h-screen bg-background">
      {intro && <ScrollFilm onSkip={() => { try { localStorage.setItem(INTRO.seenKey, "1"); } catch { /* ignore */ } setIntro(false); window.scrollTo(0, 0); }} />}
      <Header />
      <TickerBar />
      <main className="relative">
        <LandingHero />
        <HowWeValue />
        <FeaturedValuations />
        <MarketsToday />
        <ClosingCta />
      </main>
    </div>
  );
};

export default Index;
