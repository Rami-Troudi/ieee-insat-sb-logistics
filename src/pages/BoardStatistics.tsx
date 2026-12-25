import { useEffect, useState } from "react";
import type { StatisticsDTO } from "@/shared/contracts";
import { CountUp } from "@/components/shared/CountUp";
import { ErrorState } from "@/components/shared/FeedbackStates";
import { LoadingState } from "@/components/shared/LoadingState";
import { PageHeading } from "@/components/shared/PageHeading";
import { api, remembered } from "@/lib/api";
import { order } from "@/lib/motion";
import { useUrlState } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const periods = [
  { days: 30, label: "30 days" },
  { days: 90, label: "3 months" },
  { days: 365, label: "1 year" },
];
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? "" : "s"}`;

function duration(minutes: number | null) {
  if (minutes === null) return "—";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h` : count(Math.round(hours / 24), "day");
}

function daysWithNothingLeft(share: number, days: number) {
  const total = share * days;
  if (!total) return "Never ran out";
  return total < 1
    ? "Ran out for less than a day"
    : `Ran out for ${count(Math.round(total), "day")}`;
}

function Tile({ label, value, detail }: { label: string; value: string | number; detail: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-3xl font-semibold text-foreground">
        {typeof value === "number" ? <CountUp value={value} /> : value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

export default function BoardStatistics() {
  const [days, setDays] = useUrlState(
    "days",
    "90",
    periods.map((period) => String(period.days))
  );
  const [data, setData] = useState<StatisticsDTO | null>(
    () => remembered(`/api/v1/board/statistics?days=${days}`) ?? null
  );
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<StatisticsDTO>(`/api/v1/board/statistics?days=${days}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [days, retry]);

  const most = Math.max(1, ...(data?.equipment.map((item) => item.loans) ?? []));

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-4 sm:px-6 sm:py-6">
      <PageHeading
        eyebrow="BOARD · STATISTICS"
        title="Statistics"
        description="What is borrowed, what runs out, and what to buy next."
      />

      <div role="group" aria-label="Period" className="flex gap-2">
        {periods.map((period) => (
          <button
            key={period.days}
            type="button"
            aria-pressed={days === String(period.days)}
            onClick={() => setDays(String(period.days))}
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors",
              days === String(period.days)
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            {period.label}
          </button>
        ))}
      </div>

      {error && <ErrorState description={error} onRetry={() => setRetry((r) => r + 1)} />}
      {!data
        ? !error && <LoadingState message="Counting loans…" />
        : !error && (
            <>
              <section aria-label="Totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Tile
                  label="Loans"
                  value={data.loans}
                  detail={`from ${count(data.requests, "request")}`}
                />
                <Tile
                  label="Returned late"
                  value={`${percent(data.lateLoans, data.loans)}%`}
                  detail={count(data.lateLoans, "loan")}
                />
                <Tile
                  label="Time to answer"
                  value={duration(data.answerMinutes)}
                  detail={`${data.declined} declined`}
                />
                <Tile label="Damaged" value={data.damaged} detail="units reported" />
              </section>

              <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-base font-semibold text-foreground">Most borrowed</h2>
                <p className="text-sm text-muted-foreground">
                  Loans per item. An item that often runs out is worth buying again.
                </p>
                <ol className="mt-4 space-y-4">
                  {data.equipment.map((item, index) => (
                    <li key={item.id}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="min-w-0 font-medium text-foreground">{item.name}</span>
                        <span className="shrink-0 font-semibold text-foreground">
                          {count(item.loans, "loan")}
                        </span>
                      </div>
                      <div className="mt-1.5 h-2" aria-hidden="true">
                        {item.loans > 0 && (
                          <div
                            className="grow-x h-full rounded-r bg-primary transition-[width] duration-500"
                            style={{ ...order(index), width: `${(item.loans / most) * 100}%` }}
                          />
                        )}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {item.units
                          ? `${daysWithNothingLeft(item.nothingLeft, data.days)} · ${count(item.units, "unit")}`
                          : "No unit in service"}
                      </p>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}
    </div>
  );
}
