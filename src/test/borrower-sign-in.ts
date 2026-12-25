import { expect } from "vitest";
import { hashSignInCode } from "../worker/sign-in-code";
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
  const hash = await hashSignInCode(profile.email, "123456", env.BETTER_AUTH_SECRET);
  await env.CLIENT.execute({
    sql: "UPDATE verification SET value=? WHERE identifier=?",
    args: [JSON.stringify({ hash, attempts: 0 }), `borrower-code:${profile.email}`],
  });
  return send({ ...profile, code: "123456" });
}

/** Password first, then the emailed code, again with a known one. */
export async function signInStaff(env: Env, request: Request, email: string, password: string) {
  const send = (body: unknown) =>
    request("/api/v1/auth/board-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const first = await send({ email, password });
  if (first.status !== 200) return first;
  expect(await first.json()).toEqual({ codeRequired: true });
  expect(first.headers.get("set-cookie")).toBeNull();
  const hash = await hashSignInCode(email, "123456", env.BETTER_AUTH_SECRET, "staff");
  await env.CLIENT.execute({
    sql: "UPDATE verification SET value=? WHERE identifier=?",
    args: [JSON.stringify({ hash, attempts: 0 }), `staff-code:${email}`],
  });
  return send({ email, password, code: "123456" });
}
