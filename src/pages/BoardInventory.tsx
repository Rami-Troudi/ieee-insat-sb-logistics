import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MoreHorizontal, Package, Plus, QrCode, Settings2, Trash2 } from "lucide-react";

import { SearchInput } from "@/components/shared/SearchInput";
import { ErrorState } from "@/components/shared/FeedbackStates";
import { LoadingState } from "@/components/shared/LoadingState";
import {
  AssetQrStickerModal,
  type AssetStickerData,
} from "@/components/equipment/AssetQrStickerModal";
import { PageHeading } from "@/components/shared/PageHeading";
import { AssetDamage } from "@/components/AssetDamage";
import { type Notify } from "@/lib/notice";
import { api, post, patch, remembered } from "@/lib/api";
import { titleCase } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { type InventoryItem } from "@/app/types";

async function exportQrLabels(
  name: string,
  assets: Array<
    Pick<InventoryItem["assets"][number], "assetCode" | "qrUrl" | "serialNumber" | "state">
  >
) {
  const preview = window.open("", "_blank");
  if (!preview) throw new Error("Allow popups for this site to export QR labels.");
  try {
    const module = await import("@/components/equipment/exportQrLabels");
    module.exportQrLabels(name, assets, preview);
  } catch (error) {
    preview.close();
    throw error;
  }
}

