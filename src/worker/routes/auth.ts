import { Hono, type Context } from "hono";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import { isPhoneNumber } from "../../shared/contracts";
import { audit, one, write } from "../domain";
import type { Env } from "../env";
import { clientIp, DomainError, isRateLimited } from "../security";
import {
  endSessions,
  knownStaffDevice,
  rememberStaffDevice,
  resolveIdentity,
  startSession,
} from "../session";
import { canEmailCodes, requestSignInCode, verifySignInCode } from "../sign-in-code";
import { readBody, type AppContext } from "../validation";

type Account = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  membership: string | null;
  role: string;
  disabled_at: number | null;
};

const HOUR = 60 * 60_000;
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .regex(/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/);
const code = z.string().trim().max(12).optional();

const findAccount = (env: Env, address: string) =>
  one<Account>(
    env.CLIENT,
    "SELECT id,name,email,phone,membership,role,disabled_at FROM user WHERE email=?",
    [address]
  );

/** Only what the page needs. */
const publicAccount = ({ id, name, email, role }: Account) => ({ id, name, email, role });

async function limit(env: Env, rules: Array<[key: string, max: number, windowMs?: number]>) {
  const results = await Promise.all(
    rules.map(([key, max, windowMs]) => isRateLimited(env, key, max, windowMs))
  );
  if (results.some(Boolean))
    throw new DomainError(429, "RATE_LIMITED", "Too many sign-in attempts. Try again shortly.");
}

/** Checked when the account does not exist, so both answers take the same time. */
let decoy: Promise<string> | undefined;

async function passwordMatches(env: Env, address: string, password: string) {
  const account = await one<{ password: string | null }>(
    env.CLIENT,
    "SELECT a.password FROM account a JOIN user u ON u.id=a.userId WHERE u.email=? AND a.providerId='credential'",
    [address]
  );
  const hash = account?.password ?? (await (decoy ??= hashPassword(crypto.randomUUID())));
  return (await verifyPassword({ hash, password })) && Boolean(account?.password);
}

/** On a developer's computer without email, the password is enough. */
const staffCodeNeeded = (env: Env) =>
  !env.STAFF_CODE_OFF && (env.ENVIRONMENT !== "development" || canEmailCodes(env));

export const authRoutes = new Hono<AppContext>();

authRoutes.get("/api/v1/me", async (c) => c.json({ user: await resolveIdentity(c) }));

authRoutes.post("/api/v1/auth/borrower", async (c) => {
  const body = await readBody(
    c.req,
    z.object({
      email,
      name: z.string().trim().min(2).max(120).optional(),
      phone: z.string().trim().max(50).optional(),
      membership: z.enum(["IEEE", "EXTERNAL"]).optional().catch(undefined),
      code,
    }),
    "Check your name, email and phone number."
  );
  // A whole campus can share one address, so this is wider than the limit for each email.
  await limit(c.env, [[`borrower:${clientIp(c)}`, c.env.AUTH_RATE_LIMIT_PER_MINUTE * 3]]);

  // The answer is the same for every address: it never tells who has an account, or which kind.
  if (body.code === undefined) {
    // Every code is an email, and the email service has a daily allowance.
    await limit(c.env, [
      [`codes:${clientIp(c)}`, 60, HOUR],
      [`codes-day:${clientIp(c)}`, 150, 24 * HOUR],
    ]);
    await requestSignInCode(c.env, body.email);
    return c.json({ codeRequired: true });
  }

  const existing = await findAccount(c.env, body.email);
  // A first-time borrower who only sent an email confirms it, then sends the same code again with
  // their details. The code also stays usable while the phone number is being corrected.
  const profileRequired = !existing && !body.name;
  const phoneInvalid = !existing && !isPhoneNumber(body.phone ?? "");
  await verifySignInCode(c.env, body.email, body.code, { keep: profileRequired || phoneInvalid });
  if (existing && existing.role !== "USER")
    throw new DomainError(
      403,
      "PRIVILEGED_ACCOUNT",
      "This is a Board account. Use the Board staff sign-in."
    );
  if (existing?.disabled_at)
    throw new DomainError(403, "ACCOUNT_DISABLED", "Your account access has been disabled.");
  if (profileRequired) return c.json({ profileRequired: true });
  if (phoneInvalid)
    throw new DomainError(400, "VALIDATION", "Enter a phone number with at least 8 digits.");

  const now = Date.now();
  const user: Account = {
    id: existing?.id ?? crypto.randomUUID(),
    name: body.name ?? existing!.name,
    email: body.email,
    phone: body.phone || (existing?.phone ?? null),
    membership: body.membership ?? existing?.membership ?? null,
    // Sign-up only ever makes borrowers. Board accounts are created by a superadmin.
    role: "USER",
    disabled_at: null,
  };
  await c.env.CLIENT.execute(
    existing
      ? {
          sql: "UPDATE user SET name=?,phone=?,membership=?,updatedAt=? WHERE id=?",
          args: [user.name, user.phone, user.membership, now, user.id],
        }
      : {
          sql: "INSERT INTO user(name,phone,membership,updatedAt,id,email,emailVerified,role,createdAt) VALUES(?,?,?,?,?,?,1,'USER',?)",
          args: [user.name, user.phone, user.membership, now, user.id, user.email, now],
        }
  );
  await startSession(c, user);
  return c.json({ ok: true, created: !existing, user: publicAccount(user) });
});

/** Staff need two things: the password, and the mailbox of the account. */
authRoutes.post("/api/v1/auth/board-login", async (c) => {
  const body = await readBody(
    c.req,
    z.object({ email, password: z.string().min(1).max(128), code }),
    "Staff email and password are required."
  );
  const perMinute = c.env.AUTH_RATE_LIMIT_PER_MINUTE;
  const device = knownStaffDevice(c, body.email);
  const who = device ? `device:${device}` : body.email;
  await limit(c.env, [
    ...(device ? [] : [[`auth:${clientIp(c)}`, perMinute] as [string, number]]),
    [`auth-account:${who}`, perMinute],
    [`auth-account-hour:${who}`, perMinute * 6, HOUR],
  ]);
  if (!(await passwordMatches(c.env, body.email, body.password)))
    throw new DomainError(401, "UNAUTHENTICATED", "Invalid email or password.");
  const user = (await findAccount(c.env, body.email))!;
  if (user.role === "USER" || user.disabled_at)
    throw new DomainError(403, "FORBIDDEN", "This account does not have Board staff access.");

  if (staffCodeNeeded(c.env)) {
    if (body.code === undefined) {
      await requestSignInCode(c.env, body.email, "staff");
      return c.json({ codeRequired: true });
    }
    await verifySignInCode(c.env, body.email, body.code, { purpose: "staff" });
  }
  await startSession(c, user);
  rememberStaffDevice(c, user.email);
  await recordStaffSignIn(c, user.id);
  return c.json({ ok: true, user: publicAccount(user) });
});

/** Shown in the activity log, so an unexpected sign-in is noticed. */
const recordStaffSignIn = (c: Context<AppContext>, userId: string) =>
  write(c.env, (tx) => audit(tx, userId, "USER", userId, "STAFF_SIGNED_IN"));

authRoutes.post("/api/v1/auth/sign-out", async (c) => {
  await endSessions(c);
  return c.json({ ok: true });
});
