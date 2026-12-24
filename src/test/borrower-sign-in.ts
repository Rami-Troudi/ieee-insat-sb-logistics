import { expect } from "vitest";
import { hashBorrowerCode } from "../worker/borrower-code";
import type { Env } from "../worker/env";

type Request = (path: string, options?: RequestInit) => Response | Promise<Response>;

/** Requests a code, replaces the random one with a known one, then signs in with it. */
export async function signInBorrower(
  env: Env,
  request: Request,
  profile: { name: string; email: string; phone?: string; membership?: string }
) {
  const send = (body: unknown) =>
    request("/api/v1/auth/borrower", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const requested = await send(profile);
  expect(requested.status).toBe(200);
  expect(requested.headers.get("set-cookie")).toBeNull();
  const hash = await hashBorrowerCode(profile.email, "123456", env.BETTER_AUTH_SECRET);
  await env.CLIENT.execute({
    sql: "UPDATE verification SET value=? WHERE identifier=?",
    args: [JSON.stringify({ hash, attempts: 0 }), `borrower-code:${profile.email}`],
  });
  return send({ ...profile, code: "123456" });
}
