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
    <section
      className={`flex flex-col overflow-hidden rounded-lg border border-emerald-950/60 bg-[#101518] shadow-lg ${className}`}
    >
      <header className="flex items-center justify-between gap-2 bg-[#98d3ae] px-3 py-1.5 text-[#0b1610]">
        <h2 className="text-[11px] font-bold uppercase tracking-wider">{title}</h2>
        {headerRight && <div className="flex items-center">{headerRight}</div>}
      </header>
      <div className="flex flex-1 flex-col p-3">{children}</div>
    </section>
  );
}
