import type { AppContext } from "./validation";
import type { Context } from "hono";
import { randomBytes } from "node:crypto";
import { signCookieValue, verifyCookieValue } from "./auth";
import type { CurrentUser, UserRole } from "./env";
import { clientIp } from "./security";

type SessionContext = Context<AppContext>;

const DAY = 86_400_000;
/** Staff can see and change everything, so their sign-in ends sooner. */
const LIFETIME: Record<UserRole, number> = {
  USER: 30 * DAY,
  BOARD: 7 * DAY,
  SUPERADMIN: 7 * DAY,
};
const COOKIE = "better-auth.session_token";

const isHttps = (c: SessionContext) => c.req.url.startsWith("https:");
/** Browsers only accept a `__Secure-` cookie from a secure page, so nobody can plant one. */
const cookieName = (c: SessionContext) => (isHttps(c) ? `__Secure-${COOKIE}` : COOKIE);

function setCookie(c: SessionContext, name: string, value: string, maxAge: number) {
  c.header(
    "Set-Cookie",
    `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(c) ? "; Secure" : ""}`,
    { append: true }
  );
}

function readCookie(c: SessionContext, name: string) {
  const cookie = (c.req.header("Cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return cookie ? verifyCookieValue(cookie.slice(name.length + 1), c.env.BETTER_AUTH_SECRET) : null;
}

const sessionToken = (c: SessionContext) => readCookie(c, cookieName(c));

/**
 * Marks a browser where this staff member finished signing in. It opens nothing by itself: it only
 * gives that browser its own sign-in allowance, so somebody typing wrong passwords for a Board
 * address, or from the same campus network, cannot lock the real person out.
 */
const DEVICE_COOKIE = "sb-staff-device";
const deviceValue = (email: string, id: string) => `${id}:${email}`;

export function rememberStaffDevice(c: SessionContext, email: string) {
  const id = knownStaffDevice(c, email) ?? randomBytes(16).toString("hex");
  const value = signCookieValue(deviceValue(email, id), c.env.BETTER_AUTH_SECRET);
  setCookie(c, DEVICE_COOKIE, value, (180 * DAY) / 1000);
}

export function knownStaffDevice(c: SessionContext, email: string) {
  const value = readCookie(c, DEVICE_COOKIE);
  const id = value?.slice(0, value.indexOf(":"));
  return id?.length === 32 && value === deviceValue(email, id) ? id : null;
}

export async function startSession(c: SessionContext, user: { id: string; role: string }) {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  const lifetime = LIFETIME[user.role as UserRole];
  await c.env.CLIENT.execute({
    sql: "INSERT INTO session(id,expiresAt,token,createdAt,updatedAt,ipAddress,userAgent,userId) VALUES(?,?,?,?,?,?,?,?)",
    args: [
      `sess_${crypto.randomUUID()}`,
      now + lifetime,
      token,
      now,
      now,
      clientIp(c),
      c.req.header("User-Agent")?.slice(0, 300) ?? null,
      user.id,
    ],
  });
  setCookie(c, cookieName(c), signCookieValue(token, c.env.BETTER_AUTH_SECRET), lifetime / 1000);
}

/** Signs the person out on every device. */
export async function endSessions(c: SessionContext) {
  const token = sessionToken(c);
  if (token)
    await c.env.CLIENT.execute({
      sql: "DELETE FROM session WHERE userId=(SELECT userId FROM session WHERE token=?)",
      args: [token],
    });
  setCookie(c, cookieName(c), "", 0);
}

/**
 * Who is asking. Read again for every request, so a disabled account or a changed role applies at
 * once.
 */
export async function resolveIdentity(c: SessionContext): Promise<CurrentUser | null> {
  const token = sessionToken(c);
  if (!token) return null;
  const { rows } = await c.env.CLIENT.execute({
    sql: `SELECT u.id,u.name,u.email,u.role FROM session s JOIN user u ON u.id=s.userId
           WHERE s.token=? AND s.expiresAt>? AND u.disabled_at IS NULL`,
    args: [token, Date.now()],
  });
  const user = rows[0];
  if (!user || !(String(user.role) in LIFETIME)) return null;
  return {
    id: String(user.id),
    name: String(user.name),
    email: String(user.email),
    role: user.role as UserRole,
  };
}
