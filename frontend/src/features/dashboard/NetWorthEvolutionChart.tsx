import { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { prefersReducedMotion } from "../../components/motion";
import { useAppSettings, useFormatters } from "../../lib/appSettings";
import { useT } from "../../lib/i18n";
import { toChartCoordinate } from "../../lib/money";
import type { MonthlyNetWorthPoint } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const MONTHS_ES = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

interface NetWorthEvolutionChartProps {
  points: MonthlyNetWorthPoint[];
  staggerIndex?: number;
}

interface ChartPoint {
  label: string;
  tickLabel: string;
  value: number;
  net_worth_cop: string;
  cop_total: string;
  usd_total: string;
}

export function NetWorthEvolutionChart({ points, staggerIndex }: NetWorthEvolutionChartProps) {
  const fmt = useFormatters();
  const { language } = useAppSettings();
  const t = useT();
  const animate = !prefersReducedMotion();
  const data: ChartPoint[] = useMemo(() => {
    const months = language === "es" ? MONTHS_ES : MONTHS_EN;
    const hasMultipleYears = new Set(points.map((p) => p.year)).size > 1;
    return points.map((p, idx) => {
      const shortMonth = months[p.month - 1] ?? p.label;
      const showYear = hasMultipleYears && (idx === 0 || p.year !== points[idx - 1].year);
      const tickLabel = showYear ? `${shortMonth} '${String(p.year).slice(-2)}` : shortMonth;
      return {
        label: p.label,
        tickLabel,
        value: toChartCoordinate(p.net_worth_cop),
        net_worth_cop: p.net_worth_cop,
        cop_total: p.cop_total,
        usd_total: p.usd_total,
      };
    });
  }, [points, language]);

  return (
    <DashboardCard title={t("dash.netWorthEvolution")} staggerIndex={staggerIndex}>
      {data.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-10 text-xs text-subtle">
          No historical data yet.
        </div>
      ) : (
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 4 }}>
              <defs>
                <linearGradient id="nwEmeraldFade" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.26} />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
              <XAxis
                dataKey="tickLabel"
                interval={data.length <= 8 ? 0 : "preserveStartEnd"}
                padding={{ left: 12, right: 12 }}
                tick={{ fill: "var(--chart-axis)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v: number) => fmt.shortAxisCop(v)}
                tick={{ fill: "var(--chart-axis)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const pt = payload[0].payload as ChartPoint;
                  return (
                    <div className="rounded-2xl border border-hairline-strong bg-surface/90 px-3.5 py-2.5 text-xs shadow-lg backdrop-blur-md">
                      <div className="text-[11px] font-medium text-muted">{pt.label}</div>
                      <div className="mt-1 text-sm font-semibold text-ink tabular-nums">
                        {fmt.cop(pt.net_worth_cop)}
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-3 text-[10px] text-muted tabular-nums">
                        <span>COP {fmt.cop(pt.cop_total)}</span>
                        <span className="text-subtle">·</span>
                        <span>USD {fmt.usd(pt.usd_total)}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke="var(--accent)"
                strokeWidth={2}
                fill="url(#nwEmeraldFade)"
                isAnimationActive={animate}
                animationDuration={420}
                animationEasing="ease-out"
                dot={{ r: 3, fill: "var(--accent)", stroke: "var(--surface)", strokeWidth: 1.5 }}
                activeDot={{
                  r: 4.5,
                  fill: "var(--accent-hover)",
                  stroke: "var(--surface)",
                  strokeWidth: 1.5,
                }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </DashboardCard>
  );
}
