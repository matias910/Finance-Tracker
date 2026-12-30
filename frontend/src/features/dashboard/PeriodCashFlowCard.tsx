import { useFormatters } from "../../lib/appSettings";
import { useT } from "../../lib/i18n";
import { clampPctForCss, isNegativeMoney } from "../../lib/money";
import type { PeriodCashFlow } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface PeriodCashFlowCardProps {
  cashFlow: PeriodCashFlow;
  staggerIndex?: number;
}

export function PeriodCashFlowCard({ cashFlow, staggerIndex }: PeriodCashFlowCardProps) {
  const fmt = useFormatters();
  const t = useT();
  const savingsNegative = isNegativeMoney(cashFlow.period_savings_cop);
  const rateNegative = isNegativeMoney(cashFlow.savings_rate_pct);

  return (
    <DashboardCard title={t("dash.periodCashFlow")} staggerIndex={staggerIndex}>
      <div className="grid flex-1 grid-cols-2 gap-2.5">
        {/* Softly Tinted Income KPI Block */}
        <div className="flex flex-col justify-between rounded-2xl bg-positive-soft p-3.5">
          <span className="text-[11px] font-medium text-positive/85">Income</span>
          <span className="mt-1.5 text-right text-sm font-semibold text-positive tabular-nums sm:text-base">
            {fmt.cop(cashFlow.income_cop)}
          </span>
        </div>

        {/* Softly Tinted Expenses KPI Block */}
        <div className="flex flex-col justify-between rounded-2xl bg-expense-soft p-3.5">
          <span className="text-[11px] font-medium text-expense/85">Expenses</span>
          <span className="mt-1.5 text-right text-sm font-semibold text-expense tabular-nums sm:text-base">
            {fmt.cop(cashFlow.expenses_cop)}
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-2xl bg-surface-2 p-3.5">
          <span className="text-[11px] text-muted">Period Savings</span>
          <span
            className={`mt-1.5 text-right text-sm font-semibold tabular-nums sm:text-base ${
              savingsNegative ? "text-expense" : "text-positive"
            }`}
          >
            {fmt.cop(cashFlow.period_savings_cop)}
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-2xl bg-surface-2 p-3.5">
          <span className="text-[11px] text-muted">Savings Rate</span>
          <span
            className={`mt-1.5 text-right text-sm font-semibold tabular-nums sm:text-base ${
              rateNegative ? "text-expense" : "text-positive"
            }`}
          >
            {fmt.pct(cashFlow.savings_rate_pct, 2)}
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-2xl bg-surface-2 p-3.5">
          <span className="text-[11px] text-muted">Transactions</span>
          <span className="mt-1.5 text-right text-sm font-semibold text-ink tabular-nums sm:text-base">
            {cashFlow.transaction_count}
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-2xl bg-surface-2 p-3.5">
          <span className="text-[11px] text-muted">Saved vs. Spent</span>
          <div className="mt-2">
            <div
              className="flex h-2 w-full overflow-hidden rounded-full bg-track"
              title={`Saved ${cashFlow.saved_share_pct}% / Spent ${cashFlow.spent_share_pct}%`}
              aria-label={`Saved ${cashFlow.saved_share_pct}%, Spent ${cashFlow.spent_share_pct}%`}
            >
              <div
                className="bg-positive transition-[width] duration-500 ease-[var(--ease-emphasized)]"
                style={{ width: clampPctForCss(cashFlow.saved_share_pct) }}
              />
              <div
                className="bg-expense transition-[width] duration-500 ease-[var(--ease-emphasized)]"
                style={{ width: clampPctForCss(cashFlow.spent_share_pct) }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[10px] text-muted tabular-nums">
              <span className="text-positive">{cashFlow.saved_share_pct}%</span>
              <span className="text-expense">{cashFlow.spent_share_pct}%</span>
            </div>
          </div>
        </div>
      </div>
    </DashboardCard>
  );
}
