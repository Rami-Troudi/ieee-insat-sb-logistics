/** Messages important enough to leave the app as an email and a phone notification. */
const IMPORTANT = new Set([
  "RESERVATION_APPROVED",
  "RESERVATION_DECLINED",
  "RETURN_DUE_SOON",
  "RETURN_OVERDUE",
  "PICKUP_EXPIRED",
  "REQUEST_EXPIRED",
  "EXTENSION_APPROVED",
  "EXTENSION_DECLINED",
  "NEW_RESERVATION",
  "NEW_EXTENSION",
  "BOARD_RETURN_OVERDUE",
  "DAMAGE_REPORTED",
]);

const BOARD_PATHS: Record<string, string> = {
  NEW_RESERVATION: "/board/reservations?status=PENDING",
  NEW_EXTENSION: "/board/reservations?status=PENDING",
  BOARD_RETURN_OVERDUE: "/board/reservations",
  DAMAGE_REPORTED: "/board/inventory",
};

export const isImportant = (type: string) => IMPORTANT.has(type);
export const isForBoard = (type: string) => type in BOARD_PATHS;
/** Where the person should land when they open the message. */
export const notificationPath = (type: string) => BOARD_PATHS[type] ?? "/app/reservations";
