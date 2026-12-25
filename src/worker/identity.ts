import type { AppContext } from "./validation";
import { createMiddleware } from "hono/factory";
import type { CurrentUser } from "./env";
import { jsonError } from "./security";
import { resolveIdentity } from "./session";

const allow = (message: string, accepts: (actor: CurrentUser) => boolean) =>
  createMiddleware<AppContext>(async (c, next) => {
    const actor = c.get("actor") ?? (await resolveIdentity(c));
    if (!actor) return jsonError(c, 401, "UNAUTHENTICATED", "Sign in to continue.");
    if (!accepts(actor)) return jsonError(c, 403, "FORBIDDEN", message);
    c.set("actor", actor);
    await next();
  });

/** Any signed-in person, whatever their role. */
export const requireAccount = allow("", () => true);

/** Borrowers only: Board accounts manage loans and do not make them. */
export const requireUser = allow("A user account is required.", ({ role }) => role === "USER");

export const requireBoard = allow("Board access is required.", ({ role }) => role !== "USER");

export const requireSuperadmin = allow(
  "Superadmin access is required.",
  ({ role }) => role === "SUPERADMIN"
);
