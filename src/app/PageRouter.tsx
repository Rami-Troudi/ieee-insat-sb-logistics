import { Suspense } from "react";
import { lazyPage } from "@/lib/updates";
import { useLocation } from "react-router-dom";

import { EmptyState } from "@/components/shared/FeedbackStates";
import { LoadingState } from "@/components/shared/LoadingState";
import { type Notify } from "@/lib/notice";

import { type OpenAuth, type User } from "@/app/types";
import { AccessGate } from "@/components/auth/AccessGate";
import Catalogue from "@/pages/Catalogue";

const borrowerPages = {
  SelectionPage: () => import("@/pages/SelectionPage"),
  MyReservations: () => import("@/pages/MyReservations"),
};
const boardPages = {
  BoardDashboard: () => import("@/pages/BoardDashboard"),
  BoardReservations: () => import("@/pages/BoardReservations"),
  BoardScan: () => import("@/components/BoardScan"),
  BoardInventory: () => import("@/pages/BoardInventory"),
  BoardKits: () => import("@/pages/BoardKits"),
  BoardStatistics: () => import("@/pages/BoardStatistics"),
  BoardCalendar: () => import("@/components/BoardCalendar"),
  BoardChapters: () => import("@/pages/BoardChapters"),
  Accounts: () => import("@/pages/Accounts"),
  AuditLog: () => import("@/pages/AuditLog"),
};
const SelectionPage = lazyPage(borrowerPages.SelectionPage);
const MyReservations = lazyPage(borrowerPages.MyReservations);
const BoardDashboard = lazyPage(boardPages.BoardDashboard);
const BoardReservations = lazyPage(boardPages.BoardReservations);
const BoardScan = lazyPage(boardPages.BoardScan);
const BoardInventory = lazyPage(boardPages.BoardInventory);
const BoardKits = lazyPage(boardPages.BoardKits);
const BoardStatistics = lazyPage(boardPages.BoardStatistics);
const BoardCalendar = lazyPage(boardPages.BoardCalendar);
const BoardChapters = lazyPage(boardPages.BoardChapters);
const Accounts = lazyPage(boardPages.Accounts);
const AuditLog = lazyPage(boardPages.AuditLog);

/** Borrowers never download the Board's pages. */
export function preloadPages(board: boolean) {
  for (const load of Object.values(board ? { ...borrowerPages, ...boardPages } : borrowerPages))
    // A failure here costs nothing: opening the page tries again and reports it.
    load().catch(() => undefined);
}

type PageRouterProps = {
  user: User | null;
  boardAccess: boolean;
  cart: Record<string, number>;
  setCart: (next: Record<string, number>) => void;
  setNotice: Notify;
  pendingCount: number;
  onQueueChange: () => void;
  onOpenAuth: OpenAuth;
  onCloseAuth: () => void;
  start: string;
  end: string;
  setStart: (value: string) => void;
  setEnd: (value: string) => void;
};

export function PageRouter(props: PageRouterProps) {
  return (
    <Suspense
      fallback={
        <div className="py-16">
          <LoadingState message="Opening the page…" />
        </div>
      }
    >
      <Page {...props} />
    </Suspense>
  );
}

function Page(props: PageRouterProps) {
  const { pathname, search } = useLocation();
  const route = pathname.replace(/\/$/, "") || "/app";
  const params = new URLSearchParams(search);
  const gate = { user: props.user, onOpenAuth: props.onOpenAuth, onCloseAuth: props.onCloseAuth };

  if (route === "/board/scan" && !props.boardAccess)
    return <AccessGate {...gate} staff title="Board credentials required" />;
  if (route.startsWith("/board") && !props.boardAccess)
    return <AccessGate {...gate} staff title="Board access required" />;

  switch (route) {
    case "/app":
    case "/app/equipment":
      return (
        <Catalogue
          guest={!props.user}
          onOpenAuth={props.onOpenAuth}
          cart={props.cart}
          setCart={props.setCart}
          start={props.start}
          end={props.end}
          setStart={props.setStart}
          setEnd={props.setEnd}
        />
      );
    case "/app/selection":
    case "/app/cart":
      return (
        <SelectionPage
          cart={props.cart}
          setCart={props.setCart}
          user={props.user}
          setNotice={props.setNotice}
          onOpenAuth={() => props.onOpenAuth("SIGN_IN")}
          start={props.start}
          end={props.end}
          setStart={props.setStart}
          setEnd={props.setEnd}
        />
      );
    case "/app/reservations":
      return props.user ? (
        <MyReservations setCart={props.setCart} setNotice={props.setNotice} />
      ) : (
        <AccessGate {...gate} title="Sign in to view your reservations" />
      );
    case "/board":
      return <BoardDashboard pendingCount={props.pendingCount} />;
    case "/board/reservations":
      return <BoardReservations setNotice={props.setNotice} onQueueChange={props.onQueueChange} />;
    case "/board/calendar":
      return <BoardCalendar />;
    case "/board/inventory":
      return <BoardInventory setNotice={props.setNotice} />;
    case "/board/kits":
      return <BoardKits setNotice={props.setNotice} />;
    case "/board/statistics":
      return <BoardStatistics />;
    case "/board/chapters":
      return <BoardChapters setNotice={props.setNotice} />;
    case "/board/scan":
      return <BoardScan initialToken={params.get("token") ?? ""} setNotice={props.setNotice} />;
    case "/board/accounts":
      return props.user?.role === "SUPERADMIN" ? (
        <Accounts setNotice={props.setNotice} />
      ) : (
        <AccessGate {...gate} staff title="Superadmin role required" />
      );
    case "/board/audit":
      return <AuditLog />;
    default:
      return (
        <div className="py-16">
          <EmptyState
            title="Page not found"
            description="The requested page does not exist or has been moved."
            actionLabel="Return to catalogue"
            onAction={() => window.location.assign("/app/equipment")}
          />
        </div>
      );
  }
}
