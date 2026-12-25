import { useState } from "react";
import { CheckCircle2, Minus, Plus, TriangleAlert } from "lucide-react";
import type { ReservationDTO as Reservation } from "@/shared/contracts";
import { DamageForm, type Damage } from "@/components/DamageForm";
import { Button } from "@/components/ui/button";
import { api, post } from "@/lib/api";
import { fmtDay, fmtTime } from "@/lib/format";

type Operation = "GIVE" | "RETURN";

function outstanding(reservation: Reservation, operation: Operation) {
  return reservation.items
    .map((item) => {
      const states = (item.assignedAssets ?? []).map((asset) => asset.state);
      const borrowed = states.filter((state) => state === "BORROWED").length;
      const returned = states.filter((state) => state === "RETURNED").length;
      return {
        lineId: item.lineId,
        name: item.name,
        count: operation === "GIVE" ? item.quantity - borrowed - returned : borrowed,
      };
    })
    .filter((line) => line.count > 0);
}

/** The units the borrower still has, named the way their stickers are. */
const unitsOut = (reservation: Reservation) =>
  reservation.items.flatMap((item) =>
    (item.assignedAssets ?? [])
      .filter((asset) => asset.state === "BORROWED")
      .map((asset) => ({ id: asset.id, label: `${item.name} ${asset.assetCode}` }))
  );

/** One confirmation for the whole reservation. Quantities start full and can be lowered. */
export function HandoverPanel({
  reservation,
  onRecorded,
}: {
  reservation: Reservation;
  onRecorded?: (reservation: Reservation) => void;
}) {
  const toGive = reservation.status === "APPROVED" ? outstanding(reservation, "GIVE") : [];
  const toReturn = outstanding(reservation, "RETURN");
  const [operation, setOperation] = useState<Operation>(toReturn.length ? "RETURN" : "GIVE");
  const [changed, setChanged] = useState<Record<string, number>>({});
  const [damage, setDamage] = useState<Damage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const lines = operation === "GIVE" ? toGive : toReturn;
  const quantity = (line: { lineId: string; count: number }) =>
    Math.min(changed[line.lineId] ?? line.count, line.count);
  const everything = lines.every((line) => quantity(line) === line.count);
  const total = lines.reduce((sum, line) => sum + quantity(line), 0);

  const units = unitsOut(reservation);
  const damageIncomplete = Boolean(damage && !(damage.assetIds.length && damage.note.trim()));

  const record = async () => {
    setBusy(true);
    setError("");
    try {
      const updated = await api<Reservation>(
        `/api/v1/board/reservations/${encodeURIComponent(reservation.id)}/record`,
        post({
          operation,
          quantities: Object.fromEntries(lines.map((line) => [line.lineId, quantity(line)])),
          ...(damage && { damage }),
        })
      );
      const missing = outstanding(updated, "RETURN");
      setDone(
        operation === "GIVE"
          ? `Given to ${reservation.borrower.name}. Return by ${fmtDay(reservation.returnAt)} · ${fmtTime(reservation.returnAt)}.`
          : missing.length
            ? `Return recorded. Still missing: ${missing.map((line) => `${line.count} × ${line.name}`).join(", ")}.`
            : damage
              ? "Everything is back. The damaged equipment is out of service until it is repaired."
              : "Everything is back."
      );
      onRecorded?.(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record the handover.");
    } finally {
      setBusy(false);
    }
  };

  // Stay on the confirmation so a double tap cannot turn a pickup into a return.
  if (done)
    return (
      <p
        role="status"
        className="flex items-center gap-2 rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] p-3 text-sm font-semibold text-[var(--success-text)]"
      >
        <CheckCircle2 className="h-5 w-5 shrink-0" />
        {done}
      </p>
    );

  if (!lines.length)
    return (
      <p className="text-sm text-muted-foreground">
        Nothing to give or return for this reservation.
      </p>
    );

  return (
    <div className="space-y-4">
      {toGive.length > 0 && toReturn.length > 0 && (
        <div className="flex gap-2">
          {(["RETURN", "GIVE"] as const).map((mode) => (
            <Button
              key={mode}
              size="sm"
              variant={operation === mode ? "default" : "outline"}
              aria-pressed={operation === mode}
              disabled={busy}
              onClick={() => {
                setOperation(mode);
                setChanged({});
                setDamage(null);
                setError("");
              }}
            >
              {mode === "RETURN" ? "Return" : "Give the rest"}
            </Button>
          ))}
        </div>
      )}
      <h3 className="text-sm font-semibold text-foreground">
        {operation === "GIVE" ? "Items to give" : "Items to take back"}
      </h3>
      <ul className="space-y-2">
        {lines.map((line) => (
          <li
            key={line.lineId}
            className="flex items-center justify-between gap-3 rounded-lg border border-border p-2.5"
          >
            <span className="min-w-0 text-sm font-medium text-foreground">{line.name}</span>
            <span className="flex shrink-0 items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-11 w-11 p-0"
                aria-label={`Decrease ${line.name}`}
                disabled={busy || quantity(line) === 0}
                onClick={() => setChanged({ ...changed, [line.lineId]: quantity(line) - 1 })}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <span className="min-w-12 text-center text-sm font-bold">
                {quantity(line)} / {line.count}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-11 w-11 p-0"
                aria-label={`Increase ${line.name}`}
                disabled={busy || quantity(line) === line.count}
                onClick={() => setChanged({ ...changed, [line.lineId]: quantity(line) + 1 })}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {operation === "RETURN" &&
        (damage ? (
          <DamageForm
            units={units}
            value={damage}
            onChange={setDamage}
            onCancel={() => setDamage(null)}
            disabled={busy}
          />
        ) : (
          <Button
            variant="ghost"
            className="w-full gap-2 text-muted-foreground"
            disabled={busy}
            onClick={() =>
              setDamage({ assetIds: units.length === 1 ? [units[0].id] : [], note: "" })
            }
          >
            <TriangleAlert className="h-4 w-4" />
            Something is damaged
          </Button>
        ))}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        className="min-h-11 w-full"
        disabled={busy || !total || damageIncomplete}
        onClick={record}
      >
        {busy
          ? "Saving…"
          : operation === "GIVE"
            ? everything
              ? "Everything given"
              : `Give ${total} only`
            : everything
              ? "Everything returned"
              : `Return ${total} only`}
      </Button>
    </div>
  );
}
