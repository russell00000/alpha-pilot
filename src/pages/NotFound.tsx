import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import Header from "@/components/Header";
import { DisplayTitle, Pill, TypeMono } from "@/components/relay/kit";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-background">
      <Header />
      {/* data-in resolves the reveal animations immediately: this page has no
          scroll observer, and .r-type is width:0 until something sets it. */}
      <main data-in="" className="r-page flex min-h-[70vh] flex-col justify-center py-20">
        <div className="max-w-[34rem]">
          <TypeMono text="404" />
          <DisplayTitle as="h1" before={"That page isn\u2019t "} accent="here" after="." className="r-reveal mt-5" />
          <p className="r-lead r-reveal mt-5">
            The link may be out of date, or the address mistyped. Everything else is where you left it.
          </p>
          <div className="r-reveal mt-8 flex flex-wrap items-center gap-3">
            <Pill to="/">Back to the homepage</Pill>
            <Pill to="/markets" variant="glass">Search a stock</Pill>
          </div>
        </div>
      </main>
    </div>
  );
};

export default NotFound;
