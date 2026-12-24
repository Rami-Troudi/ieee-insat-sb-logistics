import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        destructive: "border-transparent bg-destructive text-destructive-foreground",
        outline: "text-foreground border-border bg-card",
        success: "border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]",
        warning: "border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning-text)]",
        danger: "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]",
        info: "border-[var(--info-border)] bg-[var(--info-bg)] text-[var(--info-text)]",
        // Semantic IEEE Reservation States
        pending: "border-[var(--neutral-border)] bg-[var(--neutral-bg)] text-[var(--neutral-text)]",
        approved: "border-[var(--info-border)] bg-[var(--info-bg)] text-[var(--info-text)]",
        borrowed:
          "border-[var(--borrowed-border)] bg-[var(--borrowed-bg)] text-[var(--borrowed-text)]",
        returned:
          "border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]",
        overdue: "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
