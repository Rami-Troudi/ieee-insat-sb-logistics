import { PICKUP_GRACE_MS, type ReservationDTO } from "@/shared/contracts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "35 min", "3 h 20 min", "2 days": short, and never more exact than it needs to be. */
function span(ms: number) {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 60) return `${minutes} min`;
  if (ms < DAY) {
    const rest = minutes % 60;
    return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
  }
  const days = Math.round(ms / DAY);
  return days === 1 ? "1 day" : `${days} days`;
}

/** What the clock says about a reservation right now, or null when time no longer matters. */
export function timeLeft(
  {
    derivedStatus,
    pickupAt,
    returnAt,
  }: Pick<ReservationDTO, "derivedStatus" | "pickupAt" | "returnAt">,
  now = Date.now()
): { text: string; tone: "calm" | "soon" | "late" } | null {
  const toPickup = Date.parse(pickupAt) - now;
  const toReturn = Date.parse(returnAt) - now;
  switch (derivedStatus) {
    case "PENDING":
    case "APPROVED":
      if (toPickup > 0)
        return { text: `Pickup in ${span(toPickup)}`, tone: toPickup < HOUR ? "soon" : "calm" };
      return toPickup + PICKUP_GRACE_MS > 0
        ? { text: `${span(toPickup + PICKUP_GRACE_MS)} left to collect`, tone: "soon" }
        : null;
    case "BORROWED":
    case "PARTIALLY_RETURNED":
    case "OVERDUE":
      return toReturn > 0
        ? { text: `${span(toReturn)} left`, tone: toReturn < HOUR ? "soon" : "calm" }
        : { text: `Late by ${span(-toReturn)}`, tone: "late" };
    default:
      return null;
  }
}
