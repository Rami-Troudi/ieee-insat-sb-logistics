/** The wireframe globe and orbiting star from the branch site, as a light decorative SVG. */
export function Globe({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 240 200"
      className={className}
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <g transform="rotate(-14 120 100)" strokeOpacity="0.55">
        <circle cx="120" cy="100" r="66" strokeOpacity="0.9" />
        {[14, 38, 56].map((rx) => (
          <ellipse key={rx} cx="120" cy="100" rx={rx} ry="66" />
        ))}
        {[-44, -22, 0, 22, 44].map((y) => {
          const half = Math.sqrt(66 ** 2 - y ** 2);
          return (
            <path
              key={y}
              d={`M${120 - half} ${100 + y} Q120 ${100 + y + 16} ${120 + half} ${100 + y}`}
            />
          );
        })}
      </g>
      <ellipse
        cx="120"
        cy="100"
        rx="112"
        ry="34"
        transform="rotate(-20 120 100)"
        strokeOpacity="0.6"
      />
      <path
        d="M18 128 l3 10 10 3 -10 3 -3 10 -3 -10 -10 -3 10 -3z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}
