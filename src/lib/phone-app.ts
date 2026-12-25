import { useCallback, useEffect, useState } from "react";
import { api, post } from "@/lib/api";

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
export type PushState = "unavailable" | "off" | "on" | "blocked";

let installPrompt: InstallPrompt | null = null;
let pushState: PushState = "unavailable";
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
/** The card and the switch in the bell menu always show the same state. */
const setPushState = (state: PushState) => {
  pushState = state;
  changed();
};

/** Called once at startup: the browser offers installation only shortly after loading. */
export function registerPhoneApp() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event as InstallPrompt;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    changed();
  });
  navigator.serviceWorker.register("/sw.js").catch(() => {
    /* The site works the same without it. */
  });
}

const pushSupported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
/** iPhones allow notifications only for apps opened from the Home Screen. */
const needsHomeScreen = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) &&
  !window.matchMedia("(display-mode: standalone)").matches;

async function currentSubscription() {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function keyBytes(base64Url: string) {
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/** Before signing out, so the next person on this phone never sees these messages. */
export async function forgetThisPhone() {
  try {
    const subscription = await currentSubscription();
    if (!subscription) return;
    const { endpoint } = subscription;
    await subscription.unsubscribe();
    await api("/api/v1/push/subscription", { ...post({ endpoint }), method: "DELETE" });
  } catch {
    /* Unsubscribing in the browser is enough: the server drops dead phones itself. */
  }
}

export function usePhoneApp() {
  const [canInstall, setCanInstall] = useState(Boolean(installPrompt));
  const [push, setPush] = useState<PushState>(pushState);
  const [publicKey, setPublicKey] = useState<string | null>(null);

  useEffect(() => {
    const update = () => {
      setCanInstall(Boolean(installPrompt));
      setPush(pushState);
    };
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const { publicKey: key } = await api<{ publicKey: string | null }>("/api/v1/push/key");
      if (!active || !key) return;
      setPublicKey(key);
      if (!pushSupported()) return;
      if (Notification.permission === "denied") return setPushState("blocked");
      const subscription = await currentSubscription();
      setPushState(subscription ? "on" : "off");
    };
    load().catch(() => {
      /* The option stays hidden; the inbox still works. */
    });
    return () => {
      active = false;
    };
  }, []);

  const install = useCallback(async () => {
    const prompt = installPrompt;
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice;
    installPrompt = null;
    changed();
  }, []);

  const turnOn = useCallback(async () => {
    if (!publicKey) return;
    if ((await Notification.requestPermission()) !== "granted") {
      setPushState(Notification.permission === "denied" ? "blocked" : "off");
      return;
    }
    // Without a registration "ready" would never answer.
    if (!(await navigator.serviceWorker.getRegistration())) throw new Error("No service worker.");
    const registration = await navigator.serviceWorker.ready;
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    });
    try {
      await api("/api/v1/push/subscription", post(subscription.toJSON()));
    } catch (error) {
      await subscription.unsubscribe();
      throw error;
    }
    setPushState("on");
  }, [publicKey]);

  const turnOff = useCallback(async () => {
    await forgetThisPhone();
    setPushState("off");
  }, []);

  return {
    canInstall,
    install,
    push,
    turnOn,
    turnOff,
    needsHomeScreen: Boolean(publicKey) && needsHomeScreen(),
  };
}
