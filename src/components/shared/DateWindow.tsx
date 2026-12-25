import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { DATE_INPUT, dateWindowError, parseDateInput as parse } from "@/lib/date-window";
import { fmtWindow } from "@/lib/format";
import { cn } from "@/lib/utils";

const durations = [
  { label: "2 hours", hours: 2 },
  { label: "1 day", hours: 24 },
  { label: "3 days", hours: 72 },
  { label: "1 week", hours: 168 },
];

/** `collapsible` shows a one-line summary on phones until the borrower taps it. */
export function DateWindow({
  start,
  end,
  setStart,
  setEnd,
  collapsible = false,
}: {
  start: string;
  end: string;
  setStart: (value: string) => void;
  setEnd: (value: string) => void;
  collapsible?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const from = parse(start);
  const to = parse(end);
  const error = dateWindowError(start, end);
  const hours = to.diff(from, "hours").hours;
  const expanded = !collapsible || open || Boolean(error);

  // Moving the pickup keeps the length of the loan, so the return never ends up before it.
  const changeStart = (value: string) => {
    const next = parse(value);
    setStart(value);
    if (next.isValid && hours > 0) setEnd(next.plus({ hours }).toFormat(DATE_INPUT));
  };

  return (
    <section
      aria-label="Reservation dates"
      className="rounded-xl border border-border bg-card p-3 sm:p-4"
    >
      {collapsible && !error && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex min-h-11 w-full items-center gap-3 text-left sm:hidden"
        >
          <CalendarDays className="h-5 w-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-muted-foreground">When do you need it?</span>
            <span className="block text-sm font-semibold text-foreground">
              {fmtWindow(from.toISO()!, to.toISO()!)}
            </span>
          </span>
          <span className="text-sm font-semibold text-primary">{open ? "Done" : "Change"}</span>
          <ChevronDown
            className={cn("h-4 w-4 text-primary transition-transform", open && "rotate-180")}
          />
        </button>
      )}

      <div
        className={cn("space-y-3", !expanded && "hidden sm:block", collapsible && open && "mt-3")}
      >
        <div className="flex flex-wrap gap-3">
          {[
            { label: "Pick up", value: start, change: changeStart },
            { label: "Return", value: end, change: setEnd },
          ].map((field) => (
            <label key={field.label} className="min-w-[13rem] flex-1 space-y-1">
              <span className="block text-xs font-semibold text-muted-foreground">
                {field.label}
              </span>
              <input
                aria-label={field.label}
                type="datetime-local"
                value={field.value}
                onChange={(e) => field.change(e.target.value)}
                className="min-h-11 w-full rounded-md border border-input bg-surface-subtle px-3 text-sm font-semibold text-foreground"
              />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Keep it for</span>
          {durations.map((duration) => (
            <button
              key={duration.label}
              type="button"
              disabled={!from.isValid}
              aria-pressed={hours === duration.hours}
              onClick={() => setEnd(from.plus({ hours: duration.hours }).toFormat(DATE_INPUT))}
              className={cn(
                "min-h-11 rounded-full border px-3.5 text-xs font-semibold transition-colors sm:min-h-9",
                hours === duration.hours
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:bg-muted"
              )}
            >
              {duration.label}
            </button>
          ))}
        </div>
        {error && (
          <p role="alert" className="text-sm font-semibold text-destructive">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
