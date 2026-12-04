import { useState } from "react";
import Header from "@/components/Header";
import LandingHero from "@/components/LandingHero";
import TickerBar from "@/components/TickerBar";
import { ClosingCta, FeaturedValuations, HowWeValue, MarketsToday } from "@/components/home/HomeSections";
import FilmIntro, { shouldShowIntro } from "@/components/intro/FilmIntro";

/** Homepage: the intro film on a first visit (door → street → skyline), then the skyline hero and the editorial page. */
const Index = () => {
  const [intro, setIntro] = useState(shouldShowIntro);
  return (
    <div className="relative min-h-screen bg-background">
      {intro && <FilmIntro onDone={() => setIntro(false)} />}
      <Header />
      <div className="r-film-chrome relative z-40"><TickerBar /></div>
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
