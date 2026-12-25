import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  ClipboardList,
  Clock3,
  Package,
  QrCode,
} from "lucide-react";

import { StatusBadge, type DomainStatus } from "@/components/shared/StatusBadge";
import { TimeLeft } from "@/components/shared/TimeLeft";
import { Metric, MetricPanel } from "@/components/shared/Metric";
import { ErrorState } from "@/components/shared/FeedbackStates";
import { PageHeading } from "@/components/shared/PageHeading";
import { PhoneAppCard } from "@/components/PhoneAppCard";
import { useLive } from "@/lib/live";
import { order } from "@/lib/motion";
import { api, remembered } from "@/lib/api";
import { fmtDay, fmtTime, fmtWindow } from "@/lib/format";
import { Button } from "@/components/ui/button";

import { type Reservation } from "@/app/types";

export default function BoardDashboard({ pendingCount }: { pendingCount: number }) {
  const live = useLive();
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<{
    pickupsToday: number;
    returnsToday: number;
    currentlyBorrowed: number;
    overdue: number;
    nextPickups: Reservation[];
    nextReturns: Reservation[];
  } | null>(() => remembered("/api/v1/board/dashboard") ?? null);

  useEffect(() => {
    api<typeof data>("/api/v1/board/dashboard")
      .then((next) => {
        setData(next);
        setLoadError("");
      })
      .catch((error: Error) => setLoadError(error.message));
  }, [retry, live]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
      {loadError && <ErrorState description={loadError} onRetry={() => setRetry((r) => r + 1)} />}
      <PageHeading
        eyebrow="BOARD · OVERVIEW"
        title="Logistics Dashboard"
        description="Current reservation, pickup, return, and inventory activity."
        action={
          <Button asChild variant="default" size="sm" className="gap-2 max-sm:hidden">
            <Link to="/board/scan">
              <QrCode className="w-4 h-4" />
              <span>Open Desk Scanner</span>
            </Link>
          </Button>
        }
      />

      <PhoneAppCard benefit="Know at once about new requests and late loans." />

      {pendingCount > 0 && (
        <Link
          to="/board/reservations?status=PENDING"
          className="flex min-h-14 items-center gap-3 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 font-semibold text-[var(--warning-text)] hover:brightness-110"
        >
          <ClipboardList className="h-5 w-5 shrink-0" />
          <span className="flex-1">
            {pendingCount === 1
              ? "1 request is waiting for your answer"
              : `${pendingCount} requests are waiting for your answer`}
          </span>
          <ArrowRight className="h-5 w-5 shrink-0" />
        </Link>
      )}

      <MetricPanel>
        <Metric
          label="Pickups Today"
          value={data?.pickupsToday ?? "—"}
          description="Handover scheduled today"
          icon={ArrowDownToLine}
        />
        <Metric
          label="Returns Today"
          value={data?.returnsToday ?? "—"}
          description="Equipment expected back"
          icon={Check}
        />
        <Metric
          label="Currently Borrowed"
          value={data?.currentlyBorrowed ?? "—"}
          description="Out with members"
          icon={Package}
        />
        <Metric
          label="Past Return Time"
          value={data?.overdue ?? "—"}
          description="Overdue check-ins"
          icon={Clock3}
          alert={Boolean(data?.overdue)}
        />
      </MetricPanel>

      {/* Operational Schedules Side by Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Next Pickups */}
        <section className="rounded-xl border border-border bg-card p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-border/70">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <ArrowDownToLine className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-bold text-sm text-foreground">Next Scheduled Pickups</h2>
                <p className="text-xs text-muted-foreground">Members collecting equipment</p>
              </div>
            </div>
            <Link
              to="/board/reservations"
              className="flex min-h-11 shrink-0 items-center text-xs font-semibold text-primary hover:underline"
            >
              View queue →
            </Link>
          </div>

          {data?.nextPickups?.length ? (
            <div className="space-y-3">
              {data.nextPickups.map((r, index) => (
                <div
                  key={r.id}
                  style={order(index)}
                  className="reveal p-3 rounded-lg border border-border bg-surface-subtle space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-foreground">{r.borrower.name}</span>
                    <StatusBadge status={r.derivedStatus as DomainStatus} />
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {r.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                  </p>
                  <p className="text-xs text-muted-foreground font-mono">
                    {fmtWindow(r.pickupAt, r.returnAt)}
                  </p>
                  <TimeLeft reservation={r} />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground py-4 text-center">
              No upcoming pickups scheduled.
            </p>
          )}
        </section>

        {/* Next Returns */}
        <section className="rounded-xl border border-border bg-card p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-border/70">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[var(--success-bg)] text-[var(--success-text)] flex items-center justify-center">
                <Check className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-bold text-sm text-foreground">Expected Returns</h2>
                <p className="text-xs text-muted-foreground">Due back at the desk</p>
              </div>
            </div>
            <Link
              to="/board/scan"
              className="flex min-h-11 shrink-0 items-center text-xs font-semibold text-primary hover:underline"
            >
              Scan returns →
            </Link>
          </div>

          {data?.nextReturns?.length ? (
            <div className="space-y-3">
              {data.nextReturns.map((r, index) => (
                <div
                  key={r.id}
                  style={order(index)}
                  className="reveal p-3 rounded-lg border border-border bg-surface-subtle space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-foreground">{r.borrower.name}</span>
                    <StatusBadge status={r.derivedStatus as DomainStatus} />
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {r.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                  </p>
                  <p className="text-xs text-muted-foreground font-mono">
                    Return by: {fmtDay(r.returnAt)} · {fmtTime(r.returnAt)}
                  </p>
                  <TimeLeft reservation={r} />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground py-4 text-center">
              No equipment returns due.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
