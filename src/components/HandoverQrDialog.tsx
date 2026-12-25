import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { ReservationDTO as Reservation } from "@/shared/contracts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";

/** Shows the QR and confirms on the borrower's phone once the Board has recorded the handover. */
export function HandoverQrDialog({
  reservation,
  onClose,
  onChanged,
}: {
  reservation: Reservation;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [confirmation, setConfirmation] = useState("");
  const { id, collectedCount, returnedCount } = reservation;

  useEffect(() => {
    if (confirmation) return;
    let active = true;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      api<Reservation>(`/api/v1/reservations/${id}`)
        .then((latest) => {
          if (!active) return;
          if (latest.returnedCount > returnedCount)
            setConfirmation(
              latest.returnedCount === latest.collectedCount
                ? "Returned. Thank you!"
                : "Part of your equipment is recorded as returned."
            );
          else if (latest.collectedCount > collectedCount)
            setConfirmation("Picked up. Keep this reservation for the return.");
          else return;
          onChanged();
        })
        .catch(() => {
          /* The QR still works; the next check retries. */
        });
    }, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [id, collectedCount, returnedCount, confirmation, onChanged]);

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Desk Handover QR</DialogTitle>
          <DialogDescription>
            Show this to the Board when you pick up and again when you return. One scan covers
            everything.
          </DialogDescription>
        </DialogHeader>
        {confirmation ? (
          <p
            role="status"
            className="flex flex-col items-center gap-3 rounded-xl border border-[var(--success-border)] bg-[var(--success-bg)] p-6 font-semibold text-[var(--success-text)]"
          >
            <CheckCircle2 className="pop h-12 w-12" />
            {confirmation}
          </p>
        ) : (
          <div className="light mx-auto w-full max-w-[min(280px,55dvh)] rounded-xl border border-border bg-white p-4">
            <QRCodeSVG
              title="Handover QR"
              value={`${window.location.origin}/board/scan?res=${id}`}
              size={256}
              className="h-auto w-full"
            />
          </div>
        )}
        <p className="text-center text-sm text-foreground">
          {reservation.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}
        </p>
      </DialogContent>
    </Dialog>
  );
}
