import { clampPctForCss, formatCop, formatPct } from "../../lib/money";
import type { GoalMetrics } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface ActiveGoalsCardProps {
  goals: GoalMetrics[];
}

export function ActiveGoalsCard({ goals }: ActiveGoalsCardProps) {
  return (
    <DashboardCard title="Goals">
      {goals.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-slate-500">
          All goals completed!
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                <th className="py-1.5 text-left">Goal</th>
                <th className="py-1.5 text-right">Target</th>
                <th className="py-1.5 text-center">Deadline</th>
                <th className="py-1.5 text-center">Progress</th>
                <th className="py-1.5 text-right">Remaining</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/40">
              {goals.map((goal) => (
                <tr key={goal.id} className="text-slate-200 transition hover:bg-slate-800/30">
                  <td className="py-2 pr-2 font-medium">{goal.name}</td>
                  <td className="py-2 px-1.5 text-right tabular-nums">
                    {formatCop(goal.target_cop)}
                  </td>
                  <td className="py-2 px-1.5 text-center text-[11px] text-slate-400 tabular-nums">
                    {goal.deadline.replace(/-/g, "/")}
                  </td>
                  <td className="py-2 px-2">
                    <div
                      className="mx-auto h-3 w-20 overflow-hidden rounded-sm bg-slate-200/85"
                      title={`${formatPct(goal.progress_pct, 1)}`}
                      aria-label={`${goal.name} progress ${formatPct(goal.progress_pct, 1)}`}
                    >
                      <div
                        className="h-full bg-emerald-400 transition-all"
                        style={{ width: clampPctForCss(goal.progress_pct) }}
                      />
                    </div>
                  </td>
                  <td className="py-2 pl-1.5 text-right tabular-nums">
                    {formatCop(goal.remaining_cop)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashboardCard>
  );
}
