import { Hono } from "hono";
import { z } from "zod";
import { and, asc, eq, inArray } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import { pagination, passwordProblem } from "../../shared/contracts";
import { schema } from "../database";
import { one, randomId, write } from "../domain";
import { requireSuperadmin } from "../identity";
import { DomainError, jsonError } from "../security";
import type { AppContext } from "../validation";

export const userRoutes = new Hono<AppContext>();

userRoutes.get("/api/v1/board/users", requireSuperadmin, async (c) => {
  const users = await c.env.DB.select({
    id: schema.authUsers.id,
    name: schema.authUsers.name,
    email: schema.authUsers.email,
    role: schema.authUsers.role,
    disabledAt: schema.authUsers.disabledAt,
    emailVerified: schema.authUsers.emailVerified,
    createdAt: schema.authUsers.createdAt,
  })
    .from(schema.authUsers)
    .orderBy(asc(schema.authUsers.name), asc(schema.authUsers.id))
    .limit(100)
    .offset(pagination(Number(c.req.query("offset") ?? 0)).offset);
  return c.json(users);
});

userRoutes.post("/api/v1/board/users", requireSuperadmin, async (c) => {
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(120),
      email: z.string().trim().email().max(320),
      role: z.enum(["BOARD", "SUPERADMIN"]).default("BOARD"),
      password: z.string().min(12).max(128),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(
      c,
      400,
      "VALIDATION",
      parsed.error.issues[0]?.message ?? "Enter a name, email, password (min 12 chars), and role."
    );

  const weak = passwordProblem(parsed.data.password, parsed.data);
  if (weak) return jsonError(c, 400, "VALIDATION", weak);

  const passwordHash = await hashPassword(parsed.data.password);
  const userId = randomId("user");
  const timestamp = Date.now();

  try {
    await write(c.env, async (tx) => {
      const existing = await one<{ id: string }>(tx, "SELECT id FROM user WHERE email = ?", [
        parsed.data.email.toLowerCase(),
      ]);
      if (existing)
        throw new DomainError(
          409,
          "RESERVATION_CONFLICT",
          "An account with that email already exists."
        );

      await tx.execute({
        sql: "INSERT INTO user(id,name,email,emailVerified,role,createdAt,updatedAt) VALUES(?,?,?,1,?,?,?)",
        args: [
          userId,
          parsed.data.name,
          parsed.data.email.toLowerCase(),
          parsed.data.role,
          timestamp,
          timestamp,
        ],
      });
      await tx.execute({
        sql: "INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("account"),
          userId,
          "credential",
          userId,
          passwordHash,
          timestamp,
          timestamp,
        ],
      });
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "USER",
          userId,
          "USER_CREATED",
          timestamp,
          JSON.stringify({ role: parsed.data.role, email: parsed.data.email.toLowerCase() }),
        ],
      });
    });
  } catch (error) {
    if (error instanceof DomainError) return jsonError(c, error.status, error.code, error.message);
    throw error;
  }

  return c.json(
    {
      id: userId,
      name: parsed.data.name,
      email: parsed.data.email.toLowerCase(),
      role: parsed.data.role,
      emailVerified: true,
    },
    201
  );
});

userRoutes.put("/api/v1/board/users/:id/password", requireSuperadmin, async (c) => {
  const parsed = z
    .object({ password: z.string().min(12).max(128) })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Password must be at least 12 characters.");
  const targetId = c.req.param("id");
  const user = await c.env.DB.select({
    id: schema.authUsers.id,
    name: schema.authUsers.name,
    email: schema.authUsers.email,
  })
    .from(schema.authUsers)
    .where(eq(schema.authUsers.id, targetId))
    .limit(1);
  if (!user[0]) return jsonError(c, 404, "NOT_FOUND", "Account not found.");
  const weak = passwordProblem(parsed.data.password, user[0]);
  if (weak) return jsonError(c, 400, "VALIDATION", weak);

  const passwordHash = await hashPassword(parsed.data.password);
  await write(c.env, async (tx) => {
    // Upsert password in account table
    const acct = await tx.execute({
      sql: "SELECT id FROM account WHERE userId=? AND providerId='credential' LIMIT 1",
      args: [targetId],
    });
    if (acct.rows.length > 0) {
      await tx.execute({
        sql: "UPDATE account SET password=?,updatedAt=? WHERE userId=? AND providerId='credential'",
        args: [passwordHash, Date.now(), targetId],
      });
    } else {
      await tx.execute({
        sql: "INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("account"),
          targetId, // accountId must equal userId for credential provider
          "credential",
          targetId,
          passwordHash,
          Date.now(),
          Date.now(),
        ],
      });
    }
    // Invalidate all sessions for this user
    await tx.execute({ sql: "DELETE FROM session WHERE userId=?", args: [targetId] });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        "USER",
        targetId,
        "PASSWORD_RESET",
        Date.now(),
        "{}",
      ],
    });
  });
  return c.json({ ok: true });
});

