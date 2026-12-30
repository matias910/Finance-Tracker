import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Pencil, Plus, Trash2, X } from "lucide-react";

import { api, ApiError } from "../../lib/api";
import { clampPctForCss, formatMoney, formatPct, isZeroMoney } from "../../lib/money";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import type { Currency, GoalMetrics, GoalWritePayload } from "../../lib/types";

export function GoalsPage() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const [modalOpen, setModalOpen] = useState(false);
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-100">Goals</h1>
          <p className="text-xs text-slate-400">
            All active and completed savings goals in their native currency (COP or USD).
          </p>
        </div>
        <button
          type="button"
          disabled={isOffline}
          title={isOffline ? "Available when online" : "Create new goal"}
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Plus className="h-3.5 w-3.5" />
          New Goal
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-200 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#101518]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#141b1f] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="px-3 py-2.5 text-left">Goal</th>
                <th className="px-3 py-2.5 text-center">Currency</th>
                <th className="px-3 py-2.5 text-right">Target</th>
                <th className="px-3 py-2.5 text-right">Reserved</th>
                <th className="px-3 py-2.5 text-right">Spent</th>
                <th className="px-3 py-2.5 text-right">Progress</th>
                <th className="px-3 py-2.5 text-right">Remaining</th>
                <th className="px-3 py-2.5 text-center">%</th>
                <th className="px-3 py-2.5 text-center">Deadline</th>
                <th className="px-3 py-2.5 text-right">Req. Monthly</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {goalsQuery.isLoading && (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-400">
                    Loading goals...
                  </td>
                </tr>
              )}

              {goals.map((goal) => {
                const completed = isZeroMoney(goal.remaining);
                return (
                  <tr
                    key={goal.id}
                    className={`transition hover:bg-slate-800/30 ${
                      completed ? "text-slate-400" : "text-slate-200"
                    }`}
                  >
                    <td className="px-3 py-2.5 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        {completed && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        )}
                        {goal.name}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          goal.currency === "USD"
                            ? "bg-blue-500/15 text-blue-300"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {goal.currency}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatMoney(goal.target_amount, goal.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatMoney(goal.reserved, goal.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatMoney(goal.spent, goal.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-emerald-300 tabular-nums">
                      {formatMoney(goal.progress, goal.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatMoney(goal.remaining, goal.currency)}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-col items-center gap-1">
                        <div className="h-2 w-16 overflow-hidden rounded-sm bg-slate-700">
                          <div
                            className="h-full bg-emerald-400"
                            style={{ width: clampPctForCss(goal.progress_pct) }}
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 tabular-nums">
                          {formatPct(goal.progress_pct, 1)}
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-center text-slate-400 tabular-nums">
                      {goal.deadline}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-slate-100 tabular-nums">
                      {formatMoney(goal.req_monthly, goal.currency)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isOffline}
                          title={isOffline ? "Available when online" : "Edit goal"}
                          onClick={() => openEdit(goal)}
                          aria-label={`Edit goal ${goal.name}`}
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isOffline}
                          title={isOffline ? "Available when online" : "Delete goal"}
                          onClick={() => deleteMutation.mutate(goal.id)}
                          aria-label={`Delete goal ${goal.name}`}
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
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

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-[#111619] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-100">
                {editing ? "Edit Goal" : "New Goal"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close goal modal"
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-400" htmlFor="goal-name">
                  Goal Name
                </label>
                <input
                  id="goal-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-400" htmlFor="goal-target">
                    Target Amount
                  </label>
                  <input
                    id="goal-target"
                    type="text"
                    inputMode="decimal"
                    required
                    value={targetAmount}
                    onChange={(e) => setTargetAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-slate-400" htmlFor="goal-currency">
                    Currency
                  </label>
                  <select
                    id="goal-currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as Currency)}
                    className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 focus:border-emerald-400 focus:outline-none"
                  >
                    <option value="COP">COP</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-slate-400" htmlFor="goal-deadline">
                  Deadline
                </label>
                <input
                  id="goal-deadline"
                  type="date"
                  required
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
                />
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
                >
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending || updateMutation.isPending}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {editing ? "Save Changes" : "Create Goal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
