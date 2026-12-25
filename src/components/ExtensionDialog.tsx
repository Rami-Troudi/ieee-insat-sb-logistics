import { useState } from "react";
import { DateTime } from "luxon";
import type { ReservationDTO as Reservation } from "@/shared/contracts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, post } from "@/lib/api";
import { DATE_INPUT, parseDateInput, TUNIS } from "@/lib/date-window";
import { fmtDay, fmtTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const choices = [
  { label: "+1 day", days: 1 },
  { label: "+3 days", days: 3 },
  { label: "+1 week", days: 7 },
];

/** The borrower proposes a new return time; the Board answers. */
export function ExtensionDialog({
  reservation,
  onClose,
  onSent,
}: {
  reservation: Reservation;
  onClose: () => void;
  onSent: () => void;
}) {
  const due = DateTime.fromISO(reservation.returnAt).setZone(TUNIS);
  // A late loan is extended from today; adding a day to an old date would still be in the past.
  const base = due > DateTime.now() ? due : DateTime.now().setZone(TUNIS);
  const after = (days: number) => base.plus({ days }).toFormat(DATE_INPUT);
  const [value, setValue] = useState(() => after(1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async () => {
    const chosen = parseDateInput(value);
    if (!chosen.isValid || chosen <= base) {
      setError("Choose a time after the current return time.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(
        `/api/v1/reservations/${reservation.id}/extension`,
        post({ returnAt: chosen.toUTC().toISO() })
      );
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send your request.");
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ask for more time</DialogTitle>
          <DialogDescription>
            Due back {fmtDay(reservation.returnAt)} at {fmtTime(reservation.returnAt)}. The Board
            will answer; until then this time still counts.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {choices.map((choice) => (
            <button
              key={choice.days}
              type="button"
              aria-pressed={value === after(choice.days)}
              onClick={() => setValue(after(choice.days))}
              className={cn(
                "min-h-11 flex-1 rounded-full border px-4 text-sm font-semibold transition-colors",
                value === after(choice.days)
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:bg-muted"
              )}
            >
              {choice.label}
            </button>
          ))}
        </div>
        <label className="space-y-1">
          <span className="block text-sm font-semibold text-foreground">New return time</span>
          <input
            type="datetime-local"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="min-h-11 w-full rounded-md border border-input bg-surface-subtle px-3 text-sm font-semibold text-foreground"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm font-semibold text-destructive">
            {error}
          </p>
        )}
        <Button disabled={busy} onClick={send}>
          {busy ? "Sending…" : "Send to the Board"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
