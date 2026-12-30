import type { CSSProperties, ReactNode } from "react";

interface DashboardCardProps {
  title: string;
  headerRight?: ReactNode;
  children: ReactNode;
  className?: string;
  staggerIndex?: number;
  ambientGlow?: boolean;
}

export function DashboardCard({
  title,
  headerRight,
  children,
  className = "",
  staggerIndex,
  ambientGlow = false,
}: DashboardCardProps) {
  const staggerStyle: CSSProperties | undefined =
    staggerIndex !== undefined
      ? ({ "--stagger-delay": `${Math.min(staggerIndex * 30, 240)}ms` } as CSSProperties)
      : undefined;

  return (
    <section
      style={staggerStyle}
      className={`relative flex flex-col overflow-hidden rounded-3xl bg-surface p-5 sm:p-6 ${
        staggerIndex !== undefined ? "motion-card-enter" : ""
      } ${className}`}
    >
      {ambientGlow && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-36 opacity-[0.06] dark:opacity-[0.11]"
          style={{
            background:
              "radial-gradient(ellipse 75% 100% at 50% 0%, var(--accent), transparent 72%)",
          }}
        />
      )}
      <header className="relative z-10 mb-4 flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">{title}</h2>
        {headerRight && <div className="flex items-center">{headerRight}</div>}
      </header>
      <div className="relative z-10 flex flex-1 flex-col">{children}</div>
    </section>
  );
}
