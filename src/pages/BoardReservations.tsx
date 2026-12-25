import { PAGE_SIZE } from "@/shared/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { DateTime } from "luxon";
import { CalendarDays, Check, ClipboardList, Clock, Package, QrCode, Trash2 } from "lucide-react";

import { StatusBadge, type DomainStatus } from "@/components/shared/StatusBadge";
import { TimeLeft } from "@/components/shared/TimeLeft";
import { EmptyState, ErrorState } from "@/components/shared/FeedbackStates";
import { LoadingState } from "@/components/shared/LoadingState";
import { PageHeading } from "@/components/shared/PageHeading";
import { ExtensionAnswer } from "@/components/ExtensionAnswer";
import { HandoverPanel } from "@/components/HandoverPanel";
import { useLive } from "@/lib/live";
import { order } from "@/lib/motion";
import { useUrlState } from "@/lib/navigation";
import { type Notify } from "@/lib/notice";
import type { BorrowerHistory } from "@/shared/contracts";
import { api, allPages, post, patch, remembered } from "@/lib/api";
import { fmtDay, fmtTime, fmtWindow, titleCase } from "@/lib/format";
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
import { TZ } from "@/lib/reservation-window";

const OPEN = "/api/v1/board/reservations?state=open";
const pastPath = (offset: number) => `/api/v1/board/reservations?state=past&offset=${offset}`;

const wantsMoreTime = (r: Reservation) => r.extension?.status === "PENDING";
const queueFilters: Record<string, string[]> = {
  PENDING: ["PENDING"],
  APPROVED: ["APPROVED"],
  BORROWED: ["BORROWED", "PARTIALLY_RETURNED", "OVERDUE"],
  COMPLETED: ["RETURNED"],
};
/** Late loans first, then requests to answer, loans out, pickups to come and history. */
const queuePriority = (r: Reservation) => {
  const order = ["OVERDUE", "PENDING", "PARTIALLY_RETURNED", "BORROWED", "APPROVED"];
  const waiting = wantsMoreTime(r) && r.derivedStatus !== "OVERDUE";
  const index = order.indexOf(waiting ? "PENDING" : r.derivedStatus);
  return index < 0 ? order.length : index;
};
const describeHistory = ({ loans, late, damaged }: BorrowerHistory) =>
  loans
    ? [
        loans === 1 ? "1 loan" : `${loans} loans`,
        late && `${late} late`,
        damaged && `${damaged} damaged`,
      ]
        .filter((part) => typeof part === "string")
        .map((part) => part.replace(" ", "\u00a0"))
        .join(" · ")
    : "First loan";

