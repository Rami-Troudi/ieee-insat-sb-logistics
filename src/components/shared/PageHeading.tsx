import type { ReactNode } from "react";

export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="eyebrow mb-2 max-sm:hidden">{eyebrow}</div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[32px] sm:leading-[40px]">
          {title}
        </h1>
        <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground max-sm:hidden">
          {description}
        </p>
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}
