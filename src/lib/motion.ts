import { useSyncExternalStore, type CSSProperties } from "react";

const query = () => window.matchMedia("(prefers-reduced-motion: reduce)");

/** True when the person asked their phone or computer for less movement. */
export const prefersReducedMotion = () => query().matches;

export function useReducedMotion() {
  return useSyncExternalStore((onChange) => {
    const media = query();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, prefersReducedMotion);
}

/** The place of a `.reveal` or `.grow-x` element in its list, so they appear one after the other. */
export const order = (index: number) => ({ "--i": index }) as CSSProperties;

/** Sends a copy of the item's picture into the selection icon, so it is clear where it went. */
export function flyToSelection(picture: HTMLElement | null) {
  if (!picture || prefersReducedMotion()) return;
  // The last visible icon: in the bottom bar on phones, in the top bar on larger screens.
  const target = [...document.querySelectorAll<HTMLElement>("[data-selection-icon]")]
    .filter((element) => element.getClientRects().length)
    .pop();
  if (!target) return;
  const from = picture.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  const copy = picture.cloneNode() as HTMLElement;
  copy.removeAttribute("class");
  copy.setAttribute("aria-hidden", "true");
  Object.assign(copy.style, {
    position: "fixed",
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    objectFit: "cover",
    borderRadius: "14px",
    zIndex: "70",
    pointerEvents: "none",
  });
  document.body.append(copy);
  const x = to.left + to.width / 2 - (from.left + from.width / 2);
  const y = to.top + to.height / 2 - (from.top + from.height / 2);
  const scale = 18 / from.width;
  copy
    .animate(
      [
        { transform: "none", opacity: 0.95 },
        {
          transform: `translate(${x * 0.45}px, ${y * 0.45 - 48}px) scale(${(1 + scale) / 2.4})`,
          opacity: 0.95,
          offset: 0.5,
        },
        { transform: `translate(${x}px, ${y}px) scale(${scale})`, opacity: 0.3 },
      ],
      { duration: 620, easing: "cubic-bezier(0.4, 0, 0.3, 1)" }
    )
    .finished.catch(() => undefined)
    .finally(() => copy.remove());
}
