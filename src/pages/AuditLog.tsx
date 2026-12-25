import { Button } from "@/components/ui/button";
import { PAGE_SIZE } from "@/shared/contracts";
import { useEffect, useState } from "react";
import { DateTime } from "luxon";
import { Activity, FileClock } from "lucide-react";

import { EmptyState, ErrorState } from "@/components/shared/FeedbackStates";
import { PageHeading } from "@/components/shared/PageHeading";
import { api, remembered } from "@/lib/api";
import { titleCase } from "@/lib/format";

import { TZ } from "@/lib/reservation-window";

const AUDIT = "/api/v1/board/audit";

export default function AuditLog() {
  const [events, setEvents] = useState<
    Array<{
      id: string;
      entityType: string;
      entityId: string;
      action: string;
      createdAt: number;
      data: string;
      actorName: string;
    }>
  >(() => remembered(AUDIT) ?? []);
  const [more, setMore] = useState(events.length === PAGE_SIZE);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    api<typeof events>(AUDIT)
      .then((rows) => {
        setEvents(rows);
        setMore(rows.length === PAGE_SIZE);
        setError("");
      })
      .catch((e: Error) => setError(e.message));
  }, [retry]);

  const loadOlder = async () => {
    setBusy(true);
    try {
      const older = await api<typeof events>(`${AUDIT}?offset=${events.length}`);
      const known = new Set(events.map((event) => event.id));
      setEvents([...events, ...older.filter((event) => !known.has(event.id))]);
      setMore(older.length === PAGE_SIZE);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load older activity.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
      <PageHeading
        eyebrow="BOARD · AUDIT"
        title="Recorded Activity Log"
        description="Immutable chronological record of reservations, approvals, and physical handovers."
      />

      {error ? (
        <ErrorState
          title="Could not load audit log"
          description={error}
          onRetry={() => setRetry((r) => r + 1)}
        />
      ) : events.length ? (
        <div className="rounded-xl border border-border bg-card overflow-hidden shadow-xs divide-y divide-border/60">
          {events.map((event) => (
            <div
              key={event.id}
              className="p-3 sm:p-4 flex items-center justify-between gap-3 text-xs hover:bg-surface-subtle/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Activity className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-bold text-foreground">
                    {titleCase(event.action.replaceAll("_", " "))}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {event.actorName} · {event.entityType.toLowerCase()}{" "}
                    <code className="font-mono">{event.entityId.slice(0, 12)}</code>
                  </div>
                </div>
              </div>

              <div className="text-right text-xs text-muted-foreground whitespace-nowrap font-mono">
                {DateTime.fromMillis(event.createdAt).setZone(TZ).toFormat("dd LLL · HH:mm")}
              </div>
            </div>
          ))}
          {more && (
            <div className="p-3 text-center">
              <Button variant="outline" disabled={busy} onClick={() => void loadOlder()}>
                {busy ? "Loading…" : "Show older activity"}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <EmptyState
          icon={FileClock}
          title="No activity recorded yet"
          description="Board actions and equipment handovers will be recorded here."
        />
      )}
    </div>
  );
}
