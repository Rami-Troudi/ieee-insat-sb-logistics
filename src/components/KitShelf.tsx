import { useEffect, useState } from "react";
import { Check, Plus } from "lucide-react";
import type { KitDTO } from "@/shared/contracts";
import { Button } from "@/components/ui/button";
import { api, remembered } from "@/lib/api";
import { order } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** Sets of items the Board prepared. Adding one fills the ordinary selection. */
export function KitShelf({
  cart,
  setCart,
  pickupAt,
  returnAt,
}: {
  cart: Record<string, number>;
  setCart: (next: Record<string, number>) => void;
  pickupAt: string;
  returnAt: string;
}) {
  const path = `/api/v1/kits?pickupAt=${encodeURIComponent(pickupAt)}&returnAt=${encodeURIComponent(returnAt)}`;
  const [kits, setKits] = useState<KitDTO[]>(() => remembered(path) ?? []);
  useEffect(() => {
    if (!(Date.parse(returnAt) > Date.parse(pickupAt))) return;
    const controller = new AbortController();
    api<KitDTO[]>(path, { signal: controller.signal })
      .then((found) => {
        if (!controller.signal.aborted) setKits(found);
      })
      .catch(() => {
        /* Kits are a shortcut. The items below stay usable and report their own errors. */
      });
    return () => controller.abort();
  }, [path, pickupAt, returnAt]);

  if (!kits.length) return null;
  return (
    <section aria-label="Ready-made kits" className="space-y-2">
      <h2 className="text-base font-semibold text-foreground">Ready-made kits</h2>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:px-0">
        {kits.map((kit, index) => {
          const added = kit.items.every(
            (item) => (cart[item.equipmentItemId] ?? 0) >= item.quantity
          );
          return (
            <article
              key={kit.id}
              style={order(index)}
              className={cn(
                "reveal flex w-64 shrink-0 snap-start scroll-ml-4 flex-col justify-between gap-3 rounded-xl border bg-card p-4",
                added ? "border-primary" : "border-border"
              )}
            >
              <div>
                <h3 className="text-base font-semibold text-foreground">{kit.name}</h3>
                {kit.description && (
                  <p className="text-xs text-muted-foreground">{kit.description}</p>
                )}
                <p className="mt-1.5 text-sm text-foreground">
                  {kit.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}
                </p>
              </div>
              {kit.available ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={added}
                  aria-label={`${added ? "Added" : "Add everything"}: ${kit.name}`}
                  onClick={() =>
                    setCart({
                      ...cart,
                      ...Object.fromEntries(
                        kit.items.map((item) => [
                          item.equipmentItemId,
                          Math.max(cart[item.equipmentItemId] ?? 0, item.quantity),
                        ])
                      ),
                    })
                  }
                  className="w-full gap-1.5 border-primary/50 text-primary"
                >
                  {added ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {added ? "Added" : "Add everything"}
                </Button>
              ) : (
                <p className="flex min-h-11 items-center text-xs font-semibold text-muted-foreground sm:min-h-9">
                  Not available for these dates
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
