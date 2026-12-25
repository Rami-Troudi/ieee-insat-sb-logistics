import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserRouter, useLocation, useNavigate } from "react-router-dom";
import { AlertCircle, CheckCircle2, X } from "lucide-react";

import { DesktopSidebar } from "@/components/shared/DesktopSidebar";
import { TopBar } from "@/components/shared/TopBar";
import { MobileBottomNav } from "@/components/shared/MobileBottomNav";
import { Sky } from "@/components/shared/Sky";
import { LoadingState } from "@/components/shared/LoadingState";
import { BorrowerAuthModal, type AuthMode } from "@/components/auth/BorrowerAuthModal";
import { LiveContext, useLiveChanges } from "@/lib/live";
import { readDraft } from "@/lib/account-draft";
import { usePageChange } from "@/lib/navigation";
import { useNotice } from "@/lib/notice";
import { forgetThisPhone } from "@/lib/phone-app";
import { readSelection, storeSelection } from "@/lib/selection-storage";
import { api, forgetAnswers, post } from "@/lib/api";
import { cn } from "@/lib/utils";

import { type OpenAuth, type User } from "@/app/types";
import { dateInput, initialStart, isoFromInput } from "@/lib/reservation-window";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { PageRouter, preloadPages } from "@/app/PageRouter";

