import { useFormatters } from "../../lib/appSettings";
import { resolveGoalAppearance } from "../../lib/goalCustomization";
import { useT } from "../../lib/i18n";
import { clampPctForCss } from "../../lib/money";
import type { GoalMetrics } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface ActiveGoalsCardProps {
  goals: GoalMetrics[];
  staggerIndex?: number;
}

export function ActiveGoalsCard({ goals, staggerIndex }: ActiveGoalsCardProps) {
  const fmt = useFormatters();
  const t = useT();

  return (
    <DashboardCard title={t("dash.goals")} staggerIndex={staggerIndex}>
      {goals.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-subtle">
          All goals completed.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11px] xl:text-xs">
            <thead>
              <tr className="border-b border-hairline text-[10px] font-medium uppercase tracking-wider text-subtle">
                <th className="pb-2 pr-1 text-left">Goal</th>
                <th className="px-1 pb-2 text-right">Target</th>
                <th className="px-1 pb-2 text-center">Deadline</th>
                <th className="px-1 pb-2 text-center">Progress</th>
                <th className="pb-2 pl-1 text-right">Remaining</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {goals.map((goal) => {
                const appearance = resolveGoalAppearance(goal);
                const Icon = appearance.icon;
                return (
                  <tr key={goal.id} className="text-ink transition hover:bg-surface-hover/50">
                    <td className="max-w-[115px] py-2 pr-1 font-medium xl:max-w-[135px]">
                      <div className="flex items-center gap-2" title={goal.name}>
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${appearance.color.bgClass} ${appearance.color.textClass}`}
                        >
                          <Icon className="h-3.5 w-3.5 stroke-[1.85]" />
                        </span>
                        <span className="truncate">{goal.name}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-1 py-2 text-right tabular-nums">
                      {fmt.cop(goal.target_cop)}
                    </td>
                    <td className="whitespace-nowrap px-1 py-2 text-center text-[10px] text-muted tabular-nums">
                      {fmt.date(goal.deadline)}
                    </td>
                    <td className="px-1 py-2">
                      <div
                        className="mx-auto h-2 w-14 overflow-hidden rounded-full bg-surface-3 xl:w-16"
                        title={fmt.pct(goal.progress_pct, 1)}
                        aria-label={`${goal.name} progress ${fmt.pct(goal.progress_pct, 1)}`}
                      >
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-500 ease-[var(--ease-emphasized)]"
                          style={{ width: clampPctForCss(goal.progress_pct) }}
                        />
                      </div>
                    </td>
                    <td className="whitespace-nowrap py-2 pl-1 text-right text-muted tabular-nums">
                      {fmt.cop(goal.remaining_cop)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </DashboardCard>
  );
}
