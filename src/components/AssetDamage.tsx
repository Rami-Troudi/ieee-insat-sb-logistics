import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import type { DamageDTO } from "@/shared/contracts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fmtDay } from "@/lib/format";

/** Why a unit is out of service, and the way back into stock. */
export function AssetDamage({
  assetCode,
  damage,
  onRepaired,
}: {
  assetCode: string;
  damage: DamageDTO;
  onRepaired: () => void;
}) {
  const [showPhoto, setShowPhoto] = useState(false);
  return (
    <div className="space-y-2 border-t border-border pt-2">
      <p className="flex items-start gap-2 text-sm text-foreground">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning-text)]" />
        <span className="min-w-0 break-words">
          {damage.note}
          <span className="block text-xs text-muted-foreground">
            {fmtDay(damage.reportedAt)} · returned by {damage.borrowerName}
          </span>
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        {damage.hasPhoto && (
          <Button type="button" variant="outline" size="sm" onClick={() => setShowPhoto(true)}>
            See photo
          </Button>
        )}
        <Button type="button" size="sm" onClick={onRepaired}>
          Repaired, back in stock
        </Button>
      </div>
      <Dialog open={showPhoto} onOpenChange={setShowPhoto}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{assetCode}</DialogTitle>
            <DialogDescription>{damage.note}</DialogDescription>
          </DialogHeader>
          <img
            src={`/api/v1/board/damage/${encodeURIComponent(damage.id)}/photo`}
            alt={`Damage on ${assetCode}`}
            className="max-h-[65dvh] w-full rounded-lg object-contain"
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
