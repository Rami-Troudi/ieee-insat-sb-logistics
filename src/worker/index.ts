import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { safeEqual } from "./auth";
import { MAX_PHOTO_TEXT } from "./damage";
import { runReservationMaintenance } from "./domain";
import { requireBoard, requireUser } from "./identity";
import { authRoutes } from "./routes/auth";
import { boardReservationRoutes } from "./routes/board-reservations";
import { catalogueRoutes } from "./routes/catalogue";
import { chapterRoutes } from "./routes/chapters";
import { extensionRoutes } from "./routes/extensions";
import { insightRoutes } from "./routes/insights";
import { inventoryRoutes } from "./routes/inventory";
import { kitRoutes } from "./routes/kits";
import { notificationRoutes } from "./routes/notifications";
import { pulseRoutes } from "./routes/pulse";
import { pushRoutes } from "./routes/push";
import { reservationRoutes } from "./routes/reservations";
import { userRoutes } from "./routes/users";
import { clientIp, createFloodGuard, DomainError, jsonError, sameOrigin } from "./security";
import type { AppContext } from "./validation";

export const app = new Hono<AppContext>();

// 1. Every answer, errors included, carries these headers. The API never answers with a page.
app.use("*", requestId({ limitLength: 64 }));
app.use(
  "*",
  secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    strictTransportSecurity: "max-age=31536000; includeSubDomains",
    referrerPolicy: "no-referrer",
    xFrameOptions: "DENY",
    permissionsPolicy: { camera: [], microphone: [], geolocation: [] },
  })
);

// 2. Floods, foreign sites and oversized bodies are refused before any work is done.
const flooding = createFloodGuard();
const limitBody = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: (c) => jsonError(c, 413, "BODY_TOO_LARGE", "Request body is too large."),
  });
const smallBody = limitBody(64 * 1024);
const photoBody = limitBody(64 * 1024 + MAX_PHOTO_TEXT);

app.use("/api/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (flooding(clientIp(c), c.env.API_RATE_LIMIT_PER_MINUTE))
    return jsonError(c, 429, "RATE_LIMITED", "Too many requests. Try again shortly.");
  await next();
});
app.use("/api/*", sameOrigin);
// Only a recorded return may carry a photo, and only the Board records one.
app.use("/api/v1/board/reservations/:id/record", requireBoard, photoBody);
app.use("/api/*", (c, next) =>
  /^\/api\/v1\/board\/reservations\/[^/]+\/record$/.test(c.req.path) ? next() : smallBody(c, next)
);

app.onError((error, c) => {
  if (error instanceof DomainError) return jsonError(c, error.status, error.code, error.message);
  // Request bodies, cookies, QR tokens, and provider messages stay out of logs.
  console.error("request_failed", {
    requestId: c.get("requestId"),
    type: error.name,
    message: error.message,
  });
  return jsonError(c, 500, "INTERNAL", "The request could not be completed.");
});

// 3. Open to everyone.
app.get("/api/health", async (c) => {
  await c.env.CLIENT.execute("SELECT 1");
  return c.json({ status: "ok" });
});
app.get("/api/cron/return-reminders", async (c) => {
  if (!c.env.CRON_SECRET)
    return jsonError(c, 503, "CRON_NOT_CONFIGURED", "The reminder job is not configured.");
  if (!safeEqual(c.req.header("Authorization") ?? "", `Bearer ${c.env.CRON_SECRET}`))
    return jsonError(c, 401, "UNAUTHENTICATED", "Invalid cron authorization.");
  return c.json(await runReservationMaintenance(c.env));
});
app.route("/", authRoutes);
app.route("/", catalogueRoutes);

// 4. Signed-in people. These two lines protect every address below them.
app.use("/api/v1/reservations/*", requireUser);
app.use("/api/v1/board/*", requireBoard);

app.route("/", reservationRoutes);
app.route("/", notificationRoutes);
app.route("/", pulseRoutes);
app.route("/", pushRoutes);
app.route("/", extensionRoutes);
app.route("/", kitRoutes);
app.route("/", insightRoutes);
app.route("/", boardReservationRoutes);
app.route("/", inventoryRoutes);
app.route("/", chapterRoutes);
app.route("/", userRoutes);

app.notFound((c) => jsonError(c, 404, "NOT_FOUND", "API endpoint not found."));

export default app;
