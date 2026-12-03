import { motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { useEffect, useState, type PointerEvent, type ReactNode } from "react";

const MAX_TILT = 4;

/** Desktop-only tilt and semantic cyan cursor highlight; never used on data tables. */
export default function TiltCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  const reducedMotion = useReducedMotion();
  const [finePointer, setFinePointer] = useState(false);
  const rotateXValue = useMotionValue(0);
  const rotateYValue = useMotionValue(0);
  const rotateX = useSpring(rotateXValue, { stiffness: 260, damping: 26 });
  const rotateY = useSpring(rotateYValue, { stiffness: 260, damping: 26 });
  const highlightX = useMotionValue(0);
  const highlightY = useMotionValue(0);
  const highlightOpacity = useMotionValue(0);
  const highlight = useMotionTemplate`radial-gradient(220px circle at ${highlightX}px ${highlightY}px, hsl(var(--primary) / 0.09), transparent 72%)`;
  const enabled = !reducedMotion && finePointer;

  useEffect(() => {
    const media = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => setFinePointer(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!enabled) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    highlightX.set(x);
    highlightY.set(y);
    rotateYValue.set(((x / bounds.width) - 0.5) * MAX_TILT * 2);
    rotateXValue.set(-((y / bounds.height) - 0.5) * MAX_TILT * 2);
  };

  const onPointerLeave = () => {
    rotateXValue.set(0);
    rotateYValue.set(0);
    highlightOpacity.set(0);
  };

  return (
    <motion.div
      className={`relative h-full [transform-style:preserve-3d] ${className}`}
      style={enabled ? { rotateX, rotateY, transformPerspective: 900 } : undefined}
      onPointerMove={onPointerMove}
      onPointerEnter={() => enabled && highlightOpacity.set(1)}
      onPointerLeave={onPointerLeave}
    >
      {children}
      {enabled && (
        <motion.div
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
          style={{ background: highlight, opacity: highlightOpacity }}
          aria-hidden="true"
        />
      )}
    </motion.div>
  );
}
