import type { ReservationDTO as Reservation } from "@/shared/contracts";
import { fmtDay, fmtTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const steps = ["Sent", "Approved", "Picked up", "Returned"];

function describe(r: Reservation): { step: number; next: string; urgent?: boolean } {
  const pickup = `${fmtDay(r.pickupAt)} at ${fmtTime(r.pickupAt)}`;
  const due = `${fmtDay(r.returnAt)} at ${fmtTime(r.returnAt)}`;
  switch (r.derivedStatus) {
    case "PENDING":
      return { step: 1, next: "Waiting for the Board. We will notify you of the answer." };
    case "APPROVED":
      return { step: 2, next: `Pick it up on ${pickup} and show your QR at the desk.` };
    case "BORROWED":
      return { step: 3, next: `Return it by ${due}. Show the same QR.` };
    case "PARTIALLY_RETURNED":
      return {
        step: 3,
        next: `${r.collectedCount - r.returnedCount} still to return by ${due}.`,
      };
    case "OVERDUE":
      return { step: 3, next: `This was due on ${due}. Please return it now.`, urgent: true };
    case "RETURNED":
      return { step: 4, next: "Everything is back. Thank you!" };
    case "DECLINED":
      return {
        step: 0,
        next: r.declineReason
          ? `The Board declined this request: ${r.declineReason}`
          : "The Board declined this request.",
      };
    default:
      return { step: 0, next: "This reservation was cancelled." };
  }
}

/** The answer, or the wait for it, after asking to keep the equipment longer. */
function describeExtension({ derivedStatus, extension }: Reservation) {
  if (!extension || !["BORROWED", "PARTIALLY_RETURNED", "OVERDUE"].includes(derivedStatus))
    return "";
  const until = `${fmtDay(extension.returnAt)} at ${fmtTime(extension.returnAt)}`;
  if (extension.status === "PENDING")
    return `You asked to keep it until ${until}. Waiting for the Board.`;
  if (extension.status === "APPROVED") return "";
  return `The Board could not give you until ${until}${extension.reason ? `: ${extension.reason}` : "."}`;
}

/** Where the reservation stands and what the borrower has to do next. */
export function ReservationProgress({ reservation }: { reservation: Reservation }) {
  const { step, next, urgent } = describe(reservation);
  const extension = describeExtension(reservation);
  return (
    <div className="space-y-2">
      {step > 0 && (
        <ol className="grid grid-cols-4 gap-1.5" aria-label="Progress">
          {steps.map((label, index) => (
            <li
              key={label}
              aria-current={index === step - 1 ? "step" : undefined}
              className={cn("text-xs", index < step ? "text-foreground" : "text-muted-foreground")}
            >
              <span
                className={cn(
                  "mb-1 block h-1 rounded-full",
                  index < step ? (urgent ? "bg-destructive" : "bg-primary") : "bg-border",
                  // A light runs over it while the Board has not answered yet.
                  index === 0 && step === 1 && "sheen [--sheen:rgb(255_255_255/0.75)]"
                )}
              />
              {label}
            </li>
          ))}
        </ol>
      )}
      <p className={cn("text-sm", urgent ? "font-semibold text-destructive" : "text-foreground")}>
        {next}
      </p>
      {extension && <p className="text-sm text-muted-foreground">{extension}</p>}
    </div>
  );
}
