const KEY = "sb-account-draft";
/** As long as a sign-in code is valid. */
const KEEP_MS = 10 * 60_000;

export type AccountDraft = {
  creating: boolean;
  step: "START" | "CODE" | "PROFILE";
  email: string;
  name: string;
  phone: string;
  membership: "IEEE" | "EXTERNAL";
};

/**
 * What was typed in the account form. People leave it to read the code in their mail, and a phone
 * may close the page meanwhile. It stays in this tab only, for ten minutes, without the code.
 */
export function readDraft(): AccountDraft | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as
      (AccountDraft & { savedAt: number }) | null;
    return saved && Date.now() - saved.savedAt < KEEP_MS ? saved : null;
  } catch {
    return null;
  }
}

export function saveDraft(draft: AccountDraft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch {
    /* The form works without it. */
  }
}

export function clearDraft() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* Nothing was kept. */
  }
}