export default function BoardInventory({ setNotice }: { setNotice: Notify }) {
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [inventory, setInventory] = useState<InventoryItem[]>(
    () => remembered("/api/v1/board/inventory") ?? []
  );
  const [loading, setLoading] = useState(!remembered("/api/v1/board/inventory"));
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [assetCodes, setAssetCodes] = useState<Record<string, string>>({});
  const [open, setOpen] = useState("");
  const [search, setSearch] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedSticker, setSelectedSticker] = useState<AssetStickerData | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{
    type: "equipment" | "asset";
    id: string;
    name: string;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const refresh = useCallback(
    () =>
      api<InventoryItem[]>("/api/v1/board/inventory")
        .then((data) => {
          setInventory(data);
          setLoadError("");
        })
        .catch((error: Error) => setLoadError(error.message))
        .finally(() => setLoading(false)),
    []
  );

  useEffect(() => {
    void refresh();
  }, [refresh, retry]);

  const createEquipment = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const item = await api<InventoryItem>(
        "/api/v1/board/equipment",
        post({ name, category, description })
      );
      setName("");
      setCategory("");
      setDescription("");
      setShowAddModal(false);
      setNotice("Equipment type added to inventory.");
      setOpen(item.id);
      refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not add equipment.", "error");
    }
  };

  const addAsset = async (event: FormEvent, item: InventoryItem) => {
    event.preventDefault();
    const assetCode = assetCodes[item.id]?.trim();
    if (!assetCode) return;
    try {
      await api(`/api/v1/board/equipment/${item.id}/assets`, post({ assetCode }));
      setAssetCodes({ ...assetCodes, [item.id]: "" });
      setNotice(`Asset label ${assetCode} created.`);
      refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not add asset.", "error");
    }
  };

  const toggleEquipment = async (item: InventoryItem) => {
    try {
      await api(`/api/v1/board/equipment/${item.id}`, patch({ active: !item.active }));
      setNotice(item.active ? "Equipment hidden from new reservations." : "Equipment reactivated.");
      refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update equipment.", "error");
    }
  };

  const setAssetState = async (assetId: string, state: string) => {
    try {
      await api(`/api/v1/board/assets/${assetId}`, patch({ state }));
      setNotice(`Asset status updated to ${titleCase(state)}.`);
      refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update asset state.", "error");
    }
  };

  const filtered = inventory.filter(
    (item) =>
      item.name.toLowerCase().includes(search.toLowerCase()) ||
      item.category.toLowerCase().includes(search.toLowerCase())
  );

  const exportItem = async (item: InventoryItem) => {
    try {
      await exportQrLabels(item.name, item.assets);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not export labels.", "error");
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
      {loadError && <ErrorState description={loadError} onRetry={() => setRetry((r) => r + 1)} />}
      <PageHeading
        eyebrow="BOARD · INVENTORY"
        title="Equipment Inventory"
        description="Manage equipment types, individually tracked physical assets, and printable QR labels."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={loading || inventory.length === 0}
              onClick={async () => {
                try {
                  const allAssets = inventory.flatMap((i) =>
                    i.assets.map((a) => ({
                      assetCode: a.assetCode,
                      qrUrl: a.qrUrl,
                      serialNumber: a.serialNumber,
                      state: a.state,
                    }))
                  );
                  await exportQrLabels("Equipment", allAssets);
                } catch (e) {
                  setNotice(e instanceof Error ? e.message : "Failed to export QR codes.", "error");
                }
              }}
              className="gap-2"
            >
              <QrCode className="w-4 h-4" />
              <span>Export all QR codes</span>
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={() => setShowAddModal(true)}
              className="gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Add Equipment</span>
            </Button>
          </div>
        }
      />

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Badge variant="outline" className="px-3 py-1 text-xs font-semibold gap-1.5">
            <Package className="w-3.5 h-3.5 text-primary" />
            <span>{inventory.length} Types</span>
          </Badge>
          <Badge variant="outline" className="px-3 py-1 text-xs font-semibold gap-1.5">
            <QrCode className="w-3.5 h-3.5 text-primary" />
            <span>{inventory.reduce((s, i) => s + i.assets.length, 0)} Tracked Assets</span>
          </Badge>
        </div>

        <div className="w-full sm:w-72">
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={() => setSearch("")}
            placeholder="Search inventory..."
          />
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading inventory items…" />
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="rounded-xl border border-border bg-card p-4 sm:p-5 shadow-xs space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-lg bg-surface-subtle p-1 flex items-center justify-center border border-border overflow-hidden shrink-0">
                    <img
                      src={item.imageUrl || "/equipment/fallback.svg"}
                      alt=""
                      className="w-full h-full object-contain"
                      onError={(e) => {
                        e.currentTarget.src = "/equipment/fallback.svg";
                      }}
                    />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-bold text-sm text-foreground">{item.name}</h2>
                      <Badge variant="secondary" className="text-xs">
                        {item.category}
                      </Badge>
                      {item.assets.some((asset) => asset.damage) && (
                        <Badge
                          variant="outline"
                          className="border-[var(--warning-border)] bg-[var(--warning-bg)] text-xs text-[var(--warning-text)]"
                        >
                          {item.assets.filter((asset) => asset.damage).length} damaged
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">{item.description}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 self-end sm:self-center">
                  <div className="text-right mr-2">
                    <div className="text-xs font-bold text-foreground">
                      {item.assets.filter((a) => a.state === "AVAILABLE").length} /{" "}
                      {item.assets.length}
                    </div>
                    <div className="text-xs text-muted-foreground">Available</div>
                  </div>
                  <div className="hidden lg:flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!item.assets.length}
                      onClick={() => void exportItem(item)}
                    >
                      Export {item.name} QR codes
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => toggleEquipment(item)}
                      className="text-xs"
                    >
                      {item.active ? "Disable" : "Reactivate"}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setDeleteConfirm({ type: "equipment", id: item.id, name: item.name })
                      }
                      className="text-xs text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1"
                      title="Permanently delete this equipment type"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </Button>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        className="lg:hidden"
                        aria-label={`More actions for ${item.name}`}
                      >
                        <MoreHorizontal className="h-5 w-5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        className="min-h-11"
                        disabled={!item.assets.length}
                        onSelect={() => void exportItem(item)}
                      >
                        Export QR codes
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="min-h-11"
                        onSelect={() => void toggleEquipment(item)}
                      >
                        {item.active ? "Disable" : "Reactivate"}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="min-h-11 text-destructive focus:text-destructive"
                        onSelect={() =>
                          setDeleteConfirm({ type: "equipment", id: item.id, name: item.name })
                        }
                      >
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => setOpen(open === item.id ? "" : item.id)}
                    className="text-xs gap-1.5"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>Assets ({item.assets.length})</span>
                  </Button>
                </div>
              </div>

              {open === item.id && (
                <div className="pt-3 border-t border-border/60 space-y-3 animate-in fade-in duration-150">
                  <form onSubmit={(e) => addAsset(e, item)} className="flex items-center gap-2">
                    <Input
                      placeholder="New Asset Code (e.g. PRJ-004)"
                      value={assetCodes[item.id] ?? ""}
                      onChange={(e) => setAssetCodes({ ...assetCodes, [item.id]: e.target.value })}
                      className="text-xs font-mono max-w-xs"
                    />
                    <Button type="submit" variant="default" size="sm" className="text-xs">
                      <Plus className="w-3.5 h-3.5 mr-1" /> Add Asset
                    </Button>
                  </form>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {item.assets.map((asset) => (
                      <div
                        key={asset.id}
                        className="space-y-2 rounded-lg border border-border bg-surface-subtle p-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2 font-mono text-sm font-bold text-foreground">
                          <QrCode className="w-4 h-4 text-primary shrink-0" />
                          <span className="min-w-0 break-all">{asset.assetCode}</span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setSelectedSticker({
                                id: asset.id,
                                assetCode: asset.assetCode,
                                equipmentName: item.name,
                                category: item.category,
                                serialNumber: asset.serialNumber,
                                qrUrl: asset.qrUrl,
                              })
                            }
                            className="text-xs h-7 px-2 font-semibold text-primary border-primary/30 hover:bg-primary/5 gap-1"
                            title="View and print printable QR sticker label"
                          >
                            <QrCode className="w-3 h-3 max-sm:hidden" />
                            <span>Sticker</span>
                          </Button>

                          <select
                            value={asset.state}
                            onChange={(e) => setAssetState(asset.id, e.target.value)}
                            aria-label={`Status of ${asset.assetCode}`}
                            className="min-h-11 min-w-0 flex-1 rounded-md border border-input bg-card px-2 text-xs font-semibold sm:min-h-9"
                          >
                            <option value="AVAILABLE">Available</option>
                            <option value="OUT_OF_SERVICE">Out of Service</option>
                            <option value="RETIRED">Retired</option>
                            {["BORROWED", "RESERVED"].includes(asset.state) && (
                              <option value={asset.state} disabled>
                                {titleCase(asset.state)}
                              </option>
                            )}
                          </select>

                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setDeleteConfirm({
                                type: "asset",
                                id: asset.id,
                                name: asset.assetCode,
                              })
                            }
                            className="text-xs h-7 min-w-11 sm:min-w-0 px-2 text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1"
                            aria-label={`Delete ${asset.assetCode}`}
                            title="Permanently delete this asset"
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                        {asset.damage && (
                          <AssetDamage
                            assetCode={asset.assetCode}
                            damage={asset.damage}
                            onRepaired={() => void setAssetState(asset.id, "AVAILABLE")}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {/* Add Equipment Modal */}
      <Dialog open={showAddModal} onOpenChange={setShowAddModal}>
        <DialogContent className="max-w-md p-6 bg-card border-border sm:rounded-2xl">
          <DialogHeader>
            <DialogTitle>Add Equipment Type</DialogTitle>
            <DialogDescription>
              Define a new category of equipment in the catalogue.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={createEquipment} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label htmlFor="new-item-name" className="text-xs font-semibold text-foreground">
                Name
              </label>
              <Input
                id="new-item-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. HDMI Cable 5m"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="new-item-category" className="text-xs font-semibold text-foreground">
                Category
              </label>
              <Input
                id="new-item-category"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g. Cables & Adapters"
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="new-item-description"
                className="text-xs font-semibold text-foreground"
              >
                Description
              </label>
              <Input
                id="new-item-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Specifications, details, requirements..."
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowAddModal(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="default">
                Create Equipment
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Asset Printable QR Sticker Modal */}
      <AssetQrStickerModal
        asset={selectedSticker}
        isOpen={Boolean(selectedSticker)}
        onClose={() => setSelectedSticker(null)}
      />

      {/* Delete Confirmation Modal */}
      <Dialog
        open={Boolean(deleteConfirm)}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) setDeleteConfirm(null);
        }}
      >
        <DialogContent className="max-w-md p-6 bg-card border-border sm:rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 className="w-5 h-5" />
              <span>
                Delete {deleteConfirm?.type === "equipment" ? "Equipment" : "Tracked Asset"}?
              </span>
            </DialogTitle>
            <DialogDescription>
              {deleteConfirm?.type === "equipment"
                ? `Are you sure you want to permanently delete "${deleteConfirm?.name}" and all its physical assets? This cannot be undone.`
                : `Are you sure you want to permanently delete asset "${deleteConfirm?.name}"? This cannot be undone.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteConfirm(null)}
              disabled={deleteBusy}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleteBusy}
              onClick={async () => {
                if (!deleteConfirm) return;
                setDeleteBusy(true);
                try {
                  if (deleteConfirm.type === "equipment") {
                    await api(`/api/v1/board/equipment/${deleteConfirm.id}`, { method: "DELETE" });
                    setNotice(`Equipment "${deleteConfirm.name}" permanently deleted.`);
                  } else {
                    await api(`/api/v1/board/assets/${deleteConfirm.id}`, { method: "DELETE" });
                    setNotice(`Asset "${deleteConfirm.name}" permanently deleted.`);
                  }
                  setDeleteConfirm(null);
                  refresh();
                } catch (err) {
                  setNotice(err instanceof Error ? err.message : "Deletion failed.", "error");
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
