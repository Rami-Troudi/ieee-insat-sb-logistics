import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/motion";

const DURATION = 800;

/** A number that counts from what it showed before to its new value. */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? value : 0));
  const latest = useRef(shown);

  useEffect(() => {
    const from = latest.current;
    if (from === value) return;
    const started = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const progress = prefersReducedMotion() ? 1 : Math.min(1, (now - started) / DURATION);
      latest.current = Math.round(from + (value - from) * (1 - (1 - progress) ** 3));
      setShown(latest.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return <span className="tabular-nums">{shown}</span>;
}
