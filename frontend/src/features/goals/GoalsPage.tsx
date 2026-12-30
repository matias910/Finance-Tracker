import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Pencil, Plus, Trash2, X } from "lucide-react";

import { ModalPortal, useAnimatedPresence } from "../../components/motion";
import { api, ApiError } from "../../lib/api";
import { useFormatters } from "../../lib/appSettings";
import { getGoalIconBadge } from "../../lib/categoryIcons";
import { useT } from "../../lib/i18n";
import { clampPctForCss, isZeroMoney } from "../../lib/money";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import type { Currency, GoalMetrics, GoalWritePayload } from "../../lib/types";
import { useIsMobile } from "../../lib/useIsMobile";
import { useOnlineStatus } from "../../lib/useOnlineStatus";

export function GoalsPage() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const isMobile = useIsMobile();
  const fmt = useFormatters();
  const t = useT();

  const [modalOpen, setModalOpen] = useState(false);
  const modalPresence = useAnimatedPresence(modalOpen, 220);
  const [editing, setEditing] = useState<GoalMetrics | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>("COP");
  const [deadline, setDeadline] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const goalsQuery = useQuery({
    queryKey: queryKeys.goals,
    queryFn: () => api.listGoals(),
  });

  const createMutation = useMutation({
    mutationFn: (payload: GoalWritePayload) => api.createGoal(payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Partial<GoalWritePayload> }) =>
      api.updateGoal(id, payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteGoal(id),
    onSuccess: () => {
      setActionError(null);
      return invalidateFinanceData(queryClient);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setActionError(err.detail);
      } else {
        setActionError("Unable to delete goal.");
      }
    },
  });

  const openCreate = () => {
    setEditing(null);
    setName("");
    setTargetAmount("");
    setCurrency("COP");
    setDeadline("");
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (goal: GoalMetrics) => {
    setEditing(goal);
    setName(goal.name);
    setTargetAmount(goal.target_amount);
    setCurrency(goal.currency);
    setDeadline(goal.deadline);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload: GoalWritePayload = {
      name: name.trim(),
      target_amount: targetAmount.trim(),
      currency,
      deadline,
    };

    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, payload });
      } else {
        await createMutation.mutateAsync(payload);
      }
      setModalOpen(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.detail);
      } else {
        setFormError("Failed to save goal.");
      }
    }
  };

  const goals = goalsQuery.data ?? [];
  const activeCount = goals.filter((g) => !isZeroMoney(g.remaining)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted tabular-nums">
          {goalsQuery.isLoading
            ? "Loading..."
            : `${goals.length} ${goals.length === 1 ? "goal" : "goals"} · ${activeCount} active`}
        </p>
        <button
          type="button"
          disabled={isOffline}
          title={isOffline ? "Available when online" : "Create new goal"}
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Plus className="h-3.5 w-3.5" />
          {t("goal.newGoal")}
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-xl border border-expense/30 bg-expense-soft px-4 py-2.5 text-xs text-expense"
        >
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Mobile Stacked Cards (< md) OR Desktop Table (md+) */}
      {isMobile ? (
        <div className="space-y-3">
          {goalsQuery.isLoading && (
            <div className="rounded-2xl bg-surface px-4 py-8 text-center text-xs text-muted">
              Loading goals...
            </div>
          )}

          {goals.map((goal) => {
            const completed = isZeroMoney(goal.remaining);
            const badge = getGoalIconBadge(goal.name);
            const Icon = badge.icon;
            return (
              <div
                key={goal.id}
                className={`rounded-2xl bg-surface p-4 transition-transform duration-150 active:scale-[0.99] ${
                  completed ? "opacity-75" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${badge.bgClass} ${badge.textClass}`}
                    >
                      <Icon className="h-4 w-4 stroke-[1.85]" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {completed && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-positive" />
                        )}
                        <h3 className="truncate text-sm font-semibold text-ink">{goal.name}</h3>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-muted tabular-nums">
                        <span>{fmt.date(goal.deadline)}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                            goal.currency === "USD"
                              ? "bg-info-soft text-info"
                              : "bg-positive-soft text-positive"
                          }`}
                        >
                          {goal.currency}
                        </span>
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-positive tabular-nums">
                    {fmt.pct(goal.progress_pct, 1)}
                  </span>
                </div>

                {/* Soft Rounded Pill Progress Bar */}
                <div className="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-surface-3">
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-500 ease-[var(--ease-emphasized)]"
                    style={{ width: clampPctForCss(goal.progress_pct) }}
                  />
                </div>

                {/* Reserved / Target / Remaining */}
                <div className="mt-3.5 grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <div className="text-subtle">Reserved</div>
                    <div className="mt-0.5 font-medium text-ink tabular-nums">
                      {fmt.money(goal.reserved, goal.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-subtle">Target</div>
                    <div className="mt-0.5 font-medium text-ink tabular-nums">
                      {fmt.money(goal.target_amount, goal.currency)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-subtle">Remaining</div>
                    <div className="mt-0.5 font-medium text-ink tabular-nums">
                      {fmt.money(goal.remaining, goal.currency)}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-hairline pt-2.5 text-[11px] text-muted">
                  <span className="tabular-nums">
                    Req. Monthly:{" "}
                    <strong className="font-semibold text-ink">
                      {fmt.money(goal.req_monthly, goal.currency)}
                    </strong>
                  </span>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => openEdit(goal)}
                      aria-label={`Edit goal ${goal.name}`}
                      className="rounded-full p-1.5 text-muted hover:bg-surface-hover hover:text-accent disabled:opacity-35"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => deleteMutation.mutate(goal.id)}
                      aria-label={`Delete goal ${goal.name}`}
                      className="rounded-full p-1.5 text-muted hover:bg-surface-hover hover:text-expense disabled:opacity-35"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-3xl bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-hairline bg-surface-2/60 text-[10px] font-medium uppercase tracking-[0.1em] text-muted">
                  <th className="px-4 py-3 text-left">Goal</th>
                  <th className="px-3 py-3 text-center">Currency</th>
                  <th className="px-3 py-3 text-right">Target</th>
                  <th className="px-3 py-3 text-right">Reserved</th>
                  <th className="px-3 py-3 text-right">Spent</th>
                  <th className="px-3 py-3 text-right">Progress</th>
                  <th className="px-3 py-3 text-right">Remaining</th>
                  <th className="px-3 py-3 text-center">%</th>
                  <th className="px-3 py-3 text-center">Deadline</th>
                  <th className="px-3 py-3 text-right">Req. Monthly</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {goalsQuery.isLoading && (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-muted">
                      Loading goals...
                    </td>
                  </tr>
                )}

                {goals.map((goal) => {
                  const completed = isZeroMoney(goal.remaining);
                  const badge = getGoalIconBadge(goal.name);
                  const Icon = badge.icon;
                  return (
                    <tr
                      key={goal.id}
                      className={`transition hover:bg-surface-hover/50 ${
                        completed ? "text-muted" : "text-ink"
                      }`}
                    >
                      <td className="px-4 py-3 font-medium">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${badge.bgClass} ${badge.textClass}`}
                          >
                            <Icon className="h-3.5 w-3.5 stroke-[1.85]" />
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            {completed && (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-positive" />
                            )}
                            {goal.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            goal.currency === "USD"
                              ? "bg-info-soft text-info"
                              : "bg-positive-soft text-positive"
                          }`}
                        >
                          {goal.currency}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {fmt.money(goal.target_amount, goal.currency)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {fmt.money(goal.reserved, goal.currency)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {fmt.money(goal.spent, goal.currency)}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-positive tabular-nums">
                        {fmt.money(goal.progress, goal.currency)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {fmt.money(goal.remaining, goal.currency)}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col items-center gap-1">
                          <div className="h-2.5 w-20 overflow-hidden rounded-full bg-surface-3">
                            <div
                              className="h-full rounded-full bg-accent transition-[width] duration-500 ease-[var(--ease-emphasized)]"
                              style={{ width: clampPctForCss(goal.progress_pct) }}
                            />
                          </div>
                          <span className="text-[10px] text-muted tabular-nums">
                            {fmt.pct(goal.progress_pct, 1)}
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-center text-muted tabular-nums">
                        {fmt.date(goal.deadline)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-ink tabular-nums">
                        {fmt.money(goal.req_monthly, goal.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isOffline}
                            title={isOffline ? "Available when online" : "Edit goal"}
                            onClick={() => openEdit(goal)}
                            aria-label={`Edit goal ${goal.name}`}
                            className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-accent disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isOffline}
                            title={isOffline ? "Available when online" : "Delete goal"}
                            onClick={() => deleteMutation.mutate(goal.id)}
                            aria-label={`Delete goal ${goal.name}`}
                            className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-expense disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalPresence.mounted && (
        <ModalPortal>
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
              modalPresence.state === "exiting" ? "pointer-events-none" : ""
            }`}
            role="dialog"
            aria-modal="true"
          >
            <div
              aria-hidden="true"
              onClick={() => setModalOpen(false)}
              className={`fixed inset-0 bg-black/65 backdrop-blur-xs transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
                modalPresence.state === "open" ? "opacity-100" : "opacity-0"
              }`}
            />
            <div
              className={`relative z-10 w-full max-w-md rounded-3xl border border-hairline-strong bg-surface p-6 shadow-2xl transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
                modalPresence.state === "open" ? "scale-100 opacity-100" : "scale-[0.96] opacity-0"
              }`}
            >
              <div className="flex items-center justify-between border-b border-hairline pb-3">
                <h2 className="text-base font-semibold text-ink">
                  {editing ? "Edit Goal" : "New Goal"}
                </h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close goal modal"
                  className="rounded-lg p-1 text-muted hover:bg-surface-hover hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mt-4 space-y-3.5 text-xs">
                <div>
                  <label className="mb-1 block text-muted" htmlFor="goal-name">
                    Goal Name
                  </label>
                  <input
                    id="goal-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-muted" htmlFor="goal-target">
                      Target Amount
                    </label>
                    <input
                      id="goal-target"
                      type="text"
                      inputMode="decimal"
                      required
                      value={targetAmount}
                      onChange={(e) => setTargetAmount(e.target.value)}
                      className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-muted" htmlFor="goal-currency">
                      Currency
                    </label>
                    <select
                      id="goal-currency"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value as Currency)}
                      className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
                    >
                      <option value="COP">COP</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-muted" htmlFor="goal-deadline">
                    Deadline
                  </label>
                  <input
                    id="goal-deadline"
                    type="date"
                    required
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
                  />
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-expense/30 bg-expense-soft px-3 py-2 text-xs text-expense"
                  >
                    {formError}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg border border-hairline-strong px-4 py-2 text-xs text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.97]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={createMutation.isPending || updateMutation.isPending}
                    className="rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:opacity-50"
                  >
                    {editing ? "Save Changes" : "Create Goal"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
