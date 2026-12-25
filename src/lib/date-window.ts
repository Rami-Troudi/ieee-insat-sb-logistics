import { DateTime } from "luxon";

export const TUNIS = "Africa/Tunis";
/** How a chosen date and time is kept in the page: Tunis time, without a zone. */
export const DATE_INPUT = "yyyy-LL-dd'T'HH:mm";
export const parseDateInput = (value: string) =>
  DateTime.fromFormat(value, DATE_INPUT, { zone: TUNIS });

/** The date picker offers quarter hours; this is the first one after `time`. */
export function firstChoiceAfter(time: DateTime) {
  const quarter = 15 * 60_000;
  return DateTime.fromMillis((Math.floor(time.toMillis() / quarter) + 1) * quarter, {
    zone: TUNIS,
  });
}

export function dateWindowError(start: string, end: string) {
  const from = parseDateInput(start);
  const to = parseDateInput(end);
  if (!from.isValid || !to.isValid) return "Choose a pickup and a return time.";
  if (from.toMillis() < Date.now()) return "The pickup time has passed. Choose a later one.";
  if (to <= from) return "The return must be after the pickup.";
  return "";
}