userRoutes.patch("/api/v1/board/users/:id/role", requireSuperadmin, async (c) => {
  const parsed = z
    .object({ role: z.enum(["USER", "BOARD", "SUPERADMIN"]) })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Choose a valid account role.");
  const targetId = c.req.param("id");
  if (targetId === c.get("actor").id && parsed.data.role !== "SUPERADMIN")
    return jsonError(
      c,
      409,
      "RESERVATION_CONFLICT",
      "You cannot remove your own superadmin access."
    );
  const result = await write(c.env, async (tx) => {
    const previous = await one<{ role: string }>(tx, "SELECT role FROM user WHERE id=?", [
      targetId,
    ]);
    if (!previous) throw new DomainError(404, "NOT_FOUND", "Account not found.");
    if (previous.role === parsed.data.role) return { signedOut: false, passwordNeeded: false };
    await tx.execute({
      sql: "UPDATE user SET role=?,updatedAt=? WHERE id=?",
      args: [parsed.data.role, Date.now(), targetId],
    });
    // A session opened under the old role must not carry the new one.
    await tx.execute({ sql: "DELETE FROM session WHERE userId=?", args: [targetId] });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        "USER",
        targetId,
        "ROLE_CHANGED",
        Date.now(),
        JSON.stringify({ before: previous.role, after: parsed.data.role }),
      ],
    });
    // Staff sign in with a password only; a promoted borrower may never have had one.
    const credential = await one<{ id: string }>(
      tx,
      "SELECT id FROM account WHERE userId=? AND providerId='credential' AND password IS NOT NULL LIMIT 1",
      [targetId]
    );
    return { signedOut: true, passwordNeeded: parsed.data.role !== "USER" && !credential };
  });
  return c.json({ ok: true, role: parsed.data.role, ...result });
});

userRoutes.patch("/api/v1/board/users/:id/access", requireSuperadmin, async (c) => {
  const parsed = z
    .object({ enabled: z.boolean() })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Choose whether access is enabled.");
  const targetId = c.req.param("id");
  if (targetId === c.get("actor").id && !parsed.data.enabled) {
    return jsonError(c, 409, "RESERVATION_CONFLICT", "You cannot disable your own access.");
  }
  const user = await c.env.DB.select({ id: schema.authUsers.id })
    .from(schema.authUsers)
    .where(eq(schema.authUsers.id, targetId))
    .limit(1);
  if (!user[0]) return jsonError(c, 404, "NOT_FOUND", "Account not found.");

  const now = Date.now();
  await write(c.env, async (tx) => {
    if (parsed.data.enabled) {
      await tx.execute({
        sql: "UPDATE user SET disabled_at=NULL, updatedAt=? WHERE id=?",
        args: [now, targetId],
      });
    } else {
      await tx.execute({
        sql: "UPDATE user SET disabled_at=?, updatedAt=? WHERE id=?",
        args: [now, now, targetId],
      });
      await tx.execute({
        sql: "DELETE FROM session WHERE userId=?",
        args: [targetId],
      });
    }
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        "USER",
        targetId,
        parsed.data.enabled ? "USER_ACCESS_ENABLED" : "USER_ACCESS_DISABLED",
        now,
        JSON.stringify({ enabled: parsed.data.enabled }),
      ],
    });
  });
  return c.json({ ok: true, enabled: parsed.data.enabled });
});

