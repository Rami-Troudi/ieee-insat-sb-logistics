export interface ExtensionDTO {
  status: "PENDING" | "APPROVED" | "DECLINED";
  returnAt: string;
  reason: string | null;
}

/** Sent to the Board only. */
export interface BorrowerHistory {
  loans: number;
  late: number;
  damaged: number;
}

export interface DamageDTO {
  id: string;
  note: string;
  hasPhoto: boolean;
  reportedAt: string;
  borrowerName: string;
}

export interface KitDTO {
  id: string;
  name: string;
  description: string;
  items: Array<{ equipmentItemId: string; name: string; quantity: number }>;
  available: boolean;
}

export interface StatisticsDTO {
  days: number;
  requests: number;
  declined: number;
  loans: number;
  lateLoans: number;
  damaged: number;
  /** Median time the Board took to answer, or null without any answer. */
  answerMinutes: number | null;
  equipment: Array<{
    id: string;
    name: string;
    units: number;
    loans: number;
    /** Share of the period (0 to 1) during which every unit was out. */
    nothingLeft: number;
  }>;
}

export interface ReservationDTO {
  id: string;
  requestedBy: { id: string; name: string; email: string };
  borrower: { type: "PERSON" | "CHAPTER"; id: string; name: string };
  items: Array<{
    lineId: string;
    equipmentItemId: string;
    name: string;
    quantity: number;
    assignedAssets?: Array<{ id: string; assetCode: string; state: string }>;
  }>;
  pickupAt: string;
  returnAt: string;
  note: string | null;
  declineReason: string | null;
  extension: ExtensionDTO | null;
  borrowerHistory?: BorrowerHistory;
  status: "PENDING" | "APPROVED" | "COMPLETED" | "DECLINED" | "CANCELLED";
  derivedStatus:
    | "PENDING"
    | "APPROVED"
    | "BORROWED"
    | "PARTIALLY_RETURNED"
    | "RETURNED"
    | "OVERDUE"
    | "DECLINED"
    | "CANCELLED";
  collectedCount: number;
  returnedCount: number;
  totalQuantity: number;
  createdAt: string;
}

/** An approved reservation is cancelled when nothing is collected this long after its pickup time. */
export const PICKUP_GRACE_MS = 30 * 60_000;

/** The Board calls this number about late or damaged equipment, so it must look dialable. */
export function isPhoneNumber(value: string) {
  const digits = value.replace(/\D/g, "").length;
  return /^[+\d\s().-]+$/.test(value) && digits >= 8 && digits <= 15;
}

export const PAGE_SIZE = 100;
export function pagination(offset = 0, limit = PAGE_SIZE) {
  return {
    offset: Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0,
    limit: Number.isFinite(limit) ? Math.min(PAGE_SIZE, Math.max(1, Math.floor(limit))) : PAGE_SIZE,
  };
}

/**
 * Why a staff password would be guessed, or null when it is fine. People here would try the name of
 * the branch and a year first, so those parts do not count towards the length.
 */
export function passwordProblem(password: string, owner: { name?: string; email?: string } = {}) {
  if (password.length < 12 || password.length > 128)
    return "Choose a password between 12 and 128 characters.";
  const personal = `${owner.name ?? ""} ${owner.email?.split("@")[0] ?? ""}`
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((part) => part.length > 2);
  const rest = [
    ...personal,
    ..."ieee insat password motdepasse logistics logistique equipment student branch board admin tunis azerty qwerty".split(
      " "
    ),
  ].reduce((text, word) => text.replaceAll(word, ""), password.toLowerCase());
  const kept = rest.replace(/(19|20)\d\d|0?123456789?0?|[^\p{L}\p{N}]/gu, "");
  return kept.length < 8 || new Set(kept).size < 5
    ? "This password is easy to guess. Avoid names, years and words like IEEE or INSAT."
    : null;
}
