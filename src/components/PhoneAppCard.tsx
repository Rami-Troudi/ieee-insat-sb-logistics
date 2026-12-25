import { useState } from "react";
import { BellRing, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePhoneApp } from "@/lib/phone-app";

const DISMISSED = "sb-phone-app-dismissed";

/** Offers notifications and installation, once. The bell menu keeps the switch afterwards. */
export function PhoneAppCard({ benefit }: { benefit: string }) {
  const { canInstall, install, push, turnOn, needsHomeScreen } = usePhoneApp();
  const [hidden, setHidden] = useState(() => {
    try {
      return Boolean(localStorage.getItem(DISMISSED));
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canTurnOn = push === "off" && !needsHomeScreen;

  if (hidden || !(canTurnOn || canInstall || needsHomeScreen)) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISSED, "1");
    } catch {
      /* It will be offered again next time. */
    }
  };
  const enable = async () => {
    setBusy(true);
    setError("");
    try {
      await turnOn();
    } catch {
      setError("Notifications could not be turned on. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Phone app"
      className="relative flex gap-3 rounded-xl border border-primary/40 bg-card p-4 pr-12"
    >
      <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            {canTurnOn ? "Notifications on this phone" : "Keep this on your phone"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {needsHomeScreen
              ? "Tap Share, then “Add to Home Screen”. Open the app from there to receive notifications."
              : benefit}
          </p>
        </div>
        {(canTurnOn || canInstall) && (
          <div className="flex flex-wrap gap-2">
            {canTurnOn && (
              <Button size="sm" disabled={busy} onClick={enable}>
                {busy ? "Turning on…" : "Turn on notifications"}
              </Button>
            )}
            {canInstall && (
              <Button size="sm" variant="outline" onClick={() => void install()}>
                Install the app
              </Button>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        aria-label="Not now"
        onClick={dismiss}
        className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
      >
        <X className="h-4 w-4" />
      </button>
    </section>
  );
}

/** The on/off switch inside the notifications inbox. */
export function PhoneNotificationSwitch() {
  const { push, turnOn, turnOff, needsHomeScreen } = usePhoneApp();
  const [busy, setBusy] = useState(false);
  if (push === "unavailable" || needsHomeScreen) return null;
  if (push === "blocked")
    return (
      <p className="border-b border-border px-4 py-3 text-xs text-muted-foreground">
        Phone notifications are blocked. Allow them for this site in your browser settings.
      </p>
    );
  const on = push === "on";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void (on ? turnOff() : turnOn()).catch(() => undefined).finally(() => setBusy(false));
      }}
      className="flex min-h-11 w-full items-center justify-between gap-3 border-b border-border px-4 text-sm font-medium text-foreground hover:bg-surface-subtle"
    >
      Notifications on this phone
      <span className={on ? "font-semibold text-primary" : "text-muted-foreground"}>
        {busy ? "…" : on ? "On" : "Off"}
      </span>
    </button>
  );
}
