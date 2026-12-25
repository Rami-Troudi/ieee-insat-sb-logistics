import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Boxes, Pencil, Plus, Trash2 } from "lucide-react";
import type { KitDTO } from "@/shared/contracts";
import { EmptyState, ErrorState } from "@/components/shared/FeedbackStates";
import { LoadingState } from "@/components/shared/LoadingState";
import { PageHeading } from "@/components/shared/PageHeading";
import { QuantityStepper } from "@/components/shared/QuantityStepper";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, post, remembered } from "@/lib/api";
import type { Notify } from "@/lib/notice";

type Equipment = { id: string; name: string; active: boolean };
type Kit = Omit<KitDTO, "available" | "items"> & {
  items: Array<KitDTO["items"][number] & { active: boolean }>;
};
type Draft = { id?: string; name: string; description: string; quantities: Record<string, number> };
const emptyDraft: Draft = { name: "", description: "", quantities: {} };

export default function BoardKits({ setNotice }: { setNotice: Notify }) {
  const [kits, setKits] = useState<Kit[]>(() => remembered("/api/v1/board/kits") ?? []);
  const [equipment, setEquipment] = useState<Equipment[]>(
    () => remembered("/api/v1/board/inventory") ?? []
  );
  const [loading, setLoading] = useState(!remembered("/api/v1/board/kits"));
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Kit | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  const refresh = useCallback(
    () =>
      Promise.all([api<Kit[]>("/api/v1/board/kits"), api<Equipment[]>("/api/v1/board/inventory")])
        .then(([found, inventory]) => {
          setKits(found);
          setEquipment(inventory);
          setLoadError("");
        })
        .catch((e: Error) => setLoadError(e.message))
        .finally(() => setLoading(false)),
    []
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const open = (next: Draft) => {
    setFormError("");
    setDraft(next);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const items = Object.entries(draft.quantities)
      .filter(([, quantity]) => quantity > 0)
      .map(([equipmentItemId, quantity]) => ({ equipmentItemId, quantity }));
    if (!items.length) {
      setFormError("Choose at least one item.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await api(`/api/v1/board/kits${draft.id ? `/${draft.id}` : ""}`, {
        ...post({ name: draft.name, description: draft.description, items }),
        method: draft.id ? "PUT" : "POST",
      });
      setDraft(null);
      setNotice("Kit saved. Borrowers can choose it now.");
      await refresh();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Could not save the kit.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api(`/api/v1/board/kits/${deleteTarget.id}`, { method: "DELETE" });
      setNotice("Kit deleted. The equipment itself is unchanged.");
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not delete the kit.", "error");
    } finally {
      setBusy(false);
      setDeleteTarget(null);
    }
  };

  const setQuantity = (id: string, quantity: number) =>
    setDraft((current) =>
      current ? { ...current, quantities: { ...current.quantities, [id]: quantity } } : current
    );

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-4 sm:px-6 sm:py-6">
      <PageHeading
        eyebrow="BOARD · KITS"
        title="Ready-made kits"
        description="Sets of equipment that borrowers add to their request in one tap."
        action={
          <Button size="sm" className="gap-2" onClick={() => open(emptyDraft)}>
            <Plus className="h-4 w-4" />
            New kit
          </Button>
        }
      />

      {loadError && <ErrorState description={loadError} onRetry={() => void refresh()} />}
      {loading ? (
        <LoadingState message="Loading kits…" />
      ) : kits.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {kits.map((kit) => (
            <article
              key={kit.id}
              className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-4"
            >
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-foreground">{kit.name}</h2>
                {kit.description && (
                  <p className="text-xs text-muted-foreground">{kit.description}</p>
                )}
                <ul className="mt-2 text-sm text-foreground">
                  {kit.items.map((item) => (
                    <li key={item.equipmentItemId}>
                      {item.quantity} × {item.name}
                      {!item.active && (
                        <span className="text-destructive">
                          {" "}
                          (hidden, so nobody can use this kit)
                        </span>
                      )}
                    </li>
                  ))}
                  {!kit.items.length && (
                    <li className="text-destructive">Its equipment was deleted. Edit this kit.</li>
                  )}
                </ul>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Edit ${kit.name}`}
                  onClick={() =>
                    open({
                      id: kit.id,
                      name: kit.name,
                      description: kit.description,
                      quantities: Object.fromEntries(
                        kit.items.map((item) => [item.equipmentItemId, item.quantity])
                      ),
                    })
                  }
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${kit.name}`}
                  className="text-destructive"
                  onClick={() => setDeleteTarget(kit)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        !loadError && (
          <EmptyState
            icon={Boxes}
            title="No kits yet"
            description="For example a workshop kit: 1 projector, 1 HDMI cable and 1 power strip."
            actionLabel="Create the first kit"
            onAction={() => open(emptyDraft)}
          />
        )
      )}

      <Dialog open={Boolean(draft)} onOpenChange={(isOpen) => !isOpen && !busy && setDraft(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Edit kit" : "New kit"}</DialogTitle>
            <DialogDescription>Borrowers can still change the quantities.</DialogDescription>
          </DialogHeader>
          {draft && (
            <form onSubmit={save} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-sm font-semibold text-foreground">Name</span>
                <Input
                  required
                  maxLength={80}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Workshop kit"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-semibold text-foreground">
                  Short description (optional)
                </span>
                <Input
                  maxLength={200}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  placeholder="Everything for one room"
                />
              </label>
              <div className="space-y-2">
                <p className="text-sm font-semibold text-foreground">Items</p>
                <ul className="divide-y divide-border">
                  {equipment
                    .filter((item) => item.active || draft.quantities[item.id])
                    .map((item) => {
                      const quantity = draft.quantities[item.id] ?? 0;
                      return (
                        <li key={item.id} className="flex items-center justify-between gap-3 py-2">
                          <span className="min-w-0 text-sm text-foreground">{item.name}</span>
                          {quantity ? (
                            <QuantityStepper
                              name={item.name}
                              quantity={quantity}
                              canAddMore
                              onDecrease={() => setQuantity(item.id, quantity - 1)}
                              onIncrease={() => setQuantity(item.id, quantity + 1)}
                              className="w-36 shrink-0"
                            />
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Add ${item.name} to the kit`}
                              onClick={() => setQuantity(item.id, 1)}
                            >
                              Add
                            </Button>
                          )}
                        </li>
                      );
                    })}
                </ul>
              </div>
              {formError && (
                <p role="alert" className="text-sm font-semibold text-destructive">
                  {formError}
                </p>
              )}
              <div className="sticky bottom-0 bg-card py-3">
                <Button type="submit" disabled={busy} className="w-full">
                  {busy ? "Saving…" : "Save kit"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(isOpen) => !isOpen && !busy && setDeleteTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {deleteTarget?.name}?</DialogTitle>
            <DialogDescription>
              Only the kit is removed. Its equipment and past reservations stay as they are.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button variant="destructive" disabled={busy} onClick={remove}>
              {busy ? "Deleting…" : "Delete kit"}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => setDeleteTarget(null)}>
              Keep it
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
