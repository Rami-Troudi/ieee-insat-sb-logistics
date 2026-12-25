import { useEffect, useMemo, useState } from "react";
import { api, post } from "@/lib/api";

type Limit = { equipmentItemId: string; available: boolean; canAddMore: boolean };

/**
 * Asks the server whether each selected quantity fits the window and whether one more would.
 * The server never sends the stock count. If the check fails, adding stays possible because
 * the reservation request itself is always verified again.
 */
export function useSelectionLimits(
  cart: Record<string, number>,
  pickupAt: string,
  returnAt: string
) {
  const key = useMemo(
    () =>
      JSON.stringify({
        pickupAt,
        returnAt,
        items: Object.entries(cart)
          .filter(([, quantity]) => quantity > 0)
          .slice(0, 40)
          .map(([equipmentItemId, quantity]) => ({ equipmentItemId, quantity })),
      }),
    [cart, pickupAt, returnAt]
  );
  const [result, setResult] = useState<{ key: string; limits: Map<string, Limit> | null }>({
    key: "",
    limits: null,
  });

  useEffect(() => {
    const body = JSON.parse(key) as { pickupAt: string; returnAt: string; items: unknown[] };
    if (!body.items.length || !(Date.parse(body.returnAt) > Date.parse(body.pickupAt))) return;
    const controller = new AbortController();
    api<Limit[]>("/api/v1/availability", { ...post(body), signal: controller.signal })
      .then((limits) => {
        if (!controller.signal.aborted)
          setResult({
            key,
            limits: new Map(limits.map((limit) => [limit.equipmentItemId, limit])),
          });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, limits: null });
      });
    return () => controller.abort();
  }, [key]);

  const current = result.key === key;
  return (id: string) => {
    const limit = current ? result.limits?.get(id) : undefined;
    return {
      canAddMore: current && (limit?.canAddMore ?? true),
      atLimit: Boolean(limit && limit.available && !limit.canAddMore),
      tooMany: Boolean(limit && !limit.available),
    };
  };
}