userRoutes.delete("/api/v1/board/users/:id", requireSuperadmin, async (c) => {
  const targetId = c.req.param("id");
  if (targetId === c.get("actor").id) {
    return jsonError(c, 400, "BAD_REQUEST", "You cannot delete your own account.");
  }
  const existing = await c.env.DB.select()
    .from(schema.authUsers)
    .where(eq(schema.authUsers.id, targetId))
    .limit(1);
  if (!existing[0]) return jsonError(c, 404, "NOT_FOUND", "Account not found.");

  // Check if user has active or pending reservations
  const activeRes = await c.env.DB.select({ id: schema.reservations.id })
    .from(schema.reservations)
    .where(
      and(
        eq(schema.reservations.requestedByUserId, targetId),
        inArray(schema.reservations.status, ["PENDING", "APPROVED"])
      )
    )
    .limit(1);
  if (activeRes.length > 0) {
    return jsonError(
      c,
      409,
      "ACTIVE_RESERVATIONS",
      "Cannot delete a user with active or pending reservations."
    );
  }

  // Check if user has historical borrowing records with physical handover
  const historicalPickup = await c.env.CLIENT.execute({
    sql: `SELECT 1 FROM reservation_assets ra
          JOIN reservations r ON r.id = ra.reservation_id
          WHERE (r.requested_by_user_id = ? OR r.borrower_user_id = ?)
            AND ra.actual_pickup_at IS NOT NULL
          LIMIT 1`,
    args: [targetId, targetId],
  });
  if (historicalPickup.rows.length > 0) {
    return jsonError(
      c,
      409,
      "HISTORICAL_DATA",
      "Historical users with borrowing records cannot be deleted. Disable access instead."
    );
  }

  return c.json(
    await write(c.env, async (tx) => {
      // 1. Delete notifications for this user
      await tx.execute({ sql: "DELETE FROM notifications WHERE user_id=?", args: [targetId] });

      const staffHistory = await tx.execute({
        sql: "SELECT 1 FROM reservations WHERE approved_by_user_id=? UNION ALL SELECT 1 FROM reservation_assets WHERE checked_out_by_user_id=? OR checked_in_by_user_id=? LIMIT 1",
        args: [targetId, targetId, targetId],
      });
      if (staffHistory.rows.length) {
        await tx.execute({
          sql: "UPDATE user SET disabled_at=?,updatedAt=? WHERE id=?",
          args: [Date.now(), Date.now(), targetId],
        });
        await tx.execute({ sql: "DELETE FROM session WHERE userId=?", args: [targetId] });
        await tx.execute({ sql: "DELETE FROM account WHERE userId=?", args: [targetId] });
        await tx.execute({
          sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,'USER',?,'USER_ACCESS_DISABLED',?,'{}')",
          args: [randomId("audit"), c.get("actor").id, targetId, Date.now()],
        });
        return { ok: true, disabled: true };
      }

      // 3. Delete past (completed/cancelled/rejected) reservations belonging to this user
      const userReservations = await tx.execute({
        sql: "SELECT id FROM reservations WHERE requested_by_user_id=? OR borrower_user_id=?",
        args: [targetId, targetId],
      });
      for (const r of userReservations.rows as unknown as Array<{ id: string }>) {
        await tx.execute({
          sql: "DELETE FROM reservation_assets WHERE reservation_id=?",
          args: [r.id],
        });
        await tx.execute({
          sql: "DELETE FROM reservation_lines WHERE reservation_id=?",
          args: [r.id],
        });
        await tx.execute({
          sql: "DELETE FROM reservations WHERE id=?",
          args: [r.id],
        });
      }

      // 4. Invalidate all sessions for this user
      await tx.execute({ sql: "DELETE FROM session WHERE userId=?", args: [targetId] });

      // 5. Delete credentials from account table
      await tx.execute({ sql: "DELETE FROM account WHERE userId=?", args: [targetId] });

      // 6. Check if user has authored any immutable audit events
      const hasAudit = await tx.execute({
        sql: "SELECT id FROM audit_events WHERE actor_user_id=? LIMIT 1",
        args: [targetId],
      });
      if (hasAudit.rows.length > 0) {
        await tx.execute({
          sql: "UPDATE user SET name='Deleted User', email=?, phone=NULL, role='USER', emailVerified=0, updatedAt=? WHERE id=?",
          args: [`disabled_${targetId}@deleted.local`, Date.now(), targetId],
        });
      } else {
        await tx.execute({ sql: "DELETE FROM user WHERE id=?", args: [targetId] });
      }

      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "USER",
          targetId,
          "USER_DELETED",
          Date.now(),
          JSON.stringify({
            email: existing[0].email,
            name: existing[0].name,
            role: existing[0].role,
          }),
        ],
      });

      return { ok: true };
    })
  );
});
