import { clampPctForCss, formatCop, formatPct, isNegativeMoney } from "../../lib/money";
import type { PeriodCashFlow } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface PeriodCashFlowCardProps {
  cashFlow: PeriodCashFlow;
}

export function PeriodCashFlowCard({ cashFlow }: PeriodCashFlowCardProps) {
  const savingsNegative = isNegativeMoney(cashFlow.period_savings_cop);
  const rateNegative = isNegativeMoney(cashFlow.savings_rate_pct);

  return (
    <DashboardCard title="Period Cash Flow">
      <div className="grid flex-1 grid-cols-2 gap-2.5">
        {/* Row 1 */}
        <div className="flex flex-col justify-between rounded-md border border-slate-800/80 bg-[#141a18] p-2.5">
          <span className="text-[11px] text-slate-400">Income</span>
          <span className="mt-1 text-right text-sm font-bold text-emerald-400 tabular-nums sm:text-base">
            {formatCop(cashFlow.income_cop)}
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-md border border-slate-800/80 bg-[#141a18] p-2.5">
          <span className="text-[11px] text-slate-400">Savings Rate</span>
          <span
            className={`mt-1 text-right text-sm font-bold tabular-nums sm:text-base ${
              rateNegative ? "text-rose-400" : "text-emerald-400"
            }`}
          >
            {formatPct(cashFlow.savings_rate_pct, 2)}
          </span>
        </div>

        {/* Row 2 */}
        <div className="flex flex-col justify-between rounded-md border border-slate-800/80 bg-[#191416] p-2.5">
          <span className="text-[11px] text-slate-400">Expenses</span>
          <span className="mt-1 text-right text-sm font-bold text-rose-400 tabular-nums sm:text-base">
            {formatCop(cashFlow.expenses_cop)}
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-md border border-slate-800/80 bg-[#13191d] p-2.5">
          <span className="text-[11px] text-slate-400">Transactions</span>
          <span className="mt-1 text-right text-sm font-bold text-slate-100 tabular-nums sm:text-base">
            {cashFlow.transaction_count}
          </span>
        </div>

        {/* Row 3 */}
        <div className="flex flex-col justify-between rounded-md border border-slate-800/80 bg-[#141a18] p-2.5">
          <span className="text-[11px] text-slate-400">Period Savings</span>
          <span
            className={`mt-1 text-right text-sm font-bold tabular-nums sm:text-base ${
              savingsNegative ? "text-rose-400" : "text-emerald-400"
            }`}
          >
            {formatCop(cashFlow.period_savings_cop)}
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-md border border-slate-800/80 bg-[#13191d] p-2.5">
          <span className="text-[11px] text-slate-400">Saved vs. Spent</span>
          <div className="mt-1.5">
            <div
              className="flex h-3 w-full overflow-hidden rounded-sm bg-slate-800"
              title={`Saved ${cashFlow.saved_share_pct}% / Spent ${cashFlow.spent_share_pct}%`}
              aria-label={`Saved ${cashFlow.saved_share_pct}%, Spent ${cashFlow.spent_share_pct}%`}
            >
              <div
                className="bg-emerald-400 transition-all"
                style={{ width: clampPctForCss(cashFlow.saved_share_pct) }}
              />
              <div
                className="bg-rose-500/85 transition-all"
                style={{ width: clampPctForCss(cashFlow.spent_share_pct) }}
              />
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-slate-400 tabular-nums">
              <span className="text-emerald-400">{cashFlow.saved_share_pct}%</span>
              <span className="text-rose-400">{cashFlow.spent_share_pct}%</span>
            </div>
          </div>
        </div>
      </div>
    </DashboardCard>
  );
}
