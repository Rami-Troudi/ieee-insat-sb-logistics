import React from "react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  AlertTriangle,
  Info,
  RotateCcw,
} from "lucide-react";

export type DomainStatus =
  | "PENDING"
  | "APPROVED"
  | "PARTIALLY_APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "EXPIRED"
  | "WAITING"
  | "HANDED_OVER"
  | "ACTIVE"
  | "CLOSED"
  | "RETURNED"
  | "PARTIALLY_RETURNED"
  | "RETURN_REQUESTED"
  | "AVAILABLE"
  | "BORROWED"
  | "DAMAGED"
  | "MAINTENANCE"
  | "LOST"
  | "RETIRED"
  | "DUE_SOON"
  | "OVERDUE"
  | "COMPLETED"
  | string;

export interface StatusConfigItem {
  label: string;
  variant: NonNullable<BadgeProps["variant"]>;
  icon: React.ComponentType<{ className?: string }>;
  iconClass?: string;
  badgeClass?: string;
}

export const STATUS_CONFIG: Record<string, StatusConfigItem> = {
  DECLINED: { label: "Declined", variant: "danger", icon: XCircle },
  // --- 1. Pending ---
  PENDING: {
    label: "Pending",
    variant: "pending",
    icon: Clock,
  },
  WAITING: {
    label: "Waiting Handover",
    variant: "pending",
    icon: Clock,
  },

  // --- 2. Approved ---
  APPROVED: {
    label: "Approved",
    variant: "approved",
    icon: CheckCircle2,
  },
  PARTIALLY_APPROVED: {
    label: "Partially Approved",
    variant: "approved",
    icon: CheckCircle2,
  },

  // --- 3. Borrowed / Active ---
  ACTIVE: {
    label: "Borrowed",
    variant: "borrowed",
    icon: Info,
  },
  BORROWED: {
    label: "Borrowed",
    variant: "borrowed",
    icon: Info,
  },
  HANDED_OVER: {
    label: "Handed Over",
    variant: "borrowed",
    icon: CheckCircle2,
  },

  // --- 4. Returned / Completed ---
  RETURNED: {
    label: "Returned",
    variant: "returned",
    icon: CheckCircle2,
  },
  COMPLETED: {
    label: "Completed",
    variant: "returned",
    icon: CheckCircle2,
  },
  AVAILABLE: {
    label: "Available",
    variant: "returned",
    icon: CheckCircle2,
  },

  // --- 5. Overdue / Danger ---
  OVERDUE: {
    label: "Overdue",
    variant: "overdue",
    icon: AlertTriangle,
  },
  DAMAGED: {
    label: "Damaged",
    variant: "danger",
    icon: AlertCircle,
  },
  LOST: {
    label: "Lost",
    variant: "danger",
    icon: AlertCircle,
  },
  REJECTED: {
    label: "Declined",
    variant: "danger",
    icon: XCircle,
  },

  // --- 6. Cancelled / Muted Gray ---
  CANCELLED: {
    label: "Cancelled",
    variant: "pending",
    icon: XCircle,
  },
  CLOSED: {
    label: "Closed",
    variant: "pending",
    icon: XCircle,
  },
  EXPIRED: {
    label: "Expired",
    variant: "pending",
    icon: Clock,
  },
  RETIRED: {
    label: "Retired",
    variant: "pending",
    icon: XCircle,
  },

  // --- 7. Warnings / Transitions ---
  DUE_SOON: {
    label: "Due Soon",
    variant: "warning",
    icon: Clock,
  },
  MAINTENANCE: {
    label: "Maintenance",
    variant: "warning",
    icon: AlertTriangle,
  },
  PARTIALLY_RETURNED: {
    label: "Partially Returned",
    variant: "warning",
    icon: AlertTriangle,
  },
  RETURN_REQUESTED: {
    label: "Return Requested",
    variant: "warning",
    icon: RotateCcw,
  },
};

export interface StatusBadgeProps {
  status: DomainStatus;
  className?: string;
  showIcon?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className, showIcon = true }) => {
  const normalizedKey = (status || "").toUpperCase();
  const config = STATUS_CONFIG[normalizedKey] || {
    label: status ? status.replaceAll("_", " ") : "Unknown",
    variant: "outline" as const,
    icon: Info,
    iconClass: "text-muted-foreground",
  };

  const Icon = config.icon;

  return (
    <Badge
      variant={config.variant}
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-semibold select-none",
        config.badgeClass,
        className
      )}
    >
      {showIcon && <Icon className={cn("w-3.5 h-3.5 shrink-0 stroke-[2.25]", config.iconClass)} />}
      <span>{config.label}</span>
    </Badge>
  );
};
