import { sendNotification } from "web-push";
import type { Env } from "./env";
import { randomId, rows, write } from "./domain";
import { notificationPath } from "./notification-types";
import { DomainError } from "./security";

const MAX_PHONES_PER_USER = 10;
const MAX_ATTEMPTS = 3;
/** A reminder that arrives hours later is only confusing; the inbox still has it. */
const EXPIRES_AFTER = 2 * 60 * 60_000;

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** The server calls this address, so only the browsers' own push services are accepted. */
export function isPushService(endpoint: string) {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    (["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(
      url.hostname
    ) ||
      url.hostname.endsWith(".push.apple.com") ||
      url.hostname.endsWith(".notify.windows.com"))
  );
}

const vapid = (env: Env) =>
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
    ? {
        subject: env.APP_ORIGIN?.startsWith("https:") ? env.APP_ORIGIN : "https://insat.ieee.tn",
        publicKey: env.VAPID_PUBLIC_KEY,
        privateKey: env.VAPID_PRIVATE_KEY,
      }
    : null;

/** Null until the keys are configured; the app then hides the option. */
export const pushPublicKey = (env: Env) => vapid(env)?.publicKey ?? null;

/** A phone belongs to the last person who turned notifications on with it. */
export async function savePushSubscription(env: Env, userId: string, input: PushSubscriptionInput) {
  if (!vapid(env))
    throw new DomainError(503, "PUSH_NOT_CONFIGURED", "Phone notifications are not available yet.");
  if (!isPushService(input.endpoint))
    throw new DomainError(400, "VALIDATION", "This browser's notifications are not supported.");
  await write(env, async (tx) => {
    // Also drops messages still queued for the previous person.
    await tx.execute({
      sql: "DELETE FROM push_subscriptions WHERE endpoint=? AND user_id<>?",
      args: [input.endpoint, userId],
    });
    await tx.execute({
      sql: `INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,created_at) VALUES(?,?,?,?,?,?)
            ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth,created_at=excluded.created_at`,
      args: [
        randomId("push"),
        userId,
        input.endpoint,
        input.keys.p256dh,
        input.keys.auth,
        Date.now(),
      ],
    });
    await tx.execute({
      sql: `DELETE FROM push_subscriptions WHERE user_id=? AND id NOT IN
            (SELECT id FROM push_subscriptions WHERE user_id=? ORDER BY created_at DESC LIMIT ${MAX_PHONES_PER_USER})`,
      args: [userId, userId],
    });
  });
}

export function removePushSubscription(env: Env, userId: string, endpoint: string) {
  return env.CLIENT.execute({
    sql: "DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?",
    args: [endpoint, userId],
  });
}

type Push = {
  notification_id: string;
  subscription_id: string;
  attempts: number;
  type: string;
  title: string;
  message: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

/** Takes due messages for one minute, so an overlapping run cannot send them twice. */
async function claim(env: Env, now: number) {
  return write(env, async (tx) => {
    await tx.execute({
      sql: `DELETE FROM notification_pushes WHERE attempts>=${MAX_ATTEMPTS} AND next_attempt_at<=? OR notification_id IN (
              SELECT n.id FROM notifications n JOIN user u ON u.id=n.user_id
               WHERE n.created_at<? OR n.read_at IS NOT NULL OR u.disabled_at IS NOT NULL)`,
      args: [now, now - EXPIRES_AFTER],
    });
    const due = await rows<Push>(
      tx,
      `SELECT p.notification_id,p.subscription_id,p.attempts,n.type,n.title,n.message,s.endpoint,s.p256dh,s.auth
         FROM notification_pushes p JOIN notifications n ON n.id=p.notification_id
         JOIN push_subscriptions s ON s.id=p.subscription_id
        WHERE p.next_attempt_at<=? ORDER BY n.created_at LIMIT 50`,
      [now]
    );
    for (const push of due)
      await tx.execute({
        sql: "UPDATE notification_pushes SET attempts=attempts+1,next_attempt_at=? WHERE notification_id=? AND subscription_id=?",
        args: [now + 60_000, push.notification_id, push.subscription_id],
      });
    return due;
  });
}

export async function deliverPushNotifications(env: Env, now = Date.now()) {
  const vapidDetails = vapid(env);
  if (!vapidDetails) return { sent: 0 };
  const due = await claim(env, now);
  const results = await Promise.all(
    due.map(async (push) => {
      try {
        await sendNotification(
          { endpoint: push.endpoint, keys: { p256dh: push.p256dh, auth: push.auth } },
          JSON.stringify({
            id: push.notification_id,
            title: push.title,
            body: push.message,
            url: notificationPath(push.type),
          }),
          { vapidDetails, TTL: EXPIRES_AFTER / 1000, timeout: 4000, urgency: "high" }
        );
        return "SENT";
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        return status === 404 || status === 410 ? "GONE" : "RETRY";
      }
    })
  );
  for (const [index, result] of results.entries()) {
    const { notification_id, subscription_id } = due[index];
    if (result === "SENT")
      await env.CLIENT.execute({
        sql: "DELETE FROM notification_pushes WHERE notification_id=? AND subscription_id=?",
        args: [notification_id, subscription_id],
      });
    // The browser dropped this subscription; its other messages go with it.
    if (result === "GONE")
      await env.CLIENT.execute({
        sql: "DELETE FROM push_subscriptions WHERE id=?",
        args: [subscription_id],
      });
  }
  return { sent: results.filter((result) => result === "SENT").length };
}
