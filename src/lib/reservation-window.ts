import { DateTime } from "luxon";

/** Pickup and return times are always shown and typed in the branch's own time zone. */
export const TZ = "Africa/Tunis";
export const dateInput = (date: DateTime) => date.setZone(TZ).toFormat("yyyy-LL-dd'T'HH:mm");
export const isoFromInput = (value: string) =>
  DateTime.fromFormat(value, "yyyy-LL-dd'T'HH:mm", { zone: TZ }).toUTC().toISO() ?? "";
export const initialStart = () =>
  DateTime.now()
    .setZone(TZ)
    .plus({ days: 1 })
    .set({ hour: 9, minute: 0, second: 0, millisecond: 0 });

export const cataloguePath = (start: string, end: string) =>
  `/api/v1/catalogue?pickupAt=${encodeURIComponent(isoFromInput(start))}&returnAt=${encodeURIComponent(isoFromInput(end))}`;
