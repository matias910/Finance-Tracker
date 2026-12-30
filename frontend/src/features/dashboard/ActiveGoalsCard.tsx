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
          <table className="w-full border-collapse text-[11px] xl:text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] font-semibold text-slate-400 xl:text-[11px]">
                <th className="py-1.5 pr-1 text-left">Goal</th>
                <th className="px-1 py-1.5 text-right">Target</th>
                <th className="px-1 py-1.5 text-center">Deadline</th>
                <th className="px-1 py-1.5 text-center">Progress</th>
                <th className="py-1.5 pl-1 text-right">Remaining</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/40">
              {goals.map((goal) => (
                <tr key={goal.id} className="text-slate-200 transition hover:bg-slate-800/30">
                  <td
                    className="max-w-[84px] truncate py-1.5 pr-1 font-medium xl:max-w-[110px]"
                    title={goal.name}
                  >
                    {goal.name}
                  </td>
                  <td className="whitespace-nowrap px-1 py-1.5 text-right tabular-nums">
                    {formatCop(goal.target_cop)}
                  </td>
                  <td className="whitespace-nowrap px-1 py-1.5 text-center text-[10px] text-slate-400 tabular-nums">
                    {goal.deadline.replace(/-/g, "/")}
                  </td>
                  <td className="px-1 py-1.5">
                    <div
                      className="mx-auto h-2.5 w-11 overflow-hidden rounded-sm bg-slate-200/85 xl:h-3 xl:w-16"
                      title={`${formatPct(goal.progress_pct, 1)}`}
                      aria-label={`${goal.name} progress ${formatPct(goal.progress_pct, 1)}`}
                    >
                      <div
                        className="h-full bg-emerald-400 transition-all"
                        style={{ width: clampPctForCss(goal.progress_pct) }}
                      />
                    </div>
                  </td>
                  <td className="whitespace-nowrap py-1.5 pl-1 text-right tabular-nums">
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
