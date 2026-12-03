import { animate, motion, useInView, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { useEffect, useRef } from "react";

interface CountUpProps {
  value: number | null | undefined;
  format: (value: number) => string;
  className?: string;
}

/** Animates only visible, finite values and always lands on the exact formatted target. */
export default function CountUp({ value, format, className }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { amount: 0.4 });
  const reducedMotion = useReducedMotion();
  const number = useMotionValue(0);
  const previousValue = useRef(0);
  const formatRef = useRef(format);
  formatRef.current = format;
  const text = useTransform(number, (latest) => formatRef.current(latest));
  const valid = typeof value === "number" && Number.isFinite(value);

  useEffect(() => {
    if (!valid) return;
    if (reducedMotion) {
      number.set(value);
      previousValue.current = value;
      return;
    }
    if (!inView) return;

    number.set(previousValue.current);
    const controls = animate(number, value, {
      duration: 0.8,
      ease: "easeOut",
      onComplete: () => number.set(value),
    });
    previousValue.current = value;
    return () => controls.stop();
  }, [inView, number, reducedMotion, valid, value]);

  return (
    <motion.span ref={ref} className={className}>
      {valid ? text : "-"}
    </motion.span>
  );
}
