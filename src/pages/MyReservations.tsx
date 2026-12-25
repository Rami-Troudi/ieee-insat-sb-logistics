import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { CalendarPlus, PackageCheck, Plus, QrCode, RefreshCw } from "lucide-react";

import { StatusBadge, type DomainStatus } from "@/components/shared/StatusBadge";
import { TimeLeft } from "@/components/shared/TimeLeft";
import { EmptyState, ErrorState } from "@/components/shared/FeedbackStates";
import { LoadingState } from "@/components/shared/LoadingState";
import { ExtensionDialog } from "@/components/ExtensionDialog";
import { HandoverQrDialog } from "@/components/HandoverQrDialog";
import { PhoneAppCard } from "@/components/PhoneAppCard";
import { ReservationProgress } from "@/components/ReservationProgress";
import { useLive } from "@/lib/live";
import { order } from "@/lib/motion";
import { useUrlState } from "@/lib/navigation";
import { type Notify } from "@/lib/notice";
import { api, allPages, remembered } from "@/lib/api";
import { fmtWindow } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { type Reservation } from "@/app/types";

const reservationTabs = [
  { id: "ALL", label: "All" },
  { id: "BORROWED", label: "Currently Borrowed" },
  { id: "UPCOMING", label: "Upcoming" },
  { id: "PENDING", label: "Pending" },
  { id: "PAST", label: "Past" },
] as const;
type ReservationTab = (typeof reservationTabs)[number]["id"];

function reservationTab(r: Reservation): ReservationTab {
  if (["BORROWED", "PARTIALLY_RETURNED", "OVERDUE"].includes(r.derivedStatus)) return "BORROWED";
  if (r.derivedStatus === "APPROVED") return "UPCOMING";
  return r.derivedStatus === "PENDING" ? "PENDING" : "PAST";
}

/** What needs the borrower first: late loans, then current ones, then what is coming. */
function borrowerPriority(r: Reservation) {
  if (r.derivedStatus === "OVERDUE") return 0;
  return ["", "BORROWED", "UPCOMING", "PENDING", "PAST"].indexOf(reservationTab(r));
}

