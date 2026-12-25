import { PAGE_SIZE } from "@/shared/contracts";
type ApiError = { error?: { message?: string; code?: string } };
/**
 * The last answer of each address, kept only in the memory of this page. A page seen before opens
 * with it at once, while the fresh answer is on its way. Never written to the phone.
 */
const answers = new Map<string, unknown>();
const MAX_ANSWERS = 60;

export const remembered = <T>(path: string) => answers.get(path) as T | undefined;
export const forgetAnswers = () => answers.clear();

function remember(path: string, answer: unknown) {
  answers.delete(path);
  answers.set(path, answer);
  if (answers.size > MAX_ANSWERS) answers.delete(answers.keys().next().value!);
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const answer = await request<T>(path, init);
  if ((init.method ?? "GET") === "GET") remember(path, answer);
  return answer;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers, credentials: "same-origin" }).catch(
    (cause: Error) => {
      // A request the page itself gave up on is not a lost connection.
      if (cause.name === "AbortError") throw cause;
      throw new Error("No connection. Check your internet, then try again.");
    }
  );
  const body = (await response.json().catch(() => ({}))) as T & ApiError;
  if (!response.ok)
    throw new Error(
      body.error?.message ?? `Something went wrong (${response.status}). Please try again shortly.`
    );
  return body;
}
export async function allPages<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const result: T[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await request<T[]>(`${path}${path.includes("?") ? "&" : "?"}offset=${offset}`, {
      signal,
    });
    result.push(...page);
    if (page.length < PAGE_SIZE) {
      remember(path, result);
      return result;
    }
  }
}
export const post = (body?: unknown): RequestInit => ({
  method: "POST",
  body: JSON.stringify(body ?? {}),
});
export const patch = (body: unknown): RequestInit => ({
  method: "PATCH",
  body: JSON.stringify(body),
});
