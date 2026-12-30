import type { CSSProperties, ReactNode } from "react";

interface DashboardCardProps {
  title: string;
  headerRight?: ReactNode;
  children: ReactNode;
  className?: string;
  staggerIndex?: number;
}

export function DashboardCard({
  title,
  headerRight,
  children,
  className = "",
  staggerIndex,
}: DashboardCardProps) {
  const staggerStyle: CSSProperties | undefined =
    staggerIndex !== undefined
      ? ({ "--stagger-delay": `${Math.min(staggerIndex * 30, 240)}ms` } as CSSProperties)
      : undefined;

  return (
    <section
      style={staggerStyle}
      className={`flex flex-col rounded-3xl bg-surface p-5 sm:p-6 ${
        staggerIndex !== undefined ? "motion-card-enter" : ""
      } ${className}`}
    >
      <header className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">{title}</h2>
        {headerRight && <div className="flex items-center">{headerRight}</div>}
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
    </section>
  );
}
