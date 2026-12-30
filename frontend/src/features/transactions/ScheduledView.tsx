import { type FormEvent, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Check, Pause, Pencil, Play, SkipForward, Trash2, X } from "lucide-react";

import { ModalPortal, useAnimatedPresence, useTransactionFeedback } from "../../components/motion";
import { MoneyDisplay } from "../../components/ui/MoneyDisplay";
import { api, ApiError } from "../../lib/api";
import { useFormatters } from "../../lib/appSettings";
import { getCategoryIconBadge } from "../../lib/categoryIcons";
import { useT, type TranslationKey } from "../../lib/i18n";
import { invalidateFinanceData } from "../../lib/queryKeys";
import type {
  Account,
  Currency,
  GoalMetrics,
  ScheduledFrequency,
  ScheduledListResponse,
  ScheduledOccurrence,
  ScheduledOccurrenceConfirmPayload,
  ScheduledPostingMode,
  ScheduledTransaction,
  ScheduledTransactionType,
  ScheduledWritePayload,
  TransactionCategories,
} from "../../lib/types";

interface ScheduledViewProps {
  data: ScheduledListResponse | undefined;
  isLoading: boolean;
  accounts: Account[];
  goals: GoalMetrics[];
  categories: TransactionCategories;
  liveFxRate: string | null;
  isOffline: boolean;
  createModalOpen: boolean;
  onCloseCreateModal: () => void;
}

const FREQ_OPTIONS: { value: ScheduledFrequency; key: TranslationKey }[] = [
  { value: "monthly", key: "sched.freq.monthly" },
  { value: "semimonthly", key: "sched.freq.semimonthly" },
  { value: "biweekly", key: "sched.freq.biweekly" },
  { value: "weekly", key: "sched.freq.weekly" },
  { value: "yearly", key: "sched.freq.yearly" },
  { value: "once", key: "sched.freq.once" },
];

