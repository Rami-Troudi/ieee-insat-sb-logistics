import type { Env } from "./env";
import { makeCookieSignature } from "./auth";
import { one, write } from "./domain";
import { sendEmail } from "./email";
import { DomainError, isRateLimited } from "./security";

const CODE_LIFETIME_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const identifier = (email: string) => `borrower-code:${email}`;

export const hashBorrowerCode = (email: string, code: string, secret: string) =>
  makeCookieSignature(`borrower-code:${email}:${code}`, secret);

function createCode() {
  // Reject the tail of the 32-bit range so every code is equally likely.
  const limit = 4_294_000_000;
  let value: number;
  do value = crypto.getRandomValues(new Uint32Array(1))[0];
  while (value >= limit);
  return String(value % 1_000_000).padStart(6, "0");
}

export async function requestBorrowerCode(env: Env, email: string) {
  const local = env.ENVIRONMENT === "development" || env.ENVIRONMENT === "test";
  const canEmail = Boolean(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL);
  if (!canEmail && !local)
    throw new DomainError(
      503,
      "EMAIL_NOT_CONFIGURED",
      "Sign-in emails are not available right now. Please contact the Board."
    );
  if (await isRateLimited(env, identifier(email), 5, 15 * 60_000))
    throw new DomainError(
      429,
      "RATE_LIMITED",
      "Too many codes were requested for this email. Try again in 15 minutes."
    );

  const code = createCode();
  const hash = await hashBorrowerCode(email, code, env.BETTER_AUTH_SECRET);
  const now = Date.now();
  await write(env, async (tx) => {
    await tx.execute({
      sql: "DELETE FROM verification WHERE identifier=? OR (identifier LIKE 'borrower-code:%' AND expiresAt<?)",
      args: [identifier(email), now],
    });
    await tx.execute({
      sql: "INSERT INTO verification(id,identifier,value,expiresAt,createdAt,updatedAt) VALUES(?,?,?,?,?,?)",
      args: [
        crypto.randomUUID(),
        identifier(email),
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

export async function verifyBorrowerCode(env: Env, email: string, code: string) {
  const hash = await hashBorrowerCode(email, code.trim(), env.BETTER_AUTH_SECRET);
  // The attempt count must be committed on failure, so the error is thrown afterwards.
  const valid = await write(env, async (tx) => {
    const record = await one<{ id: string; value: string }>(
      tx,
      "SELECT id,value FROM verification WHERE identifier=? AND expiresAt>?",
      [identifier(email), Date.now()]
    );
    if (!record) return false;
    const stored = JSON.parse(record.value) as { hash: string; attempts: number };
    const matches = stored.hash === hash;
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
