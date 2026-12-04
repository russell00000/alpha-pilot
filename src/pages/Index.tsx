import { useState } from "react";
import Header from "@/components/Header";
import LandingHero from "@/components/LandingHero";
import TickerBar from "@/components/TickerBar";
import { ClosingCta, FeaturedValuations, HowWeValue, MarketsToday } from "@/components/home/HomeSections";
import IntroSequence, { shouldShowIntro } from "@/components/intro/IntroSequence";

/** Homepage: the intro film on a first visit (door → street → skyline), then the skyline hero and the editorial page. */
const Index = () => {
  const [intro, setIntro] = useState(shouldShowIntro);
  return (
    <div className="relative min-h-screen bg-background">
      {intro && <IntroSequence onDone={() => setIntro(false)} />}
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
