import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import {
  Boxes,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  Compass,
  FileClock,
  LayoutDashboard,
  MoreHorizontal,
  Package,
  PackageCheck,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Users,
} from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

interface MobileBottomNavProps {
  isBoard?: boolean;
  cartCount?: number;
  pendingCount?: number;
  user: { id: string; name: string; email: string; role: string } | null;
}

/** A light under the current tab that slides over when another one opens. */
function TabLight({ index, count }: { index: number; count: number }) {
  if (index < 0) return null;
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute -top-1 left-0 h-1 transition-transform duration-300 ease-out"
      style={{ width: `${100 / count}%`, transform: `translateX(${index * 100}%)` }}
    >
      <span className="mx-auto block h-full w-10 rounded-b-full bg-primary shadow-[0_2px_12px_hsl(var(--ring)/0.8)]" />
    </span>
  );
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  isBoard = false,
  cartCount = 0,
  pendingCount = 0,
  user,
}) => {
  const { pathname } = useLocation();
  // The catalogue also opens on the short address.
  const current = pathname === "/app" ? "/app/equipment" : pathname;
  const [sheetOpen, setSheetOpen] = useState(false);
  const hasBoardAccess = user?.role === "BOARD" || user?.role === "SUPERADMIN";

  if (!isBoard) {
    const memberTabs = [
      { name: "Equipment", path: "/app/equipment", icon: Compass },
      { name: "Selection", path: "/app/selection", icon: ShoppingBag, isCart: true },
      { name: "Reservations", path: "/app/reservations", icon: PackageCheck },
      ...(hasBoardAccess ? [{ name: "Board", path: "/board", icon: ShieldCheck }] : []),
    ];

    return (
      <nav
        className="bottom-nav lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-card border-t border-border px-2 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))] shadow-sm"
        aria-label="Mobile Navigation"
      >
        <div className="relative flex items-center justify-around h-14 max-w-md mx-auto">
          <TabLight
            index={memberTabs.findIndex((tab) => current.startsWith(tab.path))}
            count={memberTabs.length}
          />
          {memberTabs.map((tab) => {
            const isActive = current.startsWith(tab.path);
            const Icon = tab.icon;

            return (
              <Link
                key={tab.path}
                to={tab.path}
                className={cn(
                  "relative flex flex-col items-center justify-center w-full h-full min-h-[44px] rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  isActive
                    ? "text-primary font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
                aria-current={isActive ? "page" : undefined}
              >
                <div className="relative">
                  <Icon
                    data-selection-icon={tab.isCart || undefined}
                    className={cn("w-5 h-5", isActive ? "stroke-[2.5]" : "stroke-[1.75]")}
                  />
                  {tab.isCart && cartCount > 0 && (
                    <span
                      key={cartCount}
                      className="pop absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 bg-primary text-primary-foreground text-xs font-bold rounded-full flex items-center justify-center shadow-xs"
                    >
                      {cartCount}
                    </span>
                  )}
                </div>
                <span className="text-xs mt-1 leading-none">{tab.name}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

  // Board navigation (5 tabs with More drawer)
  const boardPrimaryTabs = [
    { name: "Overview", path: "/board", icon: LayoutDashboard },
    { name: "Queue", path: "/board/reservations", icon: ClipboardList },
    { name: "Scan", path: "/board/scan", icon: QrCode },
    { name: "Inventory", path: "/board/inventory", icon: Package },
  ];

  const boardMoreItems = [
    { name: "Calendar", path: "/board/calendar", icon: CalendarDays },
    { name: "Kits", path: "/board/kits", icon: Boxes },
    { name: "Chapters", path: "/board/chapters", icon: Users },
    { name: "Statistics", path: "/board/statistics", icon: ChartColumn },
    ...(user?.role === "SUPERADMIN"
      ? [{ name: "Accounts & Roles", path: "/board/accounts", icon: Users }]
      : []),
    { name: "Activity Log", path: "/board/audit", icon: FileClock },
  ];

  const isOpen = (path: string) =>
    path === "/board" ? current === path : current.startsWith(path);
  const isMoreActive = boardMoreItems.some((item) => current.startsWith(item.path));

  return (
    <nav
      className="bottom-nav lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-card border-t border-border px-2 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))] shadow-sm"
      aria-label="Board Mobile Navigation"
    >
      <div className="relative grid grid-cols-5 items-center justify-items-center h-14">
        <TabLight
          index={isMoreActive ? 4 : boardPrimaryTabs.findIndex((tab) => isOpen(tab.path))}
          count={5}
        />
        {boardPrimaryTabs.map((tab) => {
          const isActive = isOpen(tab.path);
          const Icon = tab.icon;

          return (
            <Link
              key={tab.path}
              to={tab.path}
              className={cn(
                "flex flex-col items-center justify-center w-full h-full min-h-[44px] rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                isActive
                  ? "text-primary font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
              aria-current={isActive ? "page" : undefined}
            >
              {tab.path === "/board/scan" ? (
                <span className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-primary bg-gradient-brand text-primary-foreground shadow-elevation">
                  <Icon className="h-6 w-6" />
                </span>
              ) : (
                <span className="relative">
                  <Icon className={cn("w-5 h-5", isActive ? "stroke-[2.5]" : "stroke-[1.75]")} />
                  {tab.path === "/board/reservations" && pendingCount > 0 && (
                    <span className="absolute -right-3 -top-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-bold text-destructive-foreground">
                      {pendingCount > 99 ? "99+" : pendingCount}
                      <span className="sr-only"> waiting</span>
                    </span>
                  )}
                </span>
              )}
              <span className="text-xs mt-1 leading-none">{tab.name}</span>
            </Link>
          );
        })}

        {/* 5th Tab: More Drawer */}
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetTrigger asChild>
            <button
              className={cn(
                "flex flex-col items-center justify-center w-full h-full min-h-[44px] rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                isMoreActive
                  ? "text-primary font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
              aria-label="More Board Options"
            >
              <MoreHorizontal className="w-5 h-5" />
              <span className="text-xs mt-1 leading-none">More</span>
            </button>
          </SheetTrigger>
          <SheetContent side="bottom" className="rounded-t-2xl">
            <SheetHeader className="pb-3 border-b border-border">
              <SheetTitle>Board Operations Menu</SheetTitle>
            </SheetHeader>
            <div className="grid grid-cols-1 gap-1 py-4 max-h-[60vh] overflow-y-auto">
              {boardMoreItems.map((item) => {
                const isActive = current.startsWith(item.path);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setSheetOpen(false)}
                    className={cn(
                      "flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium transition-colors min-h-[48px]",
                      isActive
                        ? "bg-primary text-primary-foreground font-semibold"
                        : "hover:bg-muted text-foreground"
                    )}
                  >
                    <Icon className="w-5 h-5" />
                    <span>{item.name}</span>
                  </Link>
                );
              })}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </nav>
  );
};
