import { describe, expect, it } from "vitest";
import { timeLeft } from "../lib/time-left";
import { isPhoneNumber, type ReservationDTO } from "../shared/contracts";

const now = Date.parse("2026-12-25T09:00:00Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const left = (derivedStatus: ReservationDTO["derivedStatus"], pickup: number, back: number) =>
  timeLeft(
    {
      derivedStatus,
      pickupAt: new Date(now + pickup).toISOString(),
      returnAt: new Date(now + back).toISOString(),
    },
    now
  );

describe("time left on a reservation", () => {
  it("counts down to the pickup, then to the end of the pickup window", () => {
    expect(left("PENDING", 3 * DAY, 4 * DAY)).toEqual({ text: "Pickup in 3 days", tone: "calm" });
    expect(left("APPROVED", 25 * MINUTE, DAY)).toEqual({ text: "Pickup in 25 min", tone: "soon" });
    expect(left("APPROVED", -8 * MINUTE, DAY)).toEqual({
      text: "22 min left to collect",
      tone: "soon",
    });
    expect(left("APPROVED", -31 * MINUTE, DAY)).toBeNull();
  });

  it("counts down to the return, then says how late the loan is", () => {
    expect(left("BORROWED", -DAY, 200 * MINUTE)).toEqual({ text: "3 h 20 min left", tone: "calm" });
    expect(left("PARTIALLY_RETURNED", -DAY, 10 * MINUTE)?.tone).toBe("soon");
    expect(left("OVERDUE", -DAY, -120 * MINUTE)).toEqual({ text: "Late by 2 h", tone: "late" });
    expect(left("OVERDUE", -9 * DAY, -DAY)?.text).toBe("Late by 1 day");
  });

  it("says nothing once a reservation is finished", () => {
    for (const status of ["RETURNED", "DECLINED", "CANCELLED"] as const)
      expect(left(status, DAY, 2 * DAY)).toBeNull();
  });
});

describe("phone numbers", () => {
  it("accepts the usual ways of writing one", () => {
    for (const phone of ["98 765 432", "+216 98-765-432", "(+33) 6.12.34.56.78"])
      expect(isPhoneNumber(phone)).toBe(true);
    for (const phone of ["", "call me", "1234567", "98 765 432 ask Ali", "1".repeat(16)])
      expect(isPhoneNumber(phone)).toBe(false);
  });
});