export default function MyReservations({
  setCart,
  setNotice,
}: {
  setCart: (next: Record<string, number>) => void;
  setNotice: Notify;
}) {
  const navigate = useNavigate();
  const live = useLive();
  const justSent = new URLSearchParams(useLocation().search).get("created");
  const [reservations, setReservations] = useState<Reservation[]>(
    () => remembered("/api/v1/reservations") ?? []
  );
  const [loading, setLoading] = useState(!remembered("/api/v1/reservations"));
  const [error, setError] = useState("");
  const [selectedQr, setSelectedQr] = useState<Reservation | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Reservation | null>(null);
  const [extensionTarget, setExtensionTarget] = useState<Reservation | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [activeTab, setActiveTab] = useUrlState<ReservationTab>(
    "show",
    "ALL",
    reservationTabs.map((tab) => tab.id)
  );

  const refresh = useCallback(
    () =>
      allPages<Reservation>("/api/v1/reservations")
        .then((rows) => {
          setReservations(rows);
          setError("");
        })
        .catch((e: Error) => setError(e.message))
        .finally(() => setLoading(false)),
    []
  );

  useEffect(() => void refresh(), [refresh, live]);

  // Phones keep the page open in the background, so reload when the borrower comes back to it.
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const cancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await api(`/api/v1/reservations/${cancelTarget.id}`, { method: "DELETE" });
      setNotice("Reservation cancelled.");
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not cancel reservation.", "error");
    } finally {
      setCancelling(false);
      setCancelTarget(null);
    }
  };

  const borrowAgain = (r: Reservation) => {
    setCart(Object.fromEntries(r.items.map((item) => [item.equipmentItemId, item.quantity])));
    setNotice("Same items selected. Check the dates, then send your request.");
    navigate("/app/selection");
  };

  const shown = reservations
    .filter((r) => activeTab === "ALL" || reservationTab(r) === activeTab)
    .sort((a, b) => borrowerPriority(a) - borrowerPriority(b));

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1>My Reservations</h1>
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link to="/app/equipment">
            <Plus className="w-4 h-4" />
            New
          </Link>
        </Button>
      </div>

      <PhoneAppCard benefit="Know when the Board answers, and be reminded before your return time." />

      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
        {reservationTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors",
              activeTab === tab.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <ErrorState
          title="Could not load reservations"
          description={error}
          onRetry={() => void refresh()}
        />
      )}

      {loading ? (
        <LoadingState message="Loading your reservations…" />
      ) : shown.length ? (
        <div className="space-y-3">
          {shown.map((r, index) => (
            <article
              key={r.id}
              style={order(index)}
              className={cn(
                "reveal space-y-4 rounded-xl border bg-card p-4 sm:p-5",
                r.derivedStatus === "OVERDUE"
                  ? "border-destructive"
                  : r.id === justSent
                    ? "arrived border-primary"
                    : "border-border"
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold">
                    {r.items.map((item) => (
                      <span key={item.lineId} className="block">
                        <span className="text-muted-foreground">{item.quantity} × </span>
                        <span>{item.name}</span>
                      </span>
                    ))}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {fmtWindow(r.pickupAt, r.returnAt)}
                  </p>
                  <TimeLeft reservation={r} className="mt-2" />
                </div>
                <StatusBadge status={r.derivedStatus as DomainStatus} className="shrink-0" />
              </div>

              <ReservationProgress reservation={r} />

              <div className="flex flex-col gap-2 empty:hidden sm:flex-row-reverse">
                {r.status === "APPROVED" && r.derivedStatus !== "RETURNED" && (
                  <Button onClick={() => setSelectedQr(r)} className="gap-2 max-sm:w-full">
                    <QrCode className="w-5 h-5" />
                    Show Handover QR
                  </Button>
                )}
                {reservationTab(r) === "BORROWED" && r.extension?.status !== "PENDING" && (
                  <Button
                    variant="outline"
                    onClick={() => setExtensionTarget(r)}
                    className="gap-2 max-sm:w-full"
                  >
                    <CalendarPlus className="h-4 w-4" />
                    Ask for more time
                  </Button>
                )}
                {["PENDING", "APPROVED"].includes(r.status) &&
                  Date.parse(r.pickupAt) > Date.now() && (
                    <Button
                      variant="ghost"
                      onClick={() => setCancelTarget(r)}
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive max-sm:w-full"
                    >
                      Cancel reservation
                    </Button>
                  )}
                {reservationTab(r) === "PAST" && (
                  <Button
                    variant="outline"
                    onClick={() => borrowAgain(r)}
                    className="gap-2 max-sm:w-full"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Borrow again
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        !error && (
          <EmptyState
            icon={PackageCheck}
            title={reservations.length ? "Nothing here" : "No reservations yet"}
            description={
              reservations.length
                ? "Choose another tab to see your other reservations."
                : "Choose equipment and send your first request. You can follow it here."
            }
            actionLabel="Browse equipment"
            onAction={() => navigate("/app/equipment")}
          />
        )
      )}

      {selectedQr && (
        <HandoverQrDialog
          reservation={selectedQr}
          onClose={() => setSelectedQr(null)}
          onChanged={refresh}
        />
      )}

      {extensionTarget && (
        <ExtensionDialog
          reservation={extensionTarget}
          onClose={() => setExtensionTarget(null)}
          onSent={() => {
            setExtensionTarget(null);
            setNotice("Request sent. We will notify you when the Board answers.");
            void refresh();
          }}
        />
      )}

      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open && !cancelling) setCancelTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel this reservation?</DialogTitle>
            <DialogDescription>
              {cancelTarget?.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}. You
              will need a new request to get it back.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button variant="destructive" disabled={cancelling} onClick={cancel}>
              {cancelling ? "Cancelling…" : "Yes, cancel it"}
            </Button>
            <Button variant="outline" disabled={cancelling} onClick={() => setCancelTarget(null)}>
              Keep it
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
