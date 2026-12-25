import type { ExtensionDTO } from "@/shared/contracts";
import { Button } from "@/components/ui/button";
import { fmtDay, fmtTime } from "@/lib/format";

/** A borrower's request for more time, waiting for the Board. */
export function ExtensionAnswer({
  extension,
  busy,
  onApprove,
  onDecline,
}: {
  extension: ExtensionDTO;
  busy: boolean;
  onApprove: () => void;
  onDecline: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3">
      <p className="text-sm font-semibold text-[var(--warning-text)]">
        Wants to keep it until {fmtDay(extension.returnAt)} · {fmtTime(extension.returnAt)}
      </p>
      <div className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
        <Button variant="outline" size="sm" disabled={busy} onClick={onDecline}>
          No extra time
        </Button>
        <Button size="sm" disabled={busy} onClick={onApprove}>
          Give more time
        </Button>
      </div>
    </div>
  );
}
