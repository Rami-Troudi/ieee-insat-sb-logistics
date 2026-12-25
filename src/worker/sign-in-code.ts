import type { Env } from "./env";
import { makeCookieSignature, safeEqual } from "./auth";
import { one, write } from "./domain";
import { sendEmail } from "./email";
import { DomainError, isRateLimited } from "./security";

const CODE_LIFETIME_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
/** A borrower's code never opens a staff account, and the other way round. */
export type CodePurpose = "borrower" | "staff";
const identifier = (email: string, purpose: CodePurpose) => `${purpose}-code:${email}`;

export const hashSignInCode = (
  email: string,
  code: string,
  secret: string,
  purpose: CodePurpose = "borrower"
) => makeCookieSignature(`${identifier(email, purpose)}:${code}`, secret);

export const canEmailCodes = (env: Env) => Boolean(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL);

function createCode() {
  // Reject the tail of the 32-bit range so every code is equally likely.
  const limit = 4_294_000_000;
  let value: number;
  do value = crypto.getRandomValues(new Uint32Array(1))[0];
  while (value >= limit);
  return String(value % 1_000_000).padStart(6, "0");
}

export async function requestSignInCode(
  env: Env,
  email: string,
  purpose: CodePurpose = "borrower"
) {
  const local = env.ENVIRONMENT === "development" || env.ENVIRONMENT === "test";
  const canEmail = canEmailCodes(env);
  const key = identifier(email, purpose);
  if (!canEmail && !local)
    throw new DomainError(
      503,
      "EMAIL_NOT_CONFIGURED",
      "Sign-in emails are not available right now. Please contact the Board."
    );
  // Five guesses per code and few codes per day keep a six-digit code out of reach.
  if (
    (await isRateLimited(env, key, 5, 15 * 60_000)) ||
    (await isRateLimited(env, `${key}:day`, 20, 24 * 60 * 60_000))
  )
    throw new DomainError(
      429,
      "RATE_LIMITED",
      "Too many codes were requested for this email. Please try again later."
    );

  const code = createCode();
  const hash = hashSignInCode(email, code, env.BETTER_AUTH_SECRET, purpose);
  const now = Date.now();
  await write(env, async (tx) => {
    await tx.execute({
      sql: "DELETE FROM verification WHERE identifier=? OR expiresAt<?",
      args: [key, now],
    });
    await tx.execute({
      sql: "INSERT INTO verification(id,identifier,value,expiresAt,createdAt,updatedAt) VALUES(?,?,?,?,?,?)",
      args: [
        crypto.randomUUID(),
        key,
        JSON.stringify({ hash, attempts: 0 }),
        now + CODE_LIFETIME_MS,
        now,
        now,
      ],
    });
  });

  if (!canEmail) {
    console.log(`Local sign-in code for ${email}: ${code}`);
    return;
  }
  try {
    await sendEmail(
      env,
      email,
      `${code} is your IEEE INSAT SB sign-in code`,
      `<p>Your sign-in code is <strong>${code}</strong>.</p><p>It works once and expires in 10 minutes. If you did not request it, you can ignore this email.</p>`
    );
  } catch {
    throw new DomainError(
      502,
      "EMAIL_FAILED",
      "We could not send the code. Please try again in a moment."
    );
  }
}

/** `keep` leaves a correct code usable, for a borrower who still has to send their details. */
export async function verifySignInCode(
  env: Env,
  email: string,
  code: string,
  { keep = false, purpose = "borrower" as CodePurpose } = {}
) {
  const hash = hashSignInCode(email, code.trim(), env.BETTER_AUTH_SECRET, purpose);
  // The attempt count must be committed on failure, so the error is thrown afterwards.
  const valid = await write(env, async (tx) => {
    const record = await one<{ id: string; value: string }>(
      tx,
      "SELECT id,value FROM verification WHERE identifier=? AND expiresAt>?",
      [identifier(email, purpose), Date.now()]
    );
    if (!record) return false;
    const stored = JSON.parse(record.value) as { hash: string; attempts: number };
    const matches = safeEqual(stored.hash, hash);
    if (matches && keep) return true;
    if (matches || stored.attempts + 1 >= MAX_ATTEMPTS)
      await tx.execute({ sql: "DELETE FROM verification WHERE id=?", args: [record.id] });
    else
      await tx.execute({
        sql: "UPDATE verification SET value=?,updatedAt=? WHERE id=?",
        args: [
          JSON.stringify({ hash: stored.hash, attempts: stored.attempts + 1 }),
          Date.now(),
          record.id,
        ],
      });
    return matches;
  });
  if (!valid)
    throw new DomainError(
      400,
      "INVALID_CODE",
      "This code is wrong or has expired. Check it or request a new one."
    );
}
