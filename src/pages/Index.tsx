import Header from "@/components/Header";
import LandingHero from "@/components/LandingHero";
import TickerBar from "@/components/TickerBar";
import { ClosingCta, FeaturedValuations, HowWeValue, MarketsToday } from "@/components/home/HomeSections";

/** Homepage: cinematic hero, then a calm editorial page (approach → latest valuations → markets → get started). */
const Index = () => (
  <div className="relative min-h-screen bg-background">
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

export default Index;
