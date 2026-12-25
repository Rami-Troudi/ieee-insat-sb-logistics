import { useCallback, useEffect, useState } from "react";

export type Notify = (message: string, kind?: "error") => void;
type Notice = { text: string; error: boolean };

/** The one message at the top. Confirmations leave by themselves; errors wait to be read. */
export function useNotice(pathname: string) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const notify = useCallback<Notify>(
    (text, kind) => setNotice({ text, error: kind === "error" }),
    []
  );
  /** For news nobody asked for: it never replaces a message that is still being read. */
  const mention = useCallback(
    (text: string) => setNotice((current) => current ?? { text, error: false }),
    []
  );
  const dismiss = useCallback(() => setNotice(null), []);

  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = window.setTimeout(dismiss, 5000);
    return () => window.clearTimeout(timer);
  }, [notice, dismiss]);

  // An error belongs to the page it happened on.
  useEffect(() => setNotice((current) => (current?.error ? null : current)), [pathname]);

  return { notice, notify, mention, dismiss };
}
