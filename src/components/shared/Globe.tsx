import { useEffect, useRef } from "react";
import { useReducedMotion } from "@/lib/motion";

const RADIUS = 66;
const MERIDIANS = [0, 1, 2, 3];
/** The globe takes 40 seconds to turn and its star 16 to go round. 15 pictures a second suffice. */
const FRAME_MS = 66;

const meridian = (index: number, now: number) =>
  Math.abs(RADIUS * Math.cos(((index * 45 + 12 + now * 0.009) * Math.PI) / 180)).toFixed(1);
function starPosition(now: number) {
  const angle = Math.PI * 0.94 - (now / 16_000) * 2 * Math.PI;
  return `translate(${(120 + 112 * Math.cos(angle)).toFixed(1)} ${(100 + 34 * Math.sin(angle)).toFixed(1)})`;
}

/** The wireframe globe from the branch site: it turns slowly while its star goes round it. */
export function Globe({ className }: { className?: string }) {
  const globe = useRef<SVGSVGElement>(null);
  const still = useReducedMotion();

  useEffect(() => {
    const svg = globe.current;
    if (!svg || still) return;
    const meridians = svg.querySelectorAll("[data-meridian]");
    const star = svg.querySelector("[data-star]");
    const draw = () => {
      if (document.hidden) return;
      const now = performance.now();
      meridians.forEach((line, index) => line.setAttribute("rx", meridian(index, now)));
      star?.setAttribute("transform", starPosition(now));
    };
    // It only turns while it can be seen.
    let timer = 0;
    const observer = new IntersectionObserver(([entry]) => {
      window.clearInterval(timer);
      if (entry.isIntersecting) timer = window.setInterval(draw, FRAME_MS);
    });
    observer.observe(svg);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [still]);

  return (
    <svg
      ref={globe}
      viewBox="0 0 240 200"
      className={className}
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <g transform="rotate(-14 120 100)" strokeOpacity="0.55">
        <circle cx="120" cy="100" r={RADIUS} strokeOpacity="0.9" />
        {MERIDIANS.map((index) => (
          <ellipse
            key={index}
            data-meridian
            cx="120"
            cy="100"
            rx={meridian(index, 0)}
            ry={RADIUS}
          />
        ))}
        {[-44, -22, 0, 22, 44].map((y) => {
          const half = Math.sqrt(RADIUS ** 2 - y ** 2);
          return (
            <path
              key={y}
              d={`M${120 - half} ${100 + y} Q120 ${100 + y + 16} ${120 + half} ${100 + y}`}
            />
          );
        })}
      </g>
      <g transform="rotate(-20 120 100)">
        <ellipse cx="120" cy="100" rx="112" ry="34" strokeOpacity="0.6" />
        <path
          data-star
          d="M0 -13l3 10 10 3-10 3-3 10-3-10-10-3 10-3z"
          transform={starPosition(0)}
          fill="currentColor"
          stroke="none"
        />
      </g>
    </svg>
  );
}
