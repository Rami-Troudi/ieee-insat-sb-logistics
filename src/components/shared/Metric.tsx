import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { CountUp } from "@/components/shared/CountUp";
import { Globe } from "@/components/shared/Globe";
import { cn } from "@/lib/utils";

/** The "in numbers" panel from the branch site. */
export function MetricPanel({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="Today in numbers"
      className="relative overflow-hidden rounded-2xl bg-gradient-mesh p-3 sm:p-5 text-white shadow-elevation"
    >
      <Globe className="absolute -right-8 -top-10 w-64 text-white/25" />
      <div className="relative grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">{children}</div>
    </section>
  );
}

export function Metric({
  label,
  value,
  description,
  icon: Icon,
  alert = false,
}: {
  label: string;
  value: string | number;
  description: string;
  icon: LucideIcon;
  alert?: boolean;
}) {
  return (
    <div className={cn("rounded-xl p-3 sm:p-4", alert && "bg-white text-[#b01232]")}>
      <div className="flex items-center gap-2 text-xs sm:text-xs font-semibold uppercase tracking-wider">
        <Icon className="w-4 h-4 shrink-0" />
        <span>{label}</span>
      </div>
      <div className="mt-1 font-display text-4xl sm:text-5xl font-bold tracking-tight">
        {typeof value === "number" ? <CountUp value={value} /> : value}
      </div>
      <p className={cn("mt-1 text-xs", !alert && "text-white/85")}>{description}</p>
    </div>
  );
}
