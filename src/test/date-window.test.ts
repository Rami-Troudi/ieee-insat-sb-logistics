import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { DATE_INPUT, firstChoiceAfter } from "../lib/date-window";

const first = (time: string) =>
  firstChoiceAfter(DateTime.fromISO(time, { zone: "utc" })).toFormat(DATE_INPUT);

describe("the first time the date picker offers", () => {
  it("is the next minute, in Tunis time", () => {
    expect(first("2026-12-25T09:14:59Z")).toBe("2026-12-25T10:15");
  });
  it("is never the same time, so a return is always after its pickup", () => {
    expect(first("2026-12-25T09:00:00Z")).toBe("2026-12-25T10:01");
  });
  it("moves to the next day just before midnight", () => {
    expect(first("2026-12-31T22:59:00Z")).toBe("2027-01-01T00:00");
  });
});
