import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import Lenis from "lenis";
import "lenis/dist/lenis.css";

function shouldUseNativeScroll(node: HTMLElement) {
  if (node.closest("[data-lenis-prevent], [role='dialog'], [role='alertdialog'], [data-radix-scroll-area-viewport]")) {
    return true;
  }

  let current: HTMLElement | null = node;
  while (current && current !== document.body) {
    const style = window.getComputedStyle(current);
    const scrollsY = (style.overflowY === "auto" || style.overflowY === "scroll") && current.scrollHeight > current.clientHeight;
    const scrollsX = (style.overflowX === "auto" || style.overflowX === "scroll") && current.scrollWidth > current.clientWidth;
    if (scrollsY || scrollsX) return true;
    current = current.parentElement;
  }
  return false;
}

/** One app-shell scroll controller; touch and nested scrollers remain native. */
export default function MotionSystem({ children }: { children: ReactNode }) {
  const location = useLocation();
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const configure = () => {
      lenisRef.current?.destroy();
      lenisRef.current = null;
      if (media.matches) return;

      lenisRef.current = new Lenis({
        autoRaf: true,
        duration: 1.1,
        smoothWheel: true,
        syncTouch: false,
        respectReducedMotion: true,
        stopInertiaOnNavigate: true,
        anchors: { duration: 1.1 },
        prevent: shouldUseNativeScroll,
      });
    };

    configure();
    media.addEventListener("change", configure);
    return () => {
      media.removeEventListener("change", configure);
      lenisRef.current?.destroy();
      lenisRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true, force: true });
    } else {
      window.scrollTo(0, 0);
    }
  }, [location.pathname]);

  return children;
}
