import { useState } from "react";
import { Camera, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reducePhoto } from "@/lib/photo";
import { cn } from "@/lib/utils";

export type Damage = { assetIds: string[]; note: string; photo?: string };

/** Which units came back damaged, what is wrong, and optionally a photo. */
export function DamageForm({
  units,
  value,
  onChange,
  onCancel,
  disabled,
}: {
  units: Array<{ id: string; label: string }>;
  value: Damage;
  onChange: (damage: Damage) => void;
  onCancel: () => void;
  disabled: boolean;
}) {
  const [photoError, setPhotoError] = useState("");
  const toggle = (id: string) =>
    onChange({
      ...value,
      assetIds: value.assetIds.includes(id)
        ? value.assetIds.filter((other) => other !== id)
        : [...value.assetIds, id],
    });

  const addPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError("");
    try {
      onChange({ ...value, photo: await reducePhoto(file) });
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : "This photo cannot be used.");
    }
  };

  return (
    <fieldset
      disabled={disabled}
      aria-label="Damage"
      className="space-y-3 rounded-xl border border-[var(--warning-border)] p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">What is damaged?</p>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {units.map((unit) => {
          const selected = value.assetIds.includes(unit.id);
          return (
            <button
              key={unit.id}
              type="button"
              aria-pressed={selected}
              onClick={() => toggle(unit.id)}
              className={cn(
                "min-h-11 rounded-full border px-4 text-sm font-semibold",
                selected
                  ? "border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning-text)]"
                  : "border-border bg-card text-foreground"
              )}
            >
              {unit.label}
            </button>
          );
        })}
      </div>
      <label className="block space-y-1">
        <span className="block text-sm font-semibold text-foreground">What is wrong?</span>
        <textarea
          value={value.note}
          maxLength={500}
          rows={2}
          onChange={(e) => onChange({ ...value, note: e.target.value })}
          placeholder="e.g. The plug is bent"
          className="w-full resize-none rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
        />
      </label>
      {value.photo ? (
        <div className="relative w-fit">
          <img
            src={`data:image/jpeg;base64,${value.photo}`}
            alt="Damage"
            className="max-h-40 rounded-lg border border-border"
          />
          <button
            type="button"
            aria-label="Remove photo"
            onClick={() => onChange({ ...value, photo: undefined })}
            className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <label className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground focus-within:ring-2 focus-within:ring-primary hover:bg-muted">
          <Camera className="h-4 w-4" />
          Add a photo (optional)
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              void addPhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {photoError && (
        <p role="alert" className="text-sm text-destructive">
          {photoError}
        </p>
      )}
    </fieldset>
  );
}