const FREQ_LABEL_KEY: Record<ScheduledFrequency, TranslationKey> = {
  once: "sched.freq.once",
  weekly: "sched.freq.weekly",
  biweekly: "sched.freq.biweekly",
  semimonthly: "sched.freq.semimonthly",
  monthly: "sched.freq.monthly",
  yearly: "sched.freq.yearly",
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function signedRuleAmount(
  txnType: ScheduledTransactionType,
  amount: string,
  currency: Currency,
  formatMoneyFn: (raw: string, currency: Currency) => string,
): { text: string; toneClass: string } {
  const formatted = formatMoneyFn(amount, currency);
  if (txnType === "Income") {
    return { text: `+${formatted}`, toneClass: "text-positive" };
  }
  if (txnType === "Expense") {
    return { text: `-${formatted}`, toneClass: "text-expense" };
  }
  return { text: formatted, toneClass: "text-ink" };
}

function cadenceSummary(rule: ScheduledTransaction, t: (key: TranslationKey) => string): string {
  const base = t(FREQ_LABEL_KEY[rule.frequency]);
  if (rule.frequency === "monthly" && rule.day_of_month) {
    return `${base} · ${rule.day_of_month}`;
  }
  if (rule.frequency === "semimonthly" && rule.day_of_month && rule.second_day_of_month) {
    const [d1, d2] = [rule.day_of_month, rule.second_day_of_month].sort((a, b) => a - b);
    return `${base} · ${d1} & ${d2}`;
  }
  return base;
}

export function ScheduledView({
  data,
  isLoading,
  accounts,
  goals,
  categories,
  liveFxRate,
  isOffline,
  createModalOpen,
  onCloseCreateModal,
}: ScheduledViewProps) {
  const queryClient = useQueryClient();
  const fmt = useFormatters();
  const t = useT();
  const { emitTransaction } = useTransactionFeedback();

  const [editingRule, setEditingRule] = useState<ScheduledTransaction | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<ScheduledOccurrence | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScheduledTransaction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const formModalOpen = createModalOpen || editingRule !== null;

  const createMutation = useMutation({
    mutationFn: (payload: ScheduledWritePayload) => api.createScheduled(payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Partial<ScheduledWritePayload> }) =>
      api.updateScheduled(id, payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteScheduled(id),
    onSuccess: () => {
      setDeleteTarget(null);
      return invalidateFinanceData(queryClient);
    },
  });

  const confirmMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: ScheduledOccurrenceConfirmPayload }) =>
      api.confirmScheduledOccurrence(id, payload),
    onSuccess: (result) => {
      setConfirmTarget(null);
      if (result?.transaction) {
        emitTransaction(result.transaction, goals);
      }
      return invalidateFinanceData(queryClient);
    },
  });

  const skipMutation = useMutation({
    mutationFn: (id: number) => api.skipScheduledOccurrence(id),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const rules = useMemo(() => data?.rules ?? [], [data?.rules]);
  const pendingOccurrences = useMemo(
    () => data?.pending_occurrences ?? [],
    [data?.pending_occurrences],
  );

  const activeRules = useMemo(() => rules.filter((r) => r.is_active), [rules]);
  const inactiveRules = useMemo(() => rules.filter((r) => !r.is_active), [rules]);

  const handleToggleActive = async (rule: ScheduledTransaction) => {
    setActionError(null);
    try {
      await updateMutation.mutateAsync({
        id: rule.id,
        payload: { is_active: !rule.is_active },
      });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.detail : "Failed to update scheduled rule.");
    }
  };

  const handleSkip = async (occ: ScheduledOccurrence) => {
    setActionError(null);
    try {
      await skipMutation.mutateAsync(occ.id);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.detail : "Failed to skip occurrence.");
    }
  };

  const handleCloseForm = () => {
    setEditingRule(null);
    onCloseCreateModal();
  };

  const deletePresence = useAnimatedPresence(deleteTarget !== null, 200);

  return (
    <div className="space-y-5">
      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-2xl bg-expense-soft px-4 py-3 text-xs text-expense"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
            className="rounded-full p-1 hover:bg-black/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Due for Confirmation */}
      {pendingOccurrences.length > 0 && (
        <section className="space-y-2.5" aria-label={t("sched.section.due")}>
          <div className="flex items-center gap-2 px-1">
            <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
            <h2 className="text-xs font-semibold tracking-wide text-ink uppercase">
              {t("sched.section.due")}
            </h2>
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-soft px-1.5 text-[11px] font-semibold text-accent tabular-nums">
              {pendingOccurrences.length}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {pendingOccurrences.map((occ) => {
              const signed = signedRuleAmount(
                occ.transaction_type,
                occ.amount,
                occ.currency,
                fmt.money,
              );
              const badge = getCategoryIconBadge(occ.category, occ.transaction_type);
              const Icon = badge.icon;
              const accountLabel =
                occ.from_account_name && occ.to_account_name
                  ? `${occ.from_account_name} → ${occ.to_account_name}`
                  : (occ.from_account_name ?? occ.to_account_name ?? "—");

              return (
                <div
                  key={occ.id}
                  className="glass-surface flex flex-col justify-between gap-3 rounded-2xl p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${badge.bgClass} ${badge.textClass}`}
                      >
                        <Icon className="h-4 w-4 stroke-[1.85]" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-ink">
                          {occ.rule_name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted">
                          <span className="tabular-nums">
                            {t("sched.dueOn")} {fmt.date(occ.scheduled_date)}
                          </span>
                          <span className="text-subtle">·</span>
                          <span className="truncate">{accountLabel}</span>
                          {occ.category && (
                            <>
                              <span className="text-subtle">·</span>
                              <span className="truncate">{occ.category}</span>
                            </>
                          )}
                          {occ.goal_name && (
                            <>
                              <span className="text-subtle">·</span>
                              <span className="text-accent">{occ.goal_name}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 text-sm font-semibold tabular-nums ${signed.toneClass}`}
                    >
                      <MoneyDisplay value={signed.text} />
                    </span>
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={isOffline || skipMutation.isPending}
                      title={isOffline ? t("common.offlineDisabled") : t("sched.skip")}
                      onClick={() => void handleSkip(occ)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3.5 py-1.5 text-xs font-medium text-muted transition hover:bg-surface-3 hover:text-ink active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      {t("sched.skip")}
                    </button>
                    <button
                      type="button"
                      disabled={isOffline}
                      title={isOffline ? t("common.offlineDisabled") : t("sched.confirm")}
                      onClick={() => setConfirmTarget(occ)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Check className="h-3.5 w-3.5 stroke-[2.25]" />
                      {t("sched.confirm")}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Loading / Empty */}
      {isLoading && (
        <div className="glass-surface rounded-2xl px-4 py-10 text-center text-xs text-muted">
          {t("sched.loading")}
        </div>
      )}

      {!isLoading && rules.length === 0 && (
        <div className="glass-surface flex flex-col items-center justify-center gap-2 rounded-3xl px-6 py-12 text-center">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-2 text-muted">
            <CalendarClock className="h-5 w-5" />
          </span>
          <p className="max-w-sm text-xs text-muted">{t("sched.empty")}</p>
        </div>
      )}

      {/* Active Rules */}
      {activeRules.length > 0 && (
        <section className="space-y-2" aria-label={t("sched.section.active")}>
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">
              {t("sched.section.active")}
            </h2>
            <span className="text-[11px] text-subtle tabular-nums">
              {activeRules.length}{" "}
              {activeRules.length === 1 ? t("sched.ruleSingular") : t("sched.rulesCount")}
            </span>
          </div>

          <div className="glass-surface divide-y divide-hairline overflow-hidden rounded-2xl">
            {activeRules.map((rule) => (
              <ScheduledRuleRow
                key={rule.id}
                rule={rule}
                isOffline={isOffline}
                isToggling={updateMutation.isPending}
                onEdit={() => setEditingRule(rule)}
                onToggleActive={() => void handleToggleActive(rule)}
                onDelete={() => setDeleteTarget(rule)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Paused & Completed Rules */}
      {inactiveRules.length > 0 && (
        <section className="space-y-2" aria-label={t("sched.section.paused")}>
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">
              {t("sched.section.paused")}
            </h2>
            <span className="text-[11px] text-subtle tabular-nums">
              {inactiveRules.length}{" "}
              {inactiveRules.length === 1 ? t("sched.ruleSingular") : t("sched.rulesCount")}
            </span>
          </div>

          <div className="overflow-hidden rounded-2xl bg-surface/75 divide-y divide-hairline">
            {inactiveRules.map((rule) => (
              <ScheduledRuleRow
                key={rule.id}
                rule={rule}
                isOffline={isOffline}
                isToggling={updateMutation.isPending}
                onEdit={() => setEditingRule(rule)}
                onToggleActive={() => void handleToggleActive(rule)}
                onDelete={() => setDeleteTarget(rule)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Create / Edit Rule Modal */}
      <ScheduledRuleFormModal
        key={editingRule ? `edit-${editingRule.id}` : createModalOpen ? "new-open" : "closed"}
        open={formModalOpen}
        editingRule={editingRule}
        accounts={accounts}
        goals={goals}
        categories={categories}
        isOffline={isOffline}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
        onClose={handleCloseForm}
        onSubmit={async (payload) => {
          if (editingRule) {
            await updateMutation.mutateAsync({ id: editingRule.id, payload });
          } else {
            await createMutation.mutateAsync(payload);
          }
          handleCloseForm();
        }}
      />

      {/* Confirm Occurrence Review Modal */}
      <ConfirmOccurrenceModal
        key={confirmTarget ? `confirm-${confirmTarget.id}` : "confirm-closed"}
        occurrence={confirmTarget}
        liveFxRate={liveFxRate}
        isOffline={isOffline}
        isSubmitting={confirmMutation.isPending}
        onClose={() => setConfirmTarget(null)}
        onConfirm={async (payload) => {
          if (!confirmTarget) return;
          await confirmMutation.mutateAsync({ id: confirmTarget.id, payload });
        }}
      />

      {/* Delete Rule Modal */}
      {deletePresence.mounted && deleteTarget && (
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("sched.deleteTitle")}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <div
              onClick={() => setDeleteTarget(null)}
              className={`fixed inset-0 bg-black/60 backdrop-blur-[2px] transition-opacity duration-200 ${
                deletePresence.state === "open" ? "opacity-100" : "opacity-0"
              }`}
              aria-hidden="true"
            />
            <div
              className={`glass-modal relative z-10 w-full max-w-md rounded-3xl p-6 transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
                deletePresence.state === "open" ? "scale-100 opacity-100" : "scale-95 opacity-0"
              }`}
            >
              <h3 className="text-base font-semibold text-ink">{t("sched.deleteTitle")}</h3>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                <strong className="text-ink">{deleteTarget.name}</strong> —{" "}
                {t("sched.deleteWarning")}
              </p>

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="rounded-full bg-surface-2 px-4 py-2 text-xs font-medium text-muted transition hover:text-ink"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  disabled={isOffline || deleteMutation.isPending}
                  onClick={() => void deleteMutation.mutateAsync(deleteTarget.id)}
                  className="rounded-full bg-expense px-4 py-2 text-xs font-medium text-white transition hover:opacity-90 disabled:opacity-45"
                >
                  {t("common.delete")}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}

interface ScheduledRuleRowProps {
  rule: ScheduledTransaction;
  isOffline: boolean;
  isToggling: boolean;
  onEdit: () => void;
  onToggleActive: () => void;
  onDelete: () => void;
}

function ScheduledRuleRow({
  rule,
  isOffline,
  isToggling,
  onEdit,
  onToggleActive,
  onDelete,
}: ScheduledRuleRowProps) {
  const fmt = useFormatters();
  const t = useT();

  const signed = signedRuleAmount(rule.transaction_type, rule.amount, rule.currency, fmt.money);
  const badge = getCategoryIconBadge(rule.category, rule.transaction_type);
  const Icon = badge.icon;
  const accountLabel =
    rule.from_account_name && rule.to_account_name
      ? `${rule.from_account_name} → ${rule.to_account_name}`
      : (rule.from_account_name ?? rule.to_account_name ?? "—");

  const isCompleted = !rule.is_active && rule.next_run_date === null;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition hover:bg-surface-hover/50 ${
        !rule.is_active ? "opacity-75" : ""
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${badge.bgClass} ${badge.textClass}`}
        >
          <Icon className="h-4 w-4 stroke-[1.85]" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium text-ink">{rule.name}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                rule.posting_mode === "auto"
                  ? "bg-accent-soft text-accent"
                  : "bg-surface-2 text-muted"
              }`}
            >
              {rule.posting_mode === "auto" ? t("sched.mode.auto") : t("sched.mode.confirm")}
            </span>
            {!rule.is_active && (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-subtle">
                {isCompleted ? t("sched.completedBadge") : t("sched.pausedBadge")}
              </span>
            )}
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted">
            <span>{cadenceSummary(rule, t)}</span>
            <span className="text-subtle">·</span>
            <span className="truncate">{accountLabel}</span>
            {rule.category && (
              <>
                <span className="text-subtle">·</span>
                <span className="truncate">{rule.category}</span>
              </>
            )}
            {rule.goal_name && (
              <>
                <span className="text-subtle">·</span>
                <span className="text-accent">{rule.goal_name}</span>
              </>
            )}
            {rule.is_active && rule.next_run_date && (
              <>
                <span className="text-subtle">·</span>
                <span className="tabular-nums">
                  {t("sched.nextDue")} {fmt.date(rule.next_run_date)}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <span className={`text-sm font-semibold tabular-nums ${signed.toneClass}`}>
          <MoneyDisplay value={signed.text} />
        </span>

        <div className="inline-flex items-center gap-0.5">
          {!isCompleted && (
            <button
              type="button"
              disabled={isOffline || isToggling}
              title={
                isOffline
                  ? t("common.offlineDisabled")
                  : rule.is_active
                    ? t("sched.pause")
                    : t("sched.resume")
              }
              aria-label={`${rule.is_active ? "Pause" : "Resume"} ${rule.name}`}
              onClick={onToggleActive}
              className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
            >
              {rule.is_active ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? t("common.offlineDisabled") : t("sched.editRule")}
            aria-label={`Edit ${rule.name}`}
            onClick={onEdit}
            className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-accent disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? t("common.offlineDisabled") : t("common.delete")}
            aria-label={`Delete ${rule.name}`}
            onClick={onDelete}
            className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-expense disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

interface ConfirmOccurrenceModalProps {
  occurrence: ScheduledOccurrence | null;
  liveFxRate: string | null;
  isOffline: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (payload: ScheduledOccurrenceConfirmPayload) => Promise<void>;
}

function ConfirmOccurrenceModal({
  occurrence,
  liveFxRate,
  isOffline,
  isSubmitting,
  onClose,
  onConfirm,
}: ConfirmOccurrenceModalProps) {
  const t = useT();
  const presence = useAnimatedPresence(occurrence !== null, 200);

  const [amount, setAmount] = useState(occurrence?.amount ?? "");
  const [date, setDate] = useState(occurrence?.scheduled_date ?? todayIso());
  const [fxRate, setFxRate] = useState(occurrence?.fx_rate ?? "");
  const [description, setDescription] = useState(occurrence?.description ?? "");
  const [error, setError] = useState<string | null>(null);

  if (!presence.mounted || !occurrence) {
    return null;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const payload: ScheduledOccurrenceConfirmPayload = {
        amount: amount.trim() || undefined,
        date: date || undefined,
        description: description.trim() || undefined,
      };
      if (occurrence.currency === "USD" && fxRate.trim()) {
        payload.fx_rate = fxRate.trim();
      }
      await onConfirm(payload);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to confirm scheduled transaction.");
    }
  };

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("sched.confirmTitle")}
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <div
          onClick={onClose}
          className={`fixed inset-0 bg-black/60 backdrop-blur-[2px] transition-opacity duration-200 ${
            presence.state === "open" ? "opacity-100" : "opacity-0"
          }`}
          aria-hidden="true"
        />
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className={`glass-modal relative z-10 w-full max-w-md space-y-4 rounded-3xl p-6 transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
            presence.state === "open" ? "scale-100 opacity-100" : "scale-95 opacity-0"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-ink">{t("sched.confirmTitle")}</h3>
              <p className="mt-0.5 text-xs text-muted">{occurrence.rule_name}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-full p-1 text-muted hover:bg-surface-hover hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="text-xs text-muted">{t("sched.confirmHint")}</p>

          {error && (
            <div role="alert" className="rounded-xl bg-expense-soft px-3 py-2 text-xs text-expense">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted">
                {t("sched.field.amount")} ({occurrence.currency})
              </span>
              <input
                type="text"
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted">{t("sched.field.date")}</span>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </label>
          </div>

          {occurrence.currency === "USD" && (
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-muted">{t("sched.field.fxRate")}</span>
              <input
                type="text"
                inputMode="decimal"
                placeholder={liveFxRate ? `Live: ${liveFxRate}` : "e.g. 4200"}
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
              />
              <span className="block text-[11px] text-subtle">{t("sched.field.fxRateHint")}</span>
            </label>
          )}

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-muted">{t("sched.field.description")}</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-surface-2 px-4 py-2 text-xs font-medium text-muted transition hover:text-ink"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={isOffline || isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover disabled:opacity-45"
            >
              <Check className="h-3.5 w-3.5" />
              {isSubmitting ? t("sched.posting") : t("sched.confirmSubmit")}
            </button>
          </div>
        </form>
      </div>
    </ModalPortal>
  );
}

interface ScheduledRuleFormModalProps {
  open: boolean;
  editingRule: ScheduledTransaction | null;
  accounts: Account[];
  goals: GoalMetrics[];
  categories: TransactionCategories;
  isOffline: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: ScheduledWritePayload) => Promise<void>;
}

function ScheduledRuleFormModal({
  open,
  editingRule,
  accounts,
  goals,
  categories,
  isOffline,
  isSubmitting,
  onClose,
  onSubmit,
}: ScheduledRuleFormModalProps) {
  const t = useT();
  const presence = useAnimatedPresence(open, 200);

  const activeAccounts = useMemo(() => accounts.filter((a) => a.is_active), [accounts]);
  const defaultAccount = activeAccounts[0] ?? accounts[0] ?? null;

  const [txnType, setTxnType] = useState<ScheduledTransactionType>(
    editingRule?.transaction_type ?? "Expense",
  );
  const [name, setName] = useState(editingRule?.name ?? "");
  const [fromAccountId, setFromAccountId] = useState<string>(
    editingRule?.from_account
      ? String(editingRule.from_account)
      : defaultAccount
        ? String(defaultAccount.id)
        : "",
  );
  const [toAccountId, setToAccountId] = useState<string>(
    editingRule?.to_account
      ? String(editingRule.to_account)
      : defaultAccount
        ? String(defaultAccount.id)
        : "",
  );
  const [category, setCategory] = useState(editingRule?.category ?? "");
  const [goalId, setGoalId] = useState<string>(editingRule?.goal ? String(editingRule.goal) : "");
  const [description, setDescription] = useState(editingRule?.description ?? "");
  const [amount, setAmount] = useState(editingRule?.amount ?? "");
  const [fxRate, setFxRate] = useState(editingRule?.fx_rate ?? "");
  const [frequency, setFrequency] = useState<ScheduledFrequency>(
    editingRule?.frequency ?? "monthly",
  );
  const [dayOfMonth, setDayOfMonth] = useState<string>(
    editingRule?.day_of_month ? String(editingRule.day_of_month) : "15",
  );
  const [secondDayOfMonth, setSecondDayOfMonth] = useState<string>(
    editingRule?.second_day_of_month ? String(editingRule.second_day_of_month) : "30",
  );
  const [startDate, setStartDate] = useState(editingRule?.start_date ?? todayIso());
  const [endDate, setEndDate] = useState(editingRule?.end_date ?? "");
  const [postingMode, setPostingMode] = useState<ScheduledPostingMode>(
    editingRule?.posting_mode ?? "confirm",
  );
  const [error, setError] = useState<string | null>(null);

  const selectedFromAccount = useMemo(
    () => accounts.find((a) => String(a.id) === fromAccountId) ?? null,
    [accounts, fromAccountId],
  );
  const selectedToAccount = useMemo(
    () => accounts.find((a) => String(a.id) === toAccountId) ?? null,
    [accounts, toAccountId],
  );

  const derivedCurrency: Currency =
    txnType === "Income"
      ? (selectedToAccount?.currency ?? "COP")
      : (selectedFromAccount?.currency ?? "COP");

  const transferDestAccounts = useMemo(() => {
    if (!selectedFromAccount) return activeAccounts;
    return activeAccounts.filter(
      (a) => a.id !== selectedFromAccount.id && a.currency === selectedFromAccount.currency,
    );
  }, [activeAccounts, selectedFromAccount]);

  const categorySuggestions =
    txnType === "Income" ? categories.income : txnType === "Expense" ? categories.expense : [];

  if (!presence.mounted) {
    return null;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const payload: ScheduledWritePayload = {
      name: name.trim(),
      transaction_type: txnType,
      from_account: txnType === "Income" ? null : fromAccountId ? Number(fromAccountId) : null,
      to_account: txnType === "Expense" ? null : toAccountId ? Number(toAccountId) : null,
      category: txnType === "Transfer" ? "" : category.trim(),
      goal: goalId ? Number(goalId) : null,
      description: description.trim(),
      amount: amount.trim(),
      currency: derivedCurrency,
      fx_rate: derivedCurrency === "USD" && fxRate.trim() ? fxRate.trim() : null,
      frequency,
      day_of_month:
        frequency === "monthly" || frequency === "semimonthly" || frequency === "yearly"
          ? dayOfMonth
            ? Number(dayOfMonth)
            : null
          : null,
      second_day_of_month:
        frequency === "semimonthly" && secondDayOfMonth ? Number(secondDayOfMonth) : null,
      start_date: startDate,
      end_date: endDate.trim() || null,
      posting_mode: postingMode,
    };

    try {
      await onSubmit(payload);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to save scheduled rule.");
    }
  };

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingRule ? t("sched.editRule") : t("sched.newRule")}
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <div
          onClick={onClose}
          className={`fixed inset-0 bg-black/60 backdrop-blur-[2px] transition-opacity duration-200 ${
            presence.state === "open" ? "opacity-100" : "opacity-0"
          }`}
          aria-hidden="true"
        />
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className={`glass-modal relative z-10 max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-3xl p-6 transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
            presence.state === "open" ? "scale-100 opacity-100" : "scale-95 opacity-0"
          }`}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-ink">
              {editingRule ? t("sched.editRule") : t("sched.newRule")}
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-full p-1 text-muted hover:bg-surface-hover hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {error && (
            <div role="alert" className="rounded-xl bg-expense-soft px-3 py-2 text-xs text-expense">
              {error}
            </div>
          )}

          {/* Type Selector */}
          <div className="grid grid-cols-3 gap-1.5 rounded-full bg-surface-2 p-1">
            {(["Expense", "Income", "Transfer"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => {
                  setTxnType(option);
                  if (option === "Transfer" && selectedFromAccount) {
                    const firstDest = activeAccounts.find(
                      (a) =>
                        a.id !== selectedFromAccount.id &&
                        a.currency === selectedFromAccount.currency,
                    );
                    if (firstDest) setToAccountId(String(firstDest.id));
                  }
                }}
                className={`rounded-full py-1.5 text-xs font-medium transition ${
                  txnType === option ? "bg-surface text-ink shadow-xs" : "text-muted hover:text-ink"
                }`}
              >
                {option}
              </button>
            ))}
          </div>

          {/* Name & Amount */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted">{t("sched.field.name")}</span>
              <input
                type="text"
                required
                placeholder={t("sched.field.namePlaceholder")}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted">
                {t("sched.field.amount")} ({derivedCurrency})
              </span>
              <input
                type="text"
                inputMode="decimal"
                required
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </label>
          </div>

          {/* Accounts */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(txnType === "Expense" || txnType === "Transfer") && (
              <label className="space-y-1 text-xs">
                <span className="font-medium text-muted">{t("sched.field.fromAccount")}</span>
                <select
                  required
                  value={fromAccountId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setFromAccountId(nextId);
                    if (txnType === "Transfer") {
                      const nextFrom = accounts.find((a) => String(a.id) === nextId);
                      if (nextFrom) {
                        const validDest = activeAccounts.find(
                          (a) => a.id !== nextFrom.id && a.currency === nextFrom.currency,
                        );
                        setToAccountId(validDest ? String(validDest.id) : "");
                      }
                    }
                  }}
                  className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                >
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.currency})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {(txnType === "Income" || txnType === "Transfer") && (
              <label className="space-y-1 text-xs">
                <span className="font-medium text-muted">{t("sched.field.toAccount")}</span>
                <select
                  required
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                >
                  {(txnType === "Transfer" ? transferDestAccounts : activeAccounts).map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.currency})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {txnType !== "Transfer" && (
              <label className="space-y-1 text-xs">
                <span className="font-medium text-muted">{t("sched.field.category")}</span>
                <input
                  type="text"
                  required
                  list="sched-category-options"
                  placeholder={t("sched.field.categoryPlaceholder")}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                />
                <datalist id="sched-category-options">
                  {categorySuggestions.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </label>
            )}
          </div>

          {/* Goal & Optional Description */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted">{t("sched.field.goal")}</span>
              <select
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              >
                <option value="">{t("sched.field.noGoal")}</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.currency})
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted">{t("sched.field.description")}</span>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              />
            </label>
          </div>

          {/* Optional Preset FX Rate for USD */}
          {derivedCurrency === "USD" && (
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-muted">{t("sched.field.fxRate")}</span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 4200"
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
              />
              <span className="block text-[11px] text-subtle">{t("sched.field.fxRateHint")}</span>
            </label>
          )}

          {/* Frequency & Day(s) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted">{t("sched.field.frequency")}</span>
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as ScheduledFrequency)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              >
                {FREQ_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.key)}
                  </option>
                ))}
              </select>
            </label>

            {(frequency === "monthly" || frequency === "yearly" || frequency === "semimonthly") && (
              <label className="space-y-1 text-xs">
                <span className="font-medium text-muted">
                  {frequency === "semimonthly"
                    ? t("sched.field.firstDay")
                    : t("sched.field.dayOfMonth")}
                </span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  required
                  value={dayOfMonth}
                  onChange={(e) => setDayOfMonth(e.target.value)}
                  className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
                />
              </label>
            )}

            {frequency === "semimonthly" && (
              <label className="space-y-1 text-xs">
                <span className="font-medium text-muted">{t("sched.field.secondDay")}</span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  required
                  value={secondDayOfMonth}
                  onChange={(e) => setSecondDayOfMonth(e.target.value)}
                  className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
                />
              </label>
            )}
          </div>

          {/* Start & End Date */}
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted">{t("sched.field.startDate")}</span>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted">{t("sched.field.endDate")}</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </label>
          </div>

          {/* Posting Mode Toggle */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-muted">
              {t("sched.field.postingMode")}
            </span>
            <div className="grid grid-cols-2 gap-1.5 rounded-full bg-surface-2 p-1">
              <button
                type="button"
                onClick={() => setPostingMode("confirm")}
                className={`rounded-full py-1.5 text-xs font-medium transition ${
                  postingMode === "confirm"
                    ? "bg-surface text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                {t("sched.mode.confirmLabel")}
              </button>
              <button
                type="button"
                onClick={() => setPostingMode("auto")}
                className={`rounded-full py-1.5 text-xs font-medium transition ${
                  postingMode === "auto"
                    ? "bg-surface text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                {t("sched.mode.autoLabel")}
              </button>
            </div>
            <p className="text-[11px] text-subtle">
              {postingMode === "auto" ? t("sched.mode.autoHint") : t("sched.mode.confirmHint")}
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-surface-2 px-4 py-2 text-xs font-medium text-muted transition hover:text-ink"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={isOffline || isSubmitting}
              className="rounded-full bg-accent px-5 py-2 text-xs font-medium text-white transition hover:bg-accent-hover disabled:opacity-45"
            >
              {editingRule ? t("sched.saveChanges") : t("sched.createRule")}
            </button>
          </div>
        </form>
      </div>
    </ModalPortal>
  );
}
