import { lazy, type ComponentType } from "react";

const KEY = "sb-reloaded-at";

/** Once a minute at most, so a real fault cannot loop. Never offline: that would lose the page. */
function mayReload() {
  if (!navigator.onLine) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

/**
 * A page that is downloaded when it is opened. After a new version is put online, a tab left open
 * asks for files that no longer exist: loading the site again gets the new ones.
 */
export const lazyPage = <Props>(load: () => Promise<{ default: ComponentType<Props> }>) =>
  lazy(() =>
    load().catch((error: unknown) => {
      if (!mayReload()) throw error;
      window.location.reload();
      return new Promise<never>(() => {});
    })
  );
