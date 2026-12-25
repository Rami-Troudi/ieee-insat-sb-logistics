import { z } from "zod";
import type { CurrentUser, Env } from "./env";
import { DomainError } from "./security";

export type AppContext = { Bindings: Env; Variables: { actor: CurrentUser } };

export const isoTime = z
  .string()
  .refine(
    (value) => /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)),
    "Use an ISO timestamp with an explicit timezone."
  );

export const selectionItems = z
  .array(
    z.object({
      equipmentItemId: z.string().min(1),
      quantity: z.number().int().positive().max(100),
    })
  )
  .min(1)
  .max(40);

/** Reads and validates a JSON body, answering 400 with `message` when it does not match. */
export async function readBody<T>(
  request: { json: () => Promise<unknown> },
  schema: z.ZodType<T>,
  message: string
): Promise<T> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new DomainError(400, "VALIDATION", message);
  return parsed.data;
}

export function intervalFromQuery(params: URLSearchParams) {
  const pickup = params.get("pickupAt");
  const returns = params.get("returnAt");
  if (!pickup && !returns) return { pickupAt: Date.now(), returnAt: Date.now() + 60 * 60_000 };
  if (!isoTime.safeParse(pickup).success || !isoTime.safeParse(returns).success)
    throw new DomainError(400, "INVALID_TIME_RANGE", "Choose a valid pickup and return time.");
  const pickupAt = Date.parse(pickup!);
  const returnAt = Date.parse(returns!);
  if (pickupAt >= returnAt)
    throw new DomainError(
      400,
      "INVALID_TIME_RANGE",
      "Choose a pickup time before the return time."
    );
  return { pickupAt, returnAt };
}
