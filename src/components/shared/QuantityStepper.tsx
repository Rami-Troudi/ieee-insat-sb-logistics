import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

const button =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition-all hover:bg-muted active:scale-95 disabled:opacity-40";

/** Thumb-sized − / + control for a selected item. */
export function QuantityStepper({
  name,
  quantity,
  canAddMore,
  onDecrease,
  onIncrease,
  className,
}: {
  name: string;
  quantity: number;
  canAddMore: boolean;
  onDecrease: () => void;
  onIncrease: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between rounded-full border border-primary/40 bg-primary/5 p-0.5",
        className
      )}
    >
      <button
        type="button"
        onClick={onDecrease}
        className={button}
        aria-label={`Decrease ${name} quantity`}
      >
        <Minus className="h-4 w-4" />
      </button>
      <span className="min-w-9 text-center text-sm font-bold text-foreground">
        <span className="sr-only" aria-live="polite">{`${quantity} selected`}</span>
        <span key={quantity} aria-hidden="true" className="pop inline-block">
          {quantity}
        </span>
      </span>
      <button
        type="button"
        onClick={onIncrease}
        disabled={quantity >= 100 || !canAddMore}
        className={button}
        aria-label={`Increase ${name} quantity`}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}
