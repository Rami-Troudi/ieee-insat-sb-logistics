import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { QuantityStepper } from "@/components/shared/QuantityStepper";
import { Button } from "@/components/ui/button";
import { flyToSelection, order } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface EquipmentItem {
  id: string;
  name: string;
  description: string;
  category: string;
  imageUrl: string | null;
  available: boolean;
}

interface EquipmentCardProps {
  item: EquipmentItem;
  /** Its place in the list, for the entrance. */
  index?: number;
  quantity?: number;
  limit?: { canAddMore: boolean; atLimit: boolean; tooMany: boolean };
  onAdd: () => void;
  onDecrement: () => void;
}

/** A compact row on phones and a photo card on larger screens. */
export function EquipmentCard({
  item,
  index = 0,
  quantity = 0,
  limit,
  onAdd,
  onDecrement,
}: EquipmentCardProps) {
  const [imageError, setImageError] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  const selected = quantity > 0;
  const add = () => {
    onAdd();
    flyToSelection(picture.current);
  };

  return (
    <article
      style={order(index)}
      className={cn(
        "reveal group flex gap-3 overflow-hidden rounded-xl border bg-card p-3 transition-all duration-300 sm:flex-col sm:gap-0 sm:p-0 sm:hover:-translate-y-1 sm:hover:shadow-elevation",
        selected ? "border-primary" : "border-border hover:border-primary/60"
      )}
    >
      <img
        ref={picture}
        src={imageError || !item.imageUrl ? "/equipment/fallback.svg" : item.imageUrl}
        alt=""
        onError={() => setImageError(true)}
        className={cn(
          "h-24 w-24 shrink-0 self-center rounded-lg bg-muted object-cover transition-transform duration-500 sm:aspect-[4/3] sm:h-auto sm:w-full sm:rounded-none sm:group-hover:scale-105",
          !item.available && "opacity-50 grayscale"
        )}
        loading="lazy"
      />
      <div className="relative flex min-w-0 flex-1 flex-col justify-between gap-2 bg-card sm:p-3">
        <div className="min-w-0">
          <h2 className="line-clamp-2 text-base font-semibold text-foreground sm:text-base">
            {item.name}
          </h2>
          {item.description && (
            <p className="line-clamp-1 text-xs text-muted-foreground sm:line-clamp-2">
              {item.description}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          {selected && limit?.atLimit && (
            <p role="status" className="text-xs font-semibold text-primary">
              Maximum reached
            </p>
          )}
          {selected && limit?.tooMany && (
            <p role="alert" className="text-xs font-semibold text-destructive">
              Not enough for these dates
            </p>
          )}
          {selected ? (
            <QuantityStepper
              name={item.name}
              quantity={quantity}
              canAddMore={limit?.canAddMore !== false}
              onDecrease={onDecrement}
              onIncrease={add}
              className="max-w-[11rem] sm:max-w-none"
            />
          ) : item.available ? (
            <Button
              variant="outline"
              size="sm"
              onClick={add}
              aria-label={`Add item: ${item.name}`}
              className="w-full max-w-[11rem] gap-1.5 border-primary/50 text-primary hover:bg-primary hover:text-primary-foreground sm:max-w-none"
            >
              <Plus className="h-4 w-4" />
              Add
            </Button>
          ) : (
            <p className="flex min-h-11 items-center text-xs font-semibold text-muted-foreground sm:min-h-9">
              Not available for these dates
            </p>
          )}
        </div>
      </div>
    </article>
  );
}
