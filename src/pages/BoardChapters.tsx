import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";

import { ErrorState } from "@/components/shared/FeedbackStates";
import { LoadingState } from "@/components/shared/LoadingState";
import { PageHeading } from "@/components/shared/PageHeading";
import { type Notify } from "@/lib/notice";
import { api, post, patch, remembered } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export default function BoardChapters({ setNotice }: { setNotice: Notify }) {
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [chapters, setChapters] = useState<
    Array<{ id: string; name: string; shortCode: string; active: boolean }>
  >(() => remembered("/api/v1/board/chapters") ?? []);
  const [name, setName] = useState("");
  const [shortCode, setShortCode] = useState("");
  const [loading, setLoading] = useState(!remembered("/api/v1/board/chapters"));
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const refresh = useCallback(() => {
    return api<typeof chapters>("/api/v1/board/chapters")
      .then((data) => {
        setChapters(data);
        setLoadError("");
      })
      .catch((error: Error) => setLoadError(error.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, retry]);

  const addChapter = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api("/api/v1/board/chapters", post({ name, shortCode }));
      setName("");
      setShortCode("");
      setNotice(`Chapter ${name} created.`);
      refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not create chapter.", "error");
    }
  };

  const toggleChapter = async (ch: { id: string; name: string; active: boolean }) => {
    try {
      await api(`/api/v1/board/chapters/${ch.id}`, patch({ active: !ch.active }));
      setNotice(ch.active ? `${ch.name} deactivated.` : `${ch.name} reactivated.`);
      refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not update chapter.", "error");
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
      {loadError && <ErrorState description={loadError} onRetry={() => setRetry((r) => r + 1)} />}
      <PageHeading
        eyebrow="BOARD · CHAPTERS"
        title="Chapter Borrowers"
        description="Technical chapters, affinity groups, and student branches authorized for group reservations."
      />

      <form
        onSubmit={addChapter}
        className="flex flex-wrap gap-2 p-4 rounded-xl border border-border bg-card shadow-xs"
      >
        <Input
          placeholder="Chapter Name (e.g. Computer Society Chapter)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          aria-label="Chapter name"
          className="basis-full sm:basis-0 sm:flex-1"
        />
        <Input
          aria-label="Short code"
          placeholder="Code (e.g. CS)"
          value={shortCode}
          onChange={(e) => setShortCode(e.target.value)}
          required
          className="min-w-0 flex-1 sm:flex-none sm:w-40 font-mono uppercase placeholder:normal-case placeholder:font-sans"
        />
        <Button type="submit" variant="default" size="sm" className="text-xs shrink-0">
          <Plus className="w-3.5 h-3.5 mr-1" /> Add Chapter
        </Button>
      </form>

      {loading ? (
        <LoadingState message="Loading chapters…" />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {chapters.map((ch) => (
            <div
              key={ch.id}
              className="p-4 rounded-xl border border-border bg-card shadow-xs flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <h2
                  className={cn(
                    "font-bold text-sm",
                    ch.active ? "text-foreground" : "text-muted-foreground line-through"
                  )}
                >
                  {ch.name}
                </h2>
                <span className="font-mono text-xs text-primary font-bold">{ch.shortCode}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => toggleChapter(ch)}
                  className="text-xs h-7 px-2"
                >
                  {ch.active ? "Disable" : "Enable"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteTarget(ch)}
                  className="text-xs h-7 min-w-11 sm:min-w-0 px-2 text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                  aria-label={`Delete ${ch.name}`}
                  title="Permanently delete this chapter"
                >
                  <Trash2 className="w-3 h-3" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Delete Chapter Modal */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md p-6 bg-card border-border sm:rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 className="w-5 h-5" />
              <span>Delete Chapter?</span>
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently delete chapter &ldquo;{deleteTarget?.name}
              &rdquo;? This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteBusy}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleteBusy}
              onClick={async () => {
                if (!deleteTarget) return;
                setDeleteBusy(true);
                try {
                  await api(`/api/v1/board/chapters/${deleteTarget.id}`, { method: "DELETE" });
                  setNotice(`Chapter "${deleteTarget.name}" deleted.`);
                  setDeleteTarget(null);
                  refresh();
                } catch (err) {
                  setNotice(
                    err instanceof Error ? err.message : "Could not delete chapter.",
                    "error"
                  );
                } finally {
                  setDeleteBusy(false);
                }
              }}
            >
              {deleteBusy ? "Deleting…" : "Delete Permanently"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
