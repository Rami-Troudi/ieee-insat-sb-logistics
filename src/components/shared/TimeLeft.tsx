import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { timeLeft } from "@/lib/time-left";
import { cn } from "@/lib/utils";

const tones = {
  calm: "border-[var(--info-border)] bg-[var(--info-bg)] text-[var(--info-text)]",
  soon: "border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning-text)]",
  late: "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]",
};

/** A countdown to the pickup or the return that keeps running while the page is open. */
export function TimeLeft({
  reservation,
  className,
}: {
  reservation: Parameters<typeof timeLeft>[0];
  className?: string;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(timer);
  }, []);

  const left = timeLeft(reservation, now);
  if (!left) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums",
        tones[left.tone],
        className
      )}
    >
      <Timer className="h-3.5 w-3.5" />
      {left.text}
    </span>
  );
}
