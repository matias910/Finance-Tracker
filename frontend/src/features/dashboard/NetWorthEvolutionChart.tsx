import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatCop, formatShortAxisCop, formatUsd, toChartCoordinate } from "../../lib/money";
import type { MonthlyNetWorthPoint } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface NetWorthEvolutionChartProps {
  points: MonthlyNetWorthPoint[];
}

interface ChartPoint {
  label: string;
  value: number;
  net_worth_cop: string;
  cop_total: string;
  usd_total: string;
}

export function NetWorthEvolutionChart({ points }: NetWorthEvolutionChartProps) {
  const data: ChartPoint[] = points.map((p) => ({
    label: p.label,
    value: toChartCoordinate(p.net_worth_cop),
    net_worth_cop: p.net_worth_cop,
    cop_total: p.cop_total,
    usd_total: p.usd_total,
  }));

  return (
    <DashboardCard title="Net Worth Evolution">
      {data.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-10 text-xs text-slate-500">
          No historical data yet.
        </div>
      ) : (
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "#94a3b8", fontSize: 10 }}
                axisLine={{ stroke: "#334155" }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatShortAxisCop}
                tick={{ fill: "#94a3b8", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const pt = payload[0].payload as ChartPoint;
                  return (
                    <div className="rounded-md border border-slate-700 bg-[#0d1216] px-3 py-2 text-xs shadow-xl">
                      <div className="font-semibold text-slate-200">{pt.label}</div>
                      <div className="mt-1 font-bold text-blue-400 tabular-nums">
                        {formatCop(pt.net_worth_cop)}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400 tabular-nums">
                        COP: {formatCop(pt.cop_total)} · USD: {formatUsd(pt.usd_total)}
                      </div>
                    </div>
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke="#3b82f6"
                strokeWidth={2.25}
                dot={{ r: 3.5, fill: "#3b82f6", stroke: "#0d1216", strokeWidth: 1.5 }}
                activeDot={{ r: 5, fill: "#60a5fa" }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </DashboardCard>
  );
}
