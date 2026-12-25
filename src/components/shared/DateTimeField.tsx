import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { DateTime } from "luxon";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DATE_INPUT, firstChoiceAfter, parseDateInput, TUNIS } from "@/lib/date-window";
import { cn } from "@/lib/utils";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const MINUTES = Array.from({ length: 60 }, (_, minute) => minute);
const two = (value: number) => String(value).padStart(2, "0");

/**
 * A date and time in the site's own design: a bottom sheet on phones, a small window on computers.
 * `after` is the time the choice must come after; earlier days and times cannot be chosen.
 */
export function DateTimeField({
  label,
  labelClassName,
  value,
  after,
  onChange,
}: {
  label: string;
  labelClassName?: string;
  value: string;
  after: DateTime;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const chosen = parseDateInput(value);
  const first = firstChoiceAfter(after);

  return (
    <div className="space-y-1">
      <span
        id={`${id}-label`}
        className={cn("block text-xs font-semibold text-muted-foreground", labelClassName)}
      >
        {label}
      </span>
      <Dialog>
        <DialogTrigger asChild>
          <button
            type="button"
            aria-labelledby={`${id}-label ${id}-value`}
            className="flex min-h-11 w-full items-center gap-2.5 rounded-md border border-input bg-surface-subtle px-3 py-2 text-left text-sm font-semibold text-foreground transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:border-primary"
          >
            <CalendarDays className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span id={`${id}-value`}>
              {chosen.isValid ? chosen.toFormat("ccc d LLL yyyy · HH:mm") : "Choose a date"}
            </span>
          </button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-[31rem]">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription aria-live="polite" className="font-semibold text-primary">
              {chosen.isValid ? chosen.toFormat("cccc d LLLL yyyy 'at' HH:mm") : "Choose a date"}
            </DialogDescription>
          </DialogHeader>
          <Picker
            value={chosen.isValid ? chosen : first}
            first={first}
            onChange={(next) => onChange((next < first ? first : next).toFormat(DATE_INPUT))}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Picker({
  value,
  first,
  onChange,
}: {
  value: DateTime;
  first: DateTime;
  onChange: (value: DateTime) => void;
}) {
  // The day the keyboard is on. Its month is the one shown.
  const [day, setDay] = useState(() => value.startOf("day"));
  const grid = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(true);
  const firstDay = first.startOf("day");
  const today = DateTime.now().setZone(TUNIS).startOf("day");
  const weeks = day.startOf("month").startOf("week");

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  }, [day]);

  const goTo = (next: DateTime, focus: boolean) => {
    moveFocus.current = focus;
    setDay(next < firstDay ? firstDay : next);
  };
  const choose = (next: DateTime) => {
    goTo(next, true);
    onChange(next.set({ hour: value.hour, minute: value.minute }));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const moves: Record<string, DateTime> = {
      ArrowLeft: day.minus({ days: 1 }),
      ArrowRight: day.plus({ days: 1 }),
      ArrowUp: day.minus({ weeks: 1 }),
      ArrowDown: day.plus({ weeks: 1 }),
      Home: day.startOf("week"),
      End: day.endOf("week").startOf("day"),
      PageUp: day.minus({ months: 1 }),
      PageDown: day.plus({ months: 1 }),
    };
    const next = moves[event.key];
    if (!next) return;
    event.preventDefault();
    if (!next.equals(day)) goTo(next, true);
  };

  return (
    <>
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:gap-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous month"
              disabled={day.startOf("month") <= first}
              onClick={() => goTo(day.minus({ months: 1 }), false)}
            >
              <ChevronLeft className="h-5 w-5" />
            </Button>
            <p aria-live="polite" className="text-center font-display text-base font-semibold">
              {day.toFormat("LLLL yyyy")}
            </p>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next month"
              onClick={() => goTo(day.plus({ months: 1 }), false)}
            >
              <ChevronRight className="h-5 w-5" />
            </Button>
          </div>
          <div
            ref={grid}
            role="grid"
            aria-label={day.toFormat("LLLL yyyy")}
            onKeyDown={onKeyDown}
            className="mt-1"
          >
            <div role="row" className="grid grid-cols-7">
              {[0, 1, 2, 3, 4, 5, 6].map((offset) => {
                const weekday = weeks.plus({ days: offset });
                return (
                  <span
                    key={offset}
                    role="columnheader"
                    aria-label={weekday.toFormat("cccc")}
                    className="py-1 text-center text-xs font-semibold text-muted-foreground"
                  >
                    {weekday.toFormat("ccc").slice(0, 2)}
                  </span>
                );
              })}
            </div>
            <div
              key={day.toFormat("yyyy-LL")}
              role="rowgroup"
              className="animate-in fade-in duration-200"
            >
              {[0, 1, 2, 3, 4, 5].map((week) => (
                <div key={week} role="row" className="grid grid-cols-7">
                  {[0, 1, 2, 3, 4, 5, 6].map((offset) => {
                    const date = weeks.plus({ days: week * 7 + offset });
                    const selected = date.hasSame(value, "day");
                    return (
                      <div
                        key={offset}
                        role="gridcell"
                        aria-selected={selected}
                        className="flex justify-center"
                      >
                        <button
                          type="button"
                          tabIndex={date.equals(day) ? 0 : -1}
                          disabled={date < firstDay}
                          aria-label={date.toFormat("cccc d LLLL yyyy")}
                          aria-current={date.equals(today) ? "date" : undefined}
                          onClick={() => choose(date)}
                          className={cn(
                            "h-11 w-full max-w-11 rounded-full border border-transparent text-sm font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:font-normal disabled:opacity-40 sm:h-10 sm:max-w-10",
                            selected
                              ? "bg-primary text-primary-foreground"
                              : "text-foreground enabled:hover:bg-accent",
                            !selected && !date.hasSame(day, "month") && "text-muted-foreground",
                            !selected && date.equals(today) && "border-primary"
                          )}
                        >
                          {date.day}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-3 sm:h-[19rem] sm:flex-row sm:gap-2 sm:border-l sm:border-border sm:pl-5">
          <TimeList legend="Hour">
            {HOURS.map((hour) => (
              <TimeChoice
                key={hour}
                name="hour"
                value={hour}
                checked={hour === value.hour}
                disabled={value.set({ hour, minute: 59 }) < first}
                onChoose={() => onChange(value.set({ hour }))}
              />
            ))}
          </TimeList>
          <TimeList legend="Minutes">
            {MINUTES.map((minute) => (
              <TimeChoice
                key={minute}
                name="minute"
                value={minute}
                checked={minute === value.minute}
                disabled={value.set({ minute }) < first}
                onChoose={() => onChange(value.set({ minute }))}
              />
            ))}
          </TimeList>
        </div>
      </div>
      {/* On small phones the calendar scrolls and these stay in reach. */}
      <div className="flex gap-2 max-sm:sticky max-sm:bottom-[calc(-1.25rem-env(safe-area-inset-bottom,0px))] max-sm:-mx-5 max-sm:mb-[calc(-1.25rem-env(safe-area-inset-bottom,0px))] max-sm:border-t max-sm:border-border max-sm:bg-card max-sm:px-5 max-sm:pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] max-sm:pt-3 sm:justify-end">
        <Button
          variant="outline"
          className="flex-1 sm:flex-none"
          disabled={today < firstDay}
          onClick={() => choose(today)}
        >
          Today
        </Button>
        <DialogClose asChild>
          <Button className="flex-1 sm:flex-none sm:px-8">Done</Button>
        </DialogClose>
      </div>
    </>
  );
}

/** One row to swipe on phones, one column to scroll on computers. */
function TimeList({ legend, children }: { legend: string; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  // Open on the chosen time, in the middle of the list.
  useEffect(() => {
    const box = list.current;
    const chosen = box?.querySelector<HTMLElement>("input:checked")?.parentElement;
    if (!box || !chosen) return;
    box.scrollLeft = chosen.offsetLeft - (box.clientWidth - chosen.offsetWidth) / 2;
    box.scrollTop = chosen.offsetTop - (box.clientHeight - chosen.offsetHeight) / 2;
  }, []);
  return (
    <div role="radiogroup" aria-labelledby={id} className="flex min-h-0 min-w-0 flex-col gap-1">
      <span id={id} className="text-xs font-semibold text-muted-foreground sm:text-center">
        {legend}
      </span>
      <div
        ref={list}
        className="relative flex min-h-0 gap-1.5 overflow-auto overscroll-contain p-0.5 [scrollbar-color:var(--border-strong)_transparent] [scrollbar-width:thin] sm:w-[4.25rem] sm:flex-col"
      >
        {children}
      </div>
    </div>
  );
}

function TimeChoice({
  name,
  value,
  checked,
  disabled,
  onChoose,
}: {
  name: string;
  value: number;
  checked: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  return (
    <label className="relative shrink-0">
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={onChoose}
        className="peer absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full opacity-0 disabled:cursor-not-allowed"
      />
      <span className="flex h-11 min-w-12 items-center justify-center rounded-full border border-border bg-card px-3 text-sm font-semibold tabular-nums text-foreground transition-colors peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:opacity-40 peer-enabled:peer-hover:border-primary sm:h-9">
        {two(value)}
      </span>
    </label>
  );
}