function AppFrame() {
  const [user, setUser] = useState<User | null>(null);
  const [identityLoaded, setIdentityLoaded] = useState(false);
  const [auth, setAuth] = useState<{ open: boolean; mode: AuthMode; title: string }>({
    open: false,
    mode: "SIGN_IN",
    title: "",
  });
  const openAuth = useCallback<OpenAuth>(
    (mode, title = "Sign in to reserve") => setAuth({ open: true, mode, title }),
    []
  );
  const closeAuth = useCallback(() => setAuth((current) => ({ ...current, open: false })), []);
  const live = useLiveChanges(user?.id);
  const [cart, setCart] = useState<Record<string, number>>(() => {
    try {
      return readSelection(sessionStorage);
    } catch {
      return {};
    }
  });
  const startInitial = useMemo(() => initialStart(), []);
  const [start, setStart] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem("sb-reservation-window");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          typeof parsed?.start === "string" &&
          typeof parsed?.end === "string" &&
          isoFromInput(parsed.start) &&
          isoFromInput(parsed.end)
        )
          return parsed.start;
      }
    } catch {
      /* Fall back to the default reservation window. */
    }
    return dateInput(startInitial);
  });
  const [end, setEnd] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem("sb-reservation-window");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          typeof parsed?.start === "string" &&
          typeof parsed?.end === "string" &&
          isoFromInput(parsed.start) &&
          isoFromInput(parsed.end)
        )
          return parsed.end;
      }
    } catch {
      /* Fall back to the default reservation window. */
    }
    return dateInput(startInitial.plus({ hours: 2 }));
  });

  useEffect(() => {
    try {
      sessionStorage.setItem("sb-reservation-window", JSON.stringify({ start, end }));
    } catch {
      /* Reservation selection still works if storage is unavailable. */
    }
  }, [start, end]);

  const location = useLocation();
  const { notice, notify: setNotice, mention, dismiss } = useNotice(location.pathname);
  const content = useRef<HTMLElement>(null);
  usePageChange(content);
  const navigate = useNavigate();
  const isBoardPath = location.pathname.startsWith("/board");
  const boardAccess = user?.role === "BOARD" || user?.role === "SUPERADMIN";
  const cartCount = Object.values(cart).reduce((sum, quantity) => sum + quantity, 0);

  useEffect(() => {
    try {
      storeSelection(sessionStorage, cart);
    } catch {
      /* Storage may be disabled. */
    }
  }, [cart]);

  const refreshUser = useCallback(async () => {
    try {
      const { user: current } = await api<{ user: User | null }>("/api/v1/me");
      setUser(current);
    } catch (error) {
      if (error instanceof Error) setNotice(error.message, "error");
    } finally {
      setIdentityLoaded(true);
    }
  }, [setNotice]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const [pendingCount, setPendingCount] = useState(0);
  const refreshPending = useCallback(() => {
    if (!boardAccess) return setPendingCount(0);
    api<{ pending: number }>("/api/v1/board/pending-count")
      .then(({ pending }) => setPendingCount(pending))
      .catch(() => {
        /* The badge is a hint; the queue itself reports errors. */
      });
  }, [boardAccess]);

  // Back from the mail app: a phone may have reloaded the page, so ask for the code again.
  useEffect(() => {
    if (identityLoaded && !user && readDraft()?.step === "CODE") openAuth("SIGN_IN");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens
  }, [identityLoaded]);

  // The other pages are fetched while nothing else happens, so opening one is immediate.
  useEffect(() => {
    if (!identityLoaded) return;
    const timer = window.setTimeout(() => preloadPages(boardAccess), 1500);
    return () => window.clearTimeout(timer);
  }, [identityLoaded, boardAccess]);

  // The count of waiting requests is fresh on every page, and when something changes.
  useEffect(() => {
    refreshPending();
  }, [location.pathname, refreshPending, live]);

  useEffect(() => {
    const tokenPath = location.pathname.match(/^\/scan\/([a-f0-9]{64})$/i);
    if (tokenPath) navigate(`/board/scan?token=${tokenPath[1]}`, { replace: true });
  }, [location.pathname, navigate]);

  const handleSignOut = async () => {
    await forgetThisPhone();
    try {
      await api("/api/v1/auth/sign-out", post());
    } catch {
      // The sign-in is still valid on the server, so do not pretend otherwise.
      return setNotice("You are still signed in. Check your internet, then try again.", "error");
    }
    // A full load, so nothing of this person stays in memory.
    window.location.assign("/app/equipment");
  };

  return (
    <LiveContext.Provider value={live}>
      <div className="app-shell flex min-h-dvh text-foreground antialiased selection:bg-primary/20">
        <a
          href="#content"
          onClick={(e) => {
            e.preventDefault();
            content.current?.focus();
          }}
          className="sr-only z-[70] rounded-full bg-primary text-sm font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:px-5 focus:py-3"
        >
          Skip to content
        </a>

        {/* Persistent Desktop Sidebar (dark for the Board in both themes) */}
        <DesktopSidebar
          isBoard={isBoardPath}
          user={user}
          pendingCount={pendingCount}
          onCreateAccount={() => openAuth("CREATE")}
          onSignOut={handleSignOut}
        />

        {/* Main Column Pane */}
        <div className="flex-1 flex flex-col min-w-0 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:pb-0">
          <TopBar
            isBoard={isBoardPath}
            user={user}
            cartCount={cartCount}
            onOpenAuth={() => openAuth("SIGN_IN")}
            onSignOut={handleSignOut}
            onArrival={mention}
          />

          {/* Fixed, so the message is seen wherever the page is scrolled, also above a dialog */}
          <div role="status" aria-live="polite" data-notice>
            {notice && (
              <div
                key={notice.text}
                role={notice.error ? "alert" : undefined}
                className={cn(
                  "pointer-events-auto fixed inset-x-4 top-[4.75rem] z-[60] mx-auto flex max-w-md items-center gap-3 rounded-xl border bg-card py-2 pl-4 pr-2 shadow-elevation animate-in fade-in slide-in-from-top-2 duration-200",
                  notice.error ? "border-destructive" : "border-primary/40"
                )}
              >
                {notice.error ? (
                  <AlertCircle className="h-5 w-5 shrink-0 text-destructive" />
                ) : (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-primary" />
                )}
                <span className="flex-1 text-sm font-medium text-foreground">{notice.text}</span>
                <button
                  type="button"
                  onClick={dismiss}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="Dismiss"
                >
                  <X size={18} />
                </button>
              </div>
            )}
          </div>

          <main id="content" ref={content} tabIndex={-1} className="flex-1 min-w-0 outline-none">
            {!identityLoaded ? (
              <div className="py-16">
                <LoadingState message="Loading your workspace…" />
              </div>
            ) : (
              <div key={location.pathname} className="page-enter">
                <ErrorBoundary>
                  <PageRouter
                    user={user}
                    boardAccess={Boolean(boardAccess)}
                    cart={cart}
                    setCart={setCart}
                    setNotice={setNotice}
                    pendingCount={pendingCount}
                    onQueueChange={refreshPending}
                    onOpenAuth={openAuth}
                    onCloseAuth={closeAuth}
                    start={start}
                    end={end}
                    setStart={setStart}
                    setEnd={setEnd}
                  />
                </ErrorBoundary>
              </div>
            )}
          </main>
        </div>

        {/* Mobile Bottom Navigation */}
        <MobileBottomNav
          isBoard={isBoardPath}
          cartCount={cartCount}
          pendingCount={pendingCount}
          user={user}
        />

        {/* The one place to sign in or to create a borrower account */}
        <BorrowerAuthModal
          isOpen={auth.open}
          onClose={closeAuth}
          initialMode={auth.mode}
          title={auth.title}
          onSuccess={({ name, created }) => {
            forgetAnswers();
            void refreshUser();
            setNotice(
              created ? `Welcome, ${name}! Your account is ready.` : `Welcome back, ${name}.`
            );
          }}
        />
      </div>
    </LiveContext.Provider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Sky />
      <AppFrame />
    </BrowserRouter>
  );
}
