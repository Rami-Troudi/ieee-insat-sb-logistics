import { afterEach, describe, expect, it, vi } from "vitest";
import { clearDraft, readDraft, saveDraft, type AccountDraft } from "../lib/account-draft";
import { api } from "../lib/api";

const draft: AccountDraft = {
  creating: true,
  step: "CODE",
  email: "nour@example.test",
  name: "Nour",
  phone: "98 765 432",
  membership: "IEEE",
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("the account form's draft", () => {
  it("comes back within ten minutes, and not after", () => {
    vi.useFakeTimers();
    saveDraft(draft);
    vi.advanceTimersByTime(9 * 60_000);
    expect(readDraft()).toMatchObject(draft);
    vi.advanceTimersByTime(60_000);
    expect(readDraft()).toBeNull();
  });

  it("is gone once the account exists, and ignores a damaged one", () => {
    saveDraft(draft);
    clearDraft();
    expect(readDraft()).toBeNull();
    sessionStorage.setItem("sb-account-draft", "{");
    expect(readDraft()).toBeNull();
  });
});

describe("what a failed request says", () => {
  const answer = (respond: () => Promise<Response>) => vi.stubGlobal("fetch", respond);

  it("names a lost connection instead of the browser's own error", async () => {
    answer(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(api("/x")).rejects.toThrow("No connection. Check your internet, then try again.");
  });

  it("leaves a request the page gave up on alone", async () => {
    answer(() => Promise.reject(new DOMException("stopped", "AbortError")));
    await expect(api("/x")).rejects.toMatchObject({ name: "AbortError" });
  });

  it("keeps the server's own words, and stays readable when there are none", async () => {
    answer(async () => Response.json({ error: { message: "Too late." } }, { status: 409 }));
    await expect(api("/x")).rejects.toThrow("Too late.");
    answer(async () => new Response("<html>", { status: 502 }));
    await expect(api("/x")).rejects.toThrow("Something went wrong (502).");
  });
});