export default function BoardReservations({
  setNotice,
  onQueueChange,
}: {
  setNotice: Notify;
  onQueueChange: () => void;
}) {
  const live = useLive();
  // Everything that still needs the Board is loaded. The past grows for years, so it comes in parts.
  const [open, setOpen] = useState<Reservation[]>(() => remembered(OPEN) ?? []);
  const [past, setPast] = useState<Reservation[]>(() => remembered(pastPath(0)) ?? []);
  const [morePast, setMorePast] = useState(past.length === PAGE_SIZE);
  const [loadingPast, setLoadingPast] = useState(false);
  const openIds = new Set(open.map((r) => r.id));
  const reservations = [...open, ...past.filter((r) => !openIds.has(r.id))];
  const [chapters, setChapters] = useState<
    Array<{ id: string; name: string; shortCode: string; active: boolean }>
  >([]);
  const [loadError, setLoadError] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(!remembered(OPEN));
  const [filter, setFilter] = useUrlState("status", "ALL", ["ALL", ...Object.keys(queueFilters)]);
  const [deleteTarget, setDeleteTarget] = useState<Reservation | null>(null);
  const [approving, setApproving] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [handoverTarget, setHandoverTarget] = useState<Reservation | null>(null);
  const [declineTarget, setDeclineTarget] = useState<{
    reservation: Reservation;
    extension: boolean;
  } | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [declining, setDeclining] = useState(false);
  const [borrowerInfo, setBorrowerInfo] = useState<{
    name: string;
    email: string;
    phone: string | null;
    borrowingCount: number;
    chapterName: string | null;
    totalCollected?: number;
    stillBorrowed?: number;
  } | null>(null);
  const [borrowerOpen, setBorrowerOpen] = useState(false);
  const [borrowerLoading, setBorrowerLoading] = useState(false);
  const [borrowerError, setBorrowerError] = useState("");
  const borrowerRequest = useRef(0);
  const openBorrower = async (reservationId: string) => {
    const requestId = ++borrowerRequest.current;
    setBorrowerInfo(null);
    setBorrowerError("");
    setBorrowerLoading(true);
    setBorrowerOpen(true);
    try {
      const info = await api<NonNullable<typeof borrowerInfo>>(
        `/api/v1/board/reservations/${reservationId}/borrower`
      );
      if (requestId === borrowerRequest.current) setBorrowerInfo(info);
    } catch (e) {
      if (requestId === borrowerRequest.current)
        setBorrowerError(e instanceof Error ? e.message : "Could not load borrower details.");
    } finally {
      if (requestId === borrowerRequest.current) setBorrowerLoading(false);
    }
  };

  const refresh = useCallback(
    () =>
      Promise.all([allPages<Reservation>(OPEN), api<Reservation[]>(pastPath(0))])
        .then(([current, recent]) => {
          setOpen(current);
          // Older parts that were already opened stay in place.
          const recentIds = new Set(recent.map((r) => r.id));
          setPast((known) => {
            const older = known.slice(PAGE_SIZE).filter((r) => !recentIds.has(r.id));
            if (!older.length) setMorePast(recent.length === PAGE_SIZE);
            return [...recent, ...older];
          });
          setLoadError("");
        })
        .catch((e: Error) => setLoadError(e.message))
        .finally(() => setLoading(false)),
    []
  );

  const loadOlder = async () => {
    setLoadingPast(true);
    try {
      const older = await api<Reservation[]>(pastPath(past.length));
      const known = new Set(past.map((r) => r.id));
      setPast([...past, ...older.filter((r) => !known.has(r.id))]);
      setMorePast(older.length === PAGE_SIZE);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not load older reservations.", "error");
    } finally {
      setLoadingPast(false);
    }
  };

  const handleForceDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/v1/board/reservations/${deleteTarget.id}/force`, { method: "DELETE" });
      setNotice(`Reservation for ${deleteTarget.borrower.name} was permanently force-deleted.`);
      setDeleteTarget(null);
      onQueueChange();
      refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to force delete reservation.", "error");
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => void refresh(), [refresh, live]);

  useEffect(() => {
    api<typeof chapters>("/api/v1/board/chapters")
      .then((data) => {
        setChapters(data);
        setLoadError("");
      })
      .catch((e: Error) => setNotice(e.message, "error"));
  }, [setNotice]);

  const assignChapter = async (reservation: Reservation, chapterId: string) => {
    try {
      await api(
        `/api/v1/board/reservations/${reservation.id}/chapter`,
        patch({ chapterId: chapterId || null })
      );
      setNotice("Project or team assignment updated.");
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not update project or team.", "error");
    }
  };

  const approve = async (id: string, extension = false) => {
    setApproving(id);
    try {
      await api(
        `/api/v1/board/reservations/${id}/${extension ? "extension" : "approve"}`,
        post(extension ? { approve: true } : undefined)
      );
      setNotice(
        `${extension ? "More time given" : "Reservation approved"}. The borrower has been notified.`
      );
      onQueueChange();
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not update reservation.", "error");
    } finally {
      setApproving("");
    }
  };

  const decline = async () => {
    if (!declineTarget) return;
    const { reservation, extension } = declineTarget;
    setDeclining(true);
    try {
      await api(
        `/api/v1/board/reservations/${reservation.id}/${extension ? "extension" : "decline"}`,
        post({ ...(extension && { approve: false }), reason: declineReason })
      );
      setNotice(
        `${extension ? "Return time unchanged" : "Reservation declined"}. The borrower has been notified.`
      );
      setDeclineTarget(null);
      onQueueChange();
      refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not update reservation.", "error");
    } finally {
      setDeclining(false);
    }
  };

  const openDecline = (reservation: Reservation, extension: boolean) => {
    setDeclineReason("");
    setDeclineTarget({ reservation, extension });
  };

  const matching = (status: string) =>
    status === "ALL"
      ? reservations
      : reservations.filter(
          (r) =>
            queueFilters[status].includes(r.derivedStatus) ||
            (status === "PENDING" && wantsMoreTime(r))
        );
  const filtered = [...matching(filter)].sort((a, b) => queuePriority(a) - queuePriority(b));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 50) - 1));
  const shown = filtered.slice(currentPage * 50, (currentPage + 1) * 50);
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
      <PageHeading
        eyebrow="BOARD · RESERVATIONS"
        title="Reservation requests"
        description="Approve or decline requests, then scan the borrower's QR at pickup and return."
        action={
          <Button asChild variant="outline" size="sm" className="gap-2 max-sm:hidden">
            <Link to="/board/calendar">
              <CalendarDays className="w-4 h-4" />
              <span>Open Calendar</span>
            </Link>
          </Button>
        }
      />

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
        {["ALL", ...Object.keys(queueFilters)].map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={filter === status}
            onClick={() => {
              setFilter(status);
              setPage(0);
            }}
            className={cn(
              "min-h-11 px-4 rounded-full text-sm font-semibold whitespace-nowrap transition-all flex items-center gap-2 border active:scale-95 focus-visible:ring-2 focus-visible:ring-primary",
              filter === status
                ? "bg-primary text-primary-foreground border-primary shadow-xs"
                : "bg-card border-border/80 text-muted-foreground hover:text-foreground"
            )}
          >
            <span>{status === "ALL" ? "All" : titleCase(status)}</span>
            <span
              className={cn(
                "px-1.5 py-0.2 rounded-full text-xs",
                filter === status ? "bg-white text-[#070fdd]" : "bg-muted text-muted-foreground"
              )}
            >
              {matching(status).length}
              {morePast && (status === "ALL" || status === "COMPLETED") && "+"}
            </span>
          </button>
        ))}
      </div>

      {loadError && <ErrorState description={loadError} onRetry={() => void refresh()} />}
      {filtered.length > 50 && (
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            disabled={!currentPage}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous page
          </Button>
          <span>
            Page {currentPage + 1} of {Math.max(1, Math.ceil(filtered.length / 50))} ·{" "}
            {filtered.length} reservations
          </span>
          <Button
            variant="outline"
            disabled={(currentPage + 1) * 50 >= filtered.length}
            onClick={() => setPage(currentPage + 1)}
          >
            Next page
          </Button>
        </div>
      )}
      {loading ? (
        <LoadingState message="Loading reservation requests…" />
      ) : shown.length ? (
        <div className="space-y-3">
          {shown.map((r, index) => (
            <article
              key={r.id}
              style={order(index)}
              className="reveal rounded-xl border border-border bg-card p-4 sm:p-5 shadow-xs space-y-3"
            >
              <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-3">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-primary/10 flex flex-col items-center justify-center text-primary font-bold text-xs shrink-0">
                    <span>{DateTime.fromISO(r.pickupAt).setZone(TZ).toFormat("dd")}</span>
                    <span className="text-xs uppercase font-semibold">
                      {DateTime.fromISO(r.pickupAt).setZone(TZ).toFormat("LLL")}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold text-foreground">
                      <button
                        type="button"
                        onClick={() => openBorrower(r.id)}
                        className="min-h-11 sm:min-h-0 text-left text-primary hover:underline rounded focus-visible:ring-2 focus-visible:ring-primary"
                        aria-label={"View borrower details for " + r.borrower.name}
                      >
                        {r.borrower.name}
                      </button>
                    </h2>
                    {r.borrower.type === "CHAPTER" && (
                      <p className="text-xs text-muted-foreground">
                        Requested by{" "}
                        <strong className="text-foreground">{r.requestedBy.name}</strong>
                      </p>
                    )}
                    {r.borrowerHistory && (
                      <p className="text-xs text-muted-foreground">
                        {describeHistory(r.borrowerHistory)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="shrink-0">
                  <StatusBadge status={r.derivedStatus as DomainStatus} />
                </div>
              </div>
              {r.extension && wantsMoreTime(r) && (
                <ExtensionAnswer
                  extension={r.extension}
                  busy={Boolean(approving)}
                  onApprove={() => void approve(r.id, true)}
                  onDecline={() => openDecline(r, true)}
                />
              )}
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Project/team
                <select
                  aria-label={`Assign project or team for ${r.borrower.name}`}
                  value={r.borrower.type === "CHAPTER" ? r.borrower.id : ""}
                  onChange={(e) => void assignChapter(r, e.target.value)}
                  className="min-h-11 sm:min-h-9 min-w-0 flex-1 sm:max-w-xs rounded-md border border-input bg-card px-2 text-foreground"
                >
                  <option value="">Unassigned</option>
                  {chapters
                    .filter((ch) => ch.active || ch.id === r.borrower.id)
                    .map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name} ({ch.shortCode})
                      </option>
                    ))}
                </select>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-muted-foreground">
                <div className="flex flex-wrap items-center gap-2">
                  <Clock className="w-4 h-4 text-primary" />
                  <span className="font-medium text-foreground">
                    {fmtWindow(r.pickupAt, r.returnAt)}
                  </span>
                  <TimeLeft reservation={r} />
                </div>
                {r.declineReason && <p>Declined: {r.declineReason}</p>}
                {r.note && (
                  <p className="text-xs text-foreground bg-surface-subtle px-2.5 py-1 rounded-md border border-border">
                    Note: "{r.note}"
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {r.items.map((item) => (
                  <span
                    key={item.lineId}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-subtle border border-border text-xs text-foreground"
                  >
                    <Package className="w-3.5 h-3.5 text-muted-foreground" />
                    <span>
                      {item.quantity} × {item.name}
                    </span>
                    {item.assignedAssets && item.assignedAssets.length > 0 && (
                      <span className="font-mono text-xs text-primary font-semibold">
                        ({item.assignedAssets.map((a) => a.assetCode).join(", ")})
                      </span>
                    )}
                  </span>
                ))}
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-border/50">
                {r.collectedCount === 0 &&
                !["BORROWED", "RETURNED", "ACTIVE"].includes(r.status) ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleteTarget(r)}
                    className="text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 gap-1 h-7 px-2"
                    title="Delete this uncollected reservation request"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span className="text-xs">Delete request</span>
                  </Button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2 max-sm:[&>*]:flex-1">
                  {r.status === "APPROVED" && r.derivedStatus !== "RETURNED" && (
                    <>
                      <Button asChild variant="outline" size="sm" className="gap-1.5 max-sm:hidden">
                        <Link to="/board/scan">
                          <QrCode className="w-3.5 h-3.5" />
                          Scan QR
                        </Link>
                      </Button>
                      <Button size="sm" onClick={() => setHandoverTarget(r)}>
                        {r.collectedCount > r.returnedCount
                          ? "Mark as returned"
                          : "Mark as handed over"}
                      </Button>
                    </>
                  )}
                  {r.status === "PENDING" && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openDecline(r, false)}
                        className="text-xs text-destructive hover:bg-destructive/10"
                      >
                        Decline
                      </Button>
                      <Button
                        variant="default"
                        size="sm"
                        disabled={Boolean(approving)}
                        onClick={() => approve(r.id)}
                        className="gap-1.5"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{approving === r.id ? "Approving…" : "Approve reservation"}</span>
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={ClipboardList}
          title="No requests found"
          description="There are currently no reservations matching this filter."
        />
      )}
      {morePast && !loading && (filter === "ALL" || filter === "COMPLETED") && (
        <div className="text-center">
          <Button variant="outline" disabled={loadingPast} onClick={() => void loadOlder()}>
            {loadingPast ? "Loading…" : "Load older reservations"}
          </Button>
        </div>
      )}

      {/* Asset Allocation Dialog: Matches E2E test selectors & accessible dialog */}
      <Dialog open={borrowerOpen} onOpenChange={setBorrowerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Borrower information</DialogTitle>
            <DialogDescription>
              {borrowerInfo?.chapterName
                ? "Contact details of the member who requested equipment for " +
                  borrowerInfo.chapterName +
                  "."
                : "Contact details and borrowing history."}
            </DialogDescription>
          </DialogHeader>
          {borrowerLoading && <p className="text-sm">Loading borrower details…</p>}
          {borrowerError && (
            <p role="alert" className="text-sm text-destructive">
              {borrowerError}
            </p>
          )}
          {borrowerInfo && (
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Full name</dt>
                <dd className="font-medium">{borrowerInfo.name}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Email</dt>
                <dd>
                  <a
                    className="text-primary break-all hover:underline"
                    href={"mailto:" + borrowerInfo.email}
                  >
                    {borrowerInfo.email}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Phone number</dt>
                <dd>
                  {borrowerInfo.phone ? (
                    <a className="text-primary hover:underline" href={"tel:" + borrowerInfo.phone}>
                      {borrowerInfo.phone}
                    </a>
                  ) : (
                    "Not provided"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {borrowerInfo.chapterName
                    ? "Times this chapter borrowed equipment"
                    : "Times borrowed equipment"}
                </dt>
                <dd className="font-medium">{borrowerInfo.borrowingCount}</dd>
              </div>
              {borrowerInfo.totalCollected !== undefined && (
                <div>
                  <dt className="text-muted-foreground">Equipment activity</dt>
                  <dd className="font-medium">
                    {borrowerInfo.totalCollected} materials collected in total ·{" "}
                    {borrowerInfo.stillBorrowed ?? 0} still borrowed
                  </dd>
                </div>
              )}
            </dl>
          )}
          <p className="text-xs text-muted-foreground">
            Counts reservations with at least one material collected, including current loans.
            Requests without pickup are excluded.
          </p>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(handoverTarget)}
        onOpenChange={(open) => {
          if (!open) setHandoverTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Equipment handover</DialogTitle>
            <DialogDescription>
              {handoverTarget?.borrower.name} ·{" "}
              {handoverTarget && fmtWindow(handoverTarget.pickupAt, handoverTarget.returnAt)}
            </DialogDescription>
          </DialogHeader>
          {handoverTarget && (
            <HandoverPanel
              key={handoverTarget.id}
              reservation={handoverTarget}
              onRecorded={() => void refresh()}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(declineTarget)}
        onOpenChange={(open) => {
          if (!open && !declining) setDeclineTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {declineTarget?.extension ? "Refuse more time?" : "Decline this request?"}
            </DialogTitle>
            <DialogDescription>
              {declineTarget?.extension
                ? `The equipment stays due on ${fmtDay(declineTarget.reservation.returnAt)} at ${fmtTime(declineTarget.reservation.returnAt)}. `
                : ""}
              {declineTarget?.reservation.borrower.name} will be notified and will see your reason.
            </DialogDescription>
          </DialogHeader>
          <label htmlFor="decline-reason" className="text-sm font-medium">
            Reason (optional)
          </label>
          <textarea
            id="decline-reason"
            value={declineReason}
            maxLength={300}
            onChange={(e) => setDeclineReason(e.target.value)}
            placeholder="e.g. The projector is reserved for an event that day."
            className="w-full min-h-[80px] rounded-lg border border-input bg-card p-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={declining} onClick={() => setDeclineTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={declining} onClick={decline}>
              {declining
                ? "Sending…"
                : declineTarget?.extension
                  ? "Refuse more time"
                  : "Decline request"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Request Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md p-6 bg-card border-border sm:rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 className="w-5 h-5" />
              <span>Delete reservation request?</span>
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently delete the reservation request for{" "}
              <strong>{deleteTarget?.borrower.name}</strong> (requested by{" "}
              {deleteTarget?.requestedBy.name})?
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 text-xs text-muted-foreground bg-destructive/10 border border-destructive/20 rounded-lg p-3 space-y-1">
            <p className="font-semibold text-destructive">⚠️ Permanent Action</p>
            <p>This permanently removes this reservation and its unfulfilled reservation data.</p>
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleForceDelete}
              disabled={deleting}
              className="gap-1.5"
            >
              <Trash2 className="w-4 h-4" />
              <span>{deleting ? "Deleting…" : "Delete request"}</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
