import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Clock3, Plus, Trash2 } from "lucide-react";

import { EmptyState, ErrorState } from "@/components/shared/FeedbackStates";
import { DateWindow } from "@/components/shared/DateWindow";
import { dateWindowError } from "@/lib/date-window";
import { QuantityStepper } from "@/components/shared/QuantityStepper";
import { order } from "@/lib/motion";
import { type Notify } from "@/lib/notice";
import { useSelectionLimits } from "@/lib/use-selection-limits";
import { api, post, remembered } from "@/lib/api";
import { Button } from "@/components/ui/button";

import { type Item, type Reservation, type User } from "@/app/types";
import { cataloguePath, isoFromInput } from "@/lib/reservation-window";

export default function SelectionPage({
  cart,
  setCart,
  user,
  setNotice,
  onOpenAuth,
  start,
  end,
  setStart,
  setEnd,
}: {
  cart: Record<string, number>;
  setCart: (next: Record<string, number>) => void;
  user: User | null;
  setNotice: Notify;
  onOpenAuth: () => void;
  start: string;
  end: string;
  setStart: (value: string) => void;
  setEnd: (value: string) => void;
}) {
  const navigate = useNavigate();
  const path = cataloguePath(start, end);
  const [items, setItems] = useState<Item[]>(() => remembered(path) ?? []);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    if (
      !Number.isFinite(Date.parse(isoFromInput(start))) ||
      !Number.isFinite(Date.parse(isoFromInput(end))) ||
      Date.parse(isoFromInput(end)) <= Date.parse(isoFromInput(start))
    ) {
      setItems([]);
      return () => controller.abort();
    }
    api<Item[]>(path, { signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) setItems(items);
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setLoadError(e.message);
      });
    return () => controller.abort();
  }, [start, end, path, retry]);

  const cartItems = items.filter((item) => cart[item.id]);
  const limitFor = useSelectionLimits(cart, isoFromInput(start), isoFromInput(end));
  const tooMany = cartItems.some((item) => limitFor(item.id).tooMany);

  const submit = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setBusy(true);
    try {
      const result = await api<Reservation>(
        "/api/v1/reservations",
        post({
          pickupAt: isoFromInput(start),
          returnAt: isoFromInput(end),
          note,
          items: cartItems.map((item) => ({ equipmentItemId: item.id, quantity: cart[item.id] })),
        })
      );
      setCart({});
      setNotice("Request sent. We will notify you when the Board answers.");
      navigate("/app/reservations?created=" + result.id);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not submit reservation.", "error");
    } finally {
      setBusy(false);
    }
  };

  const setQuantity = (id: string, quantity: number) => {
    const next = { ...cart };
    if (quantity < 1) delete next[id];
    else next[id] = quantity;
    setCart(next);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1>Selected items</h1>
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link to="/app/equipment">
            <Plus className="w-4 h-4" />
            Add more
          </Link>
        </Button>
      </div>
      {loadError && <ErrorState description={loadError} onRetry={() => setRetry((r) => r + 1)} />}

      {Object.keys(cart).length === 0 ? (
        <EmptyState
          title="No items selected"
          description="Choose equipment from the catalogue, then come back here to send your request."
          actionLabel="Explore equipment"
          onAction={() => navigate("/app/equipment")}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          <section className="lg:col-span-2 space-y-3" aria-label="Items">
            {cartItems.map((item, index) => {
              const limit = limitFor(item.id);
              return (
                <article
                  key={item.id}
                  style={order(index)}
                  className="reveal flex items-center gap-3 rounded-xl border border-border bg-card p-3"
                >
                  <img
                    src={item.imageUrl || "/equipment/fallback.svg"}
                    alt=""
                    className="h-16 w-16 shrink-0 rounded-lg bg-surface-subtle object-cover"
                    onError={(e) => {
                      e.currentTarget.src = "/equipment/fallback.svg";
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="line-clamp-2 text-base font-semibold">{item.name}</h2>
                      <button
                        type="button"
                        aria-label={`Remove ${item.name}`}
                        onClick={() => setQuantity(item.id, 0)}
                        className="-mr-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                    <QuantityStepper
                      name={item.name}
                      quantity={cart[item.id]}
                      canAddMore={limit.canAddMore}
                      onDecrease={() => setQuantity(item.id, cart[item.id] - 1)}
                      onIncrease={() => setQuantity(item.id, cart[item.id] + 1)}
                      className="max-w-[10rem]"
                    />
                    {limit.atLimit && (
                      <p role="status" className="mt-1.5 text-xs font-semibold text-primary">
                        Maximum reached for these dates
                      </p>
                    )}
                    {limit.tooMany && (
                      <p role="alert" className="mt-1.5 text-xs font-semibold text-destructive">
                        Not enough for these dates. Lower the quantity or change the dates.
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </section>

          <div className="space-y-4">
            <DateWindow start={start} end={end} setStart={setStart} setEnd={setEnd} />
            <div className="space-y-1.5">
              <label htmlFor="reservation-note" className="block text-sm font-semibold">
                What is it for? (optional)
              </label>
              <textarea
                id="reservation-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Event, workshop or project"
                className="w-full min-h-[80px] rounded-md border border-input bg-card p-3 text-sm text-foreground placeholder:text-muted-foreground resize-none"
              />
            </div>
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Clock3 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              Once approved, collect it within 30 minutes of the pickup time or it is cancelled.
            </p>
            {/* Always within thumb reach on phones, above the navigation bar */}
            <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] z-20 lg:static">
              <Button
                size="lg"
                className="w-full gap-2"
                disabled={
                  busy || !cartItems.length || tooMany || Boolean(dateWindowError(start, end))
                }
                onClick={submit}
              >
                {busy
                  ? "Sending…"
                  : user
                    ? "Send reservation request"
                    : "Sign in to send your request"}
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
