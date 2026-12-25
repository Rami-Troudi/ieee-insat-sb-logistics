import { CheckCircle2, PackagePlus, QrCode } from "lucide-react";
import { order } from "@/lib/motion";

const steps = [
  { icon: PackagePlus, label: "Choose your equipment" },
  { icon: CheckCircle2, label: "The Board approves" },
  { icon: QrCode, label: "Show your QR to collect" },
];

/** How borrowing works, for people who are here for the first time. */
export function GuestSteps() {
  return (
    <ol aria-label="How it works" className="grid grid-cols-3 gap-2 sm:gap-3">
      {steps.map(({ icon: Icon, label }, index) => (
        <li
          key={label}
          style={order(index * 2)}
          className="reveal flex flex-col items-center gap-1.5 rounded-xl border border-border bg-card p-3 text-center text-xs font-semibold text-foreground sm:flex-row sm:gap-3 sm:text-left sm:text-sm"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Icon className="h-5 w-5" />
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}
