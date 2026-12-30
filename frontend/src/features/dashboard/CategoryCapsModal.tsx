import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";

import { ModalPortal, useAnimatedPresence } from "../../components/motion";
import { api, ApiError } from "../../lib/api";
import { useFormatters } from "../../lib/appSettings";
import { useT } from "../../lib/i18n";
import {
  formatDecimalInputDisplay,
  isZeroMoney,
  parseDecimalInputToApiString,
} from "../../lib/money";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import type { CategoryCap } from "../../lib/types";

interface CategoryCapsModalProps {
  open: boolean;
  onClose: () => void;
  isOffline?: boolean;
}

export function CategoryCapsModal({ open, onClose, isOffline = false }: CategoryCapsModalProps) {
  const { mounted, state } = useAnimatedPresence(open, 220);
  const queryClient = useQueryClient();
  const fmt = useFormatters();
  const t = useT();

  const [categoryInput, setCategoryInput] = useState("");
  const [limitInput, setLimitInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editLimitInput, setEditLimitInput] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const capsQuery = useQuery({
    queryKey: queryKeys.categoryCaps,
    queryFn: () => api.listCategoryCaps(),
    enabled: open,
  });

  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories,
    queryFn: () => api.transactionCategories(),
    enabled: open,
  });

  const upsertMutation = useMutation({
    mutationFn: (payload: { category: string; monthly_limit_cop: string }) =>
      api.upsertCategoryCap(payload),
    onSuccess: async () => {
      setCategoryInput("");
      setLimitInput("");
      setFormError(null);
      await invalidateFinanceData(queryClient);
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.detail : "Failed to save cap.");
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, monthly_limit_cop }: { id: number; monthly_limit_cop: string }) =>
      api.updateCategoryCap(id, { monthly_limit_cop }),
    onSuccess: async () => {
      setEditingId(null);
      setEditLimitInput("");
      setEditError(null);
      await invalidateFinanceData(queryClient);
    },
    onError: (err) => {
      setEditError(err instanceof ApiError ? err.detail : "Failed to update cap.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteCategoryCap(id),
    onSuccess: async () => {
      await invalidateFinanceData(queryClient);
    },
  });

  if (!mounted) return null;

  const isVisible = state === "open";
  const caps: CategoryCap[] = capsQuery.data ?? [];
  const expenseCategories = categoriesQuery.data?.expense ?? [];
  const cappedLower = new Set(caps.map((c) => c.category.trim().toLowerCase()));
  const uncappedCategories = expenseCategories.filter(
    (c) => !cappedLower.has(c.trim().toLowerCase()),
  );
  const effectiveSelectedCategory = uncappedCategories.includes(categoryInput) ? categoryInput : "";

  const isBusy = upsertMutation.isPending || updateMutation.isPending || deleteMutation.isPending;
  const addFormDisabled = isOffline || isBusy || uncappedCategories.length === 0;

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (addFormDisabled) return;
    setFormError(null);

    const trimmedCat = effectiveSelectedCategory.trim();
    if (!trimmedCat) {
      setFormError(t("caps.invalidCategory"));
      return;
    }
    const parsedLimit = parseDecimalInputToApiString(limitInput, fmt.numberFormat);
    if (!parsedLimit || isZeroMoney(parsedLimit)) {
      setFormError(t("caps.invalidAmount"));
      return;
    }
    await upsertMutation.mutateAsync({
      category: trimmedCat,
      monthly_limit_cop: parsedLimit,
    });
  };

  const handleStartEdit = (cap: CategoryCap) => {
    setEditingId(cap.id);
    setEditLimitInput(formatDecimalInputDisplay(cap.monthly_limit_cop, fmt.numberFormat));
    setEditError(null);
  };

  const handleEditSubmit = async (e: FormEvent, capId: number) => {
    e.preventDefault();
    if (isOffline) return;
    setEditError(null);
    const parsedLimit = parseDecimalInputToApiString(editLimitInput, fmt.numberFormat);
    if (!parsedLimit || isZeroMoney(parsedLimit)) {
      setEditError(t("caps.invalidAmount"));
      return;
    }
    await updateMutation.mutateAsync({ id: capId, monthly_limit_cop: parsedLimit });
  };

  return (
    <ModalPortal>
      <div
        className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
          state === "exiting" ? "pointer-events-none" : ""
        }`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="category-caps-modal-title"
      >
        <div
          aria-hidden="true"
          onClick={onClose}
          className={`fixed inset-0 bg-black/65 backdrop-blur-xs transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
            isVisible ? "opacity-100" : "opacity-0"
          }`}
        />
        <div
          className={`relative z-10 flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-hairline-strong bg-surface shadow-2xl transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
            isVisible ? "scale-100 opacity-100" : "scale-[0.96] opacity-0"
          }`}
        >
          <div className="flex items-start justify-between gap-3 border-b border-hairline px-5 py-4">
            <div>
              <h2 id="category-caps-modal-title" className="text-base font-semibold text-ink">
                {t("caps.title")}
              </h2>
              <p className="mt-0.5 text-xs text-muted">{t("caps.subtitle")}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close category caps modal"
              className="rounded-lg p-1 text-muted transition hover:bg-surface-hover hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {/* Add Cap Form (strictly locked to uncapped defined Expense categories) */}
            <form onSubmit={handleAddSubmit} className="space-y-3 rounded-2xl bg-surface-2 p-3.5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cap-category-input"
                    className="block text-[11px] font-medium text-muted"
                  >
                    {t("caps.category")}
                  </label>
                  <select
                    id="cap-category-input"
                    value={effectiveSelectedCategory}
                    onChange={(e) => setCategoryInput(e.target.value)}
                    disabled={addFormDisabled}
                    className="mt-1 w-full rounded-xl border border-hairline-strong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value="">{t("caps.selectCategory")}</option>
                    {uncappedCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="cap-limit-input"
                    className="block text-[11px] font-medium text-muted"
                  >
                    {t("caps.monthlyLimit")}
                  </label>
                  <input
                    id="cap-limit-input"
                    type="text"
                    inputMode="decimal"
                    value={limitInput}
                    onChange={(e) => setLimitInput(e.target.value)}
                    onBlur={() => {
                      const parsed = parseDecimalInputToApiString(limitInput, fmt.numberFormat);
                      if (parsed) {
                        setLimitInput(formatDecimalInputDisplay(parsed, fmt.numberFormat));
                      }
                    }}
                    disabled={addFormDisabled}
                    placeholder="450,000"
                    className="mt-1 w-full rounded-xl border border-hairline-strong bg-canvas px-3 py-2 text-xs text-ink tabular-nums placeholder:text-subtle focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
              </div>

              {formError && <p className="text-xs text-expense">{formError}</p>}

              <div className="flex items-center justify-between gap-2">
                {isOffline ? (
                  <span className="text-[11px] text-subtle">{t("common.offlineDisabled")}</span>
                ) : uncappedCategories.length === 0 && !categoriesQuery.isLoading ? (
                  <span className="text-[11px] text-subtle">
                    {expenseCategories.length === 0 ? t("caps.noCategories") : t("caps.allCapped")}
                  </span>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={addFormDisabled}
                  className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{upsertMutation.isPending ? t("caps.saving") : t("caps.addCap")}</span>
                </button>
              </div>
            </form>

            {/* Configured Caps List */}
            {capsQuery.isLoading ? (
              <p className="py-6 text-center text-xs text-muted">{t("common.loading")}</p>
            ) : caps.length === 0 ? (
              <p className="py-6 text-center text-xs text-subtle">{t("caps.empty")}</p>
            ) : (
              <ul className="divide-y divide-hairline">
                {caps.map((cap) => {
                  const isEditing = editingId === cap.id;
                  return (
                    <li key={cap.id} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="truncate text-xs font-medium text-ink">{cap.category}</span>

                      {isEditing ? (
                        <form
                          onSubmit={(e) => handleEditSubmit(e, cap.id)}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Edit limit for ${cap.category}`}
                            value={editLimitInput}
                            onChange={(e) => setEditLimitInput(e.target.value)}
                            disabled={isOffline || updateMutation.isPending}
                            className="w-28 rounded-lg border border-accent/60 bg-canvas px-2 py-1 text-right text-xs text-ink tabular-nums focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={isOffline || updateMutation.isPending}
                            aria-label={t("common.save")}
                            className="rounded-lg p-1 text-positive transition hover:bg-surface-hover disabled:opacity-40"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              setEditError(null);
                            }}
                            aria-label={t("common.cancel")}
                            className="rounded-lg p-1 text-muted transition hover:bg-surface-hover hover:text-ink"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-ink tabular-nums">
                            {fmt.cop(cap.monthly_limit_cop)}
                            <span className="font-normal text-subtle">{t("goal.perMonth")}</span>
                          </span>
                          <button
                            type="button"
                            disabled={isOffline || isBusy}
                            onClick={() => handleStartEdit(cap)}
                            aria-label={`${t("caps.edit")} ${cap.category}`}
                            title={isOffline ? t("common.offlineDisabled") : t("caps.edit")}
                            className="rounded-lg p-1 text-subtle transition hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isOffline || isBusy}
                            onClick={() => deleteMutation.mutate(cap.id)}
                            aria-label={`${t("caps.remove")} ${cap.category}`}
                            title={isOffline ? t("common.offlineDisabled") : t("caps.remove")}
                            className="rounded-lg p-1 text-subtle transition hover:bg-expense-soft hover:text-expense disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {editError && <p className="text-xs text-expense">{editError}</p>}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
