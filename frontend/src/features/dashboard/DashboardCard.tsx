import type { ReactNode } from "react";

interface DashboardCardProps {
  title: string;
  headerRight?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function DashboardCard({
  title,
  headerRight,
  children,
  className = "",
}: DashboardCardProps) {
  return (
    <section className={`flex flex-col rounded-3xl bg-surface p-5 sm:p-6 ${className}`}>
      <header className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">{title}</h2>
        {headerRight && <div className="flex items-center">{headerRight}</div>}
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
    </section>
  );
}
