import { createContext, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";

const CHECK_EVERY = 20_000;

/** Goes up by one each time something changed on the server for the signed-in person. */
export const LiveContext = createContext(0);

/** Put this in an effect's dependencies to reload its data when something changed. */
export const useLive = () => useContext(LiveContext);

/** One small request for the whole page, only while someone is looking at it. */
export function useLiveChanges(userId: string | undefined) {
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    let known = "";
    const check = async () => {
      if (document.hidden) return;
      try {
        const { version } = await api<{ version: string }>("/api/v1/pulse");
        if (!active) return;
        if (known && version !== known) setChanges((count) => count + 1);
        known = version;
      } catch {
        /* Offline or restarting: the next check catches up. */
      }
    };
    const onVisible = () => void check();
    void check();
    const timer = window.setInterval(() => void check(), CHECK_EVERY);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId]);
  return changes;
}
