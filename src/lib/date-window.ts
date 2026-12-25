import { DateTime } from "luxon";

export const TUNIS = "Africa/Tunis";
/** How a chosen date and time is kept in the page: Tunis time, without a zone. */
export const DATE_INPUT = "yyyy-LL-dd'T'HH:mm";
export const parseDateInput = (value: string) =>
  DateTime.fromFormat(value, DATE_INPUT, { zone: TUNIS });

/** The first minute the date picker offers after `time`. */
export function firstChoiceAfter(time: DateTime) {
  return time.setZone(TUNIS).startOf("minute").plus({ minutes: 1 });
}

export function dateWindowError(start: string, end: string) {
  const from = parseDateInput(start);
  const to = parseDateInput(end);
  if (!from.isValid || !to.isValid) return "Choose a pickup and a return time.";
  if (from.toMillis() < Date.now()) return "The pickup time has passed. Choose a later one.";
  if (to <= from) return "The return must be after the pickup.";
  return "";
}
