import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const SITE = "IEEE INSAT SB Logistics";
const TITLES: Record<string, string> = {
  "/app": "Equipment",
  "/app/equipment": "Equipment",
  "/app/selection": "Selected items",
  "/app/reservations": "My reservations",
  "/board": "Dashboard",
  "/board/reservations": "Reservation requests",
  "/board/calendar": "Calendar",
  "/board/inventory": "Inventory",
  "/board/kits": "Kits",
  "/board/scan": "Scan",
  "/board/chapters": "Chapters",
  "/board/statistics": "Statistics",
  "/board/accounts": "Accounts",
  "/board/audit": "Activity log",
};
const positions = new Map<string, number>();

/**
 * What a browser does between ordinary pages: a new page opens at its top, Back returns to the
 * same place in the list, the tab gets the page's title and the keyboard starts in the content.
 */
export function usePageChange(content: React.RefObject<HTMLElement | null>) {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const current = useRef(key);
  const opened = useRef("");

  useEffect(() => {
    window.history.scrollRestoration = "manual";
    const remember = () => positions.set(current.current, window.scrollY);
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, []);

  // Before the browser paints, so the position is read before the shorter page can overwrite it.
  useLayoutEffect(() => {
    current.current = key;
    document.title = TITLES[pathname] ? `${TITLES[pathname]} · ${SITE}` : SITE;
    if (opened.current && opened.current !== pathname)
      content.current?.focus({ preventScroll: true });
    opened.current = pathname;

    const target = type === "POP" ? (positions.get(key) ?? 0) : 0;
    window.scrollTo(0, target);
    if (!target) return;
    // The list is still loading: go there again each time the page grows, for as long as the
    // person has not started to scroll or tap.
    const grown = new ResizeObserver(() => window.scrollTo(0, target));
    grown.observe(document.body);
    const stop = () => grown.disconnect();
    const timer = window.setTimeout(stop, 10_000);
    const takeover = ["wheel", "touchstart", "pointerdown", "keydown"];
    takeover.forEach((name) => window.addEventListener(name, stop, { passive: true }));
    return () => {
      stop();
      window.clearTimeout(timer);
      takeover.forEach((name) => window.removeEventListener(name, stop));
    };
  }, [key, pathname, type, content]);
}

/**
 * A choice kept in the page's address, so Back, a reload or a shared link brings it back. It is
 * written past the router: typing in a search box should not count as going to another page.
 */
export function useUrlState<T extends string>(name: string, fallback: T, allowed?: readonly T[]) {
  const { key } = useLocation();
  const read = () => {
    const saved = new URLSearchParams(window.location.search).get(name) as T | null;
    return saved !== null && (!allowed || allowed.includes(saved)) ? saved : fallback;
  };
  const [value, setValue] = useState<T>(read);
  // The same page opened again, for example from the navigation bar.
  useEffect(() => {
    setValue(read());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the address changes
  }, [key]);
  const change = useCallback(
    (next: T) => {
      setValue(next);
      const url = new URL(window.location.href);
      if (next === fallback) url.searchParams.delete(name);
      else url.searchParams.set(name, next);
      try {
        window.history.replaceState(window.history.state, "", url);
      } catch {
        /* Safari refuses very frequent changes. The choice itself still applies. */
      }
    },
    [name, fallback]
  );
  return [value, change] as const;
}
