import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ShoppingBag, UserPlus } from "lucide-react";

import { SearchInput } from "@/components/shared/SearchInput";
import { Globe } from "@/components/shared/Globe";
import { EmptyState, ErrorState } from "@/components/shared/FeedbackStates";
import { LoadingState } from "@/components/shared/LoadingState";
import { EquipmentCard } from "@/components/equipment/EquipmentCard";
import { DateWindow } from "@/components/shared/DateWindow";
import { dateWindowError } from "@/lib/date-window";
import { GuestSteps } from "@/components/GuestSteps";
import { KitShelf } from "@/components/KitShelf";
import { useUrlState } from "@/lib/navigation";
import { useSelectionLimits } from "@/lib/use-selection-limits";
import { api, remembered } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { type Item, type OpenAuth } from "@/app/types";
import { cataloguePath, isoFromInput } from "@/lib/reservation-window";

export default function Catalogue({
  guest,
  onOpenAuth,
  cart,
  setCart,
  start,
  end,
  setStart,
  setEnd,
}: {
  guest: boolean;
  onOpenAuth: OpenAuth;
  cart: Record<string, number>;
  setCart: (next: Record<string, number>) => void;
  start: string;
  end: string;
  setStart: (value: string) => void;
  setEnd: (value: string) => void;
}) {
  const path = cataloguePath(start, end);
  const [items, setItems] = useState<Item[]>(() => remembered(path) ?? []);
  const [loading, setLoading] = useState(!remembered(path));
  const [search, setSearch] = useUrlState<string>("q", "");
  const [selectedCategory, setSelectedCategory] = useUrlState<string>("category", "ALL");
  const [available, setAvailable] = useUrlState<string>("available", "");
  const availableOnly = available === "1";

  const cartCount = Object.values(cart).reduce((sum, qty) => sum + qty, 0);
  const limitFor = useSelectionLimits(cart, isoFromInput(start), isoFromInput(end));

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
      setLoading(false);
      return () => controller.abort();
    }
    const known = remembered<Item[]>(path);
    if (known) setItems(known);
    setLoading(!known);
    api<Item[]>(path, { signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) setItems(items);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setLoadError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [start, end, path, retry]);

  const categories = useMemo(() => {
    return Array.from(new Set(items.map((item) => item.category)));
  }, [items]);

  const displayedItems = useMemo(() => {
    return items.filter((item) => {
      if (selectedCategory !== "ALL" && item.category !== selectedCategory) return false;
      if (availableOnly && !item.available) return false;
      if (search.trim()) {
        const query = search.toLowerCase();
        return (
          item.name.toLowerCase().includes(query) ||
          item.category.toLowerCase().includes(query) ||
          item.description?.toLowerCase().includes(query)
        );
      }
      return true;
    });
  }, [items, selectedCategory, availableOnly, search]);

  const handleAdd = (item: Item) => {
    const currentQty = cart[item.id] ?? 0;
    if (!item.available || currentQty >= 100) return;
    if (currentQty > 0 && !limitFor(item.id).canAddMore) return;
    setCart({ ...cart, [item.id]: currentQty + 1 });
  };

  const handleDecrement = (item: Item) => {
    const next = { ...cart };
    if (!next[item.id]) return;
    if (next[item.id] <= 1) delete next[item.id];
    else next[item.id]--;
    setCart(next);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-6">
      {/* Branch banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-mesh px-5 py-4 sm:px-8 sm:py-9 text-white shadow-elevation flex flex-wrap items-end justify-between gap-4">
        <Globe className="absolute -right-6 -top-5 w-40 sm:right-24 sm:-top-6 sm:w-80 text-white/30" />
        <div className="relative">
          <p className="write-on w-fit pr-1 font-script text-xl sm:text-3xl leading-none text-white/90">
            Grow Into Legacy
          </p>
          <h1 className="mt-1 sm:mt-2 text-2xl sm:text-5xl sm:leading-[1.1] font-semibold tracking-tight text-white">
            Equipment catalogue
          </h1>
          <p className="mt-2 text-sm text-white/85 max-sm:hidden">
            Pick what you need, send your request, and collect it at the desk.
          </p>
          {guest && (
            <div className="mt-3 flex flex-wrap gap-2 sm:mt-5">
              <Button
                size="sm"
                variant="outline"
                onClick={() => onOpenAuth("CREATE")}
                className="gap-1.5 border-white bg-white text-[#070fdd] hover:bg-white/90 hover:text-[#070fdd]"
              >
                <UserPlus className="w-4 h-4 max-sm:hidden" />
                Create an account
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onOpenAuth("SIGN_IN")}
                className="border-white/60 bg-white/10 text-white hover:bg-white/20 hover:text-white"
              >
                I have an account
              </Button>
            </div>
          )}
        </div>

        {/* View Selection button */}
        <Button
          asChild
          variant="outline"
          size="sm"
          className="relative gap-2 min-h-11 px-4 shrink-0 max-sm:hidden border-white bg-white text-[#070fdd] hover:bg-white/90 hover:text-[#070fdd]"
        >
          <Link to="/app/selection" aria-label="View selection">
            <ShoppingBag className="w-4 h-4" />
            <span className="font-semibold">View selection</span>
            {cartCount > 0 && (
              <span className="ml-0.5 px-1.5 bg-[#070fdd] text-white rounded-full text-xs font-bold">
                {cartCount}
              </span>
            )}
          </Link>
        </Button>
      </div>

      {guest && <GuestSteps />}

      {/* Date Window */}
      <DateWindow start={start} end={end} setStart={setStart} setEnd={setEnd} collapsible />

      {/* Prominent Search & Filters */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <SearchInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch("")}
              placeholder="Search equipment"
            />
          </div>

          {/* Quick "In stock" Toggle pill */}
          <button
            type="button"
            onClick={() => setAvailable(availableOnly ? "" : "1")}
            className={cn(
              "min-h-11 px-4 rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 active:scale-95 focus-visible:ring-2 focus-visible:ring-primary",
              availableOnly
                ? "bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success-text)] font-bold"
                : "bg-card border-input text-muted-foreground hover:text-foreground"
            )}
            aria-pressed={availableOnly}
          >
            <span
              className={cn(
                "w-2 h-2 rounded-full",
                availableOnly ? "bg-[var(--success-text)]" : "bg-muted-foreground/40"
              )}
            />
            <span>Available</span>
          </button>
        </div>

        {/* Clean Quick Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
          {["ALL", ...categories].map((category) => {
            const isSelected = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedCategory(category)}
                className={cn(
                  "min-h-11 px-4 rounded-full text-xs font-medium whitespace-nowrap transition-all flex items-center gap-1.5 border active:scale-95 focus-visible:ring-2 focus-visible:ring-primary",
                  isSelected
                    ? "bg-primary text-primary-foreground border-primary font-bold shadow-xs"
                    : "bg-card border-border/80 text-muted-foreground hover:text-foreground hover:bg-surface-subtle"
                )}
              >
                <span>{category === "ALL" ? "All" : category}</span>
              </button>
            );
          })}
        </div>
      </div>

      {!search.trim() && selectedCategory === "ALL" && (
        <KitShelf
          cart={cart}
          setCart={setCart}
          pickupAt={isoFromInput(start)}
          returnAt={isoFromInput(end)}
        />
      )}

      {loadError && <ErrorState description={loadError} onRetry={() => setRetry((r) => r + 1)} />}
      {/* Equipment Grid: Section 15 */}
      {loading ? (
        <LoadingState message="Checking equipment availability for your dates…" />
      ) : dateWindowError(start, end) || loadError ? null : displayedItems.length === 0 ? (
        <EmptyState
          title="No equipment found"
          description="Try another search term or clear your category filters."
          actionLabel="View all equipment"
          onAction={() => {
            setSearch("");
            setSelectedCategory("ALL");
            setAvailable("");
          }}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 pb-20">
          {displayedItems.map((item, index) => (
            <EquipmentCard
              key={item.id}
              index={index}
              item={item}
              quantity={cart[item.id] ?? 0}
              limit={limitFor(item.id)}
              onAdd={() => handleAdd(item)}
              onDecrement={() => handleDecrement(item)}
            />
          ))}
        </div>
      )}

      {/* Floating Sticky Mobile Cart Bar */}
      {cartCount > 0 && (
        <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 left-4 right-4 z-40 max-w-lg mx-auto animate-in slide-in-from-bottom-4 duration-300">
          <Link
            to="/app/selection"
            aria-label="Review cart and reserve"
            className="flex min-h-11 items-center justify-between px-4 py-3.5 bg-primary bg-gradient-brand text-primary-foreground rounded-2xl shadow-elevation hover:brightness-110 active:scale-[0.99] transition-all group"
          >
            <div className="flex items-center gap-3">
              <div
                key={cartCount}
                className="pop w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center font-bold text-xs"
              >
                {cartCount}
              </div>
              <div className="text-left">
                <span className="text-sm font-bold block leading-tight">
                  {cartCount === 1 ? "1 item selected" : `${cartCount} items selected`}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-xs font-bold bg-white text-[#070fdd] px-3 py-1.5 rounded-xl shadow-xs group-hover:translate-x-0.5 transition-transform">
              <span>Review request</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </Link>
        </div>
      )}
    </div>
  );
}
