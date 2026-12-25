import { DateTime } from "luxon";
const TZ = "Africa/Tunis";
export const fmtDay = (iso: string) => DateTime.fromISO(iso).setZone(TZ).toFormat("ccc, d LLL");
export const fmtTime = (iso: string) => DateTime.fromISO(iso).setZone(TZ).toFormat("HH:mm");
export const fmtWindow = (start: string, end: string) =>
  `${fmtDay(start)} · ${fmtTime(start)}–${DateTime.fromISO(start).setZone(TZ).toISODate() === DateTime.fromISO(end).setZone(TZ).toISODate() ? "" : fmtDay(end) + " · "}${fmtTime(end)}`;
export function titleCase(value: string) {
  return value.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}
