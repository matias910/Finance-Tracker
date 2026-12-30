import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  List,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  Trash2,
  X,
} from "lucide-react";

import { ModalPortal, useAnimatedPresence } from "../../components/motion";
import { MoneyDisplay } from "../../components/ui/MoneyDisplay";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { api, ApiError } from "../../lib/api";
import { useFormatters } from "../../lib/appSettings";
import {
  GOAL_COLOR_MAP,
  GOAL_COLORS,
  GOAL_ICON_MAP,
  GOAL_ICONS,
  isValidGoalColor,
  isValidGoalIcon,
  resolveGoalAppearance,
  suggestGoalAppearance,
  type GoalColorSlug,
  type GoalIconSlug,
} from "../../lib/goalCustomization";
import { haptics } from "../../lib/haptics";
import { useT } from "../../lib/i18n";
import { clampPctForCss, isZeroMoney, toChartCoordinate } from "../../lib/money";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import type { Currency, GoalMetrics, GoalWritePayload } from "../../lib/types";
import { useIsMobile } from "../../lib/useIsMobile";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import { useQuickLog } from "../transactions/quickLogContext";
import { GoalSpotlightDial } from "./GoalSpotlightDial";

type GoalsViewMode = "spotlight" | "list";

const GOALS_VIEW_STORAGE_KEY = "ft:goalsView";

function readInitialViewMode(): GoalsViewMode {
  if (typeof window === "undefined") return "spotlight";
  try {
    const stored = window.localStorage.getItem(GOALS_VIEW_STORAGE_KEY);
    return stored === "list" ? "list" : "spotlight";
  } catch {
    return "spotlight";
  }
}

function writeViewMode(mode: GoalsViewMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GOALS_VIEW_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function pickDefaultSpotlightGoal(goals: GoalMetrics[]): GoalMetrics | null {
  if (goals.length === 0) return null;
  const active = goals.filter((g) => !isZeroMoney(g.remaining));
  if (active.length === 0) {
    return goals[0] ?? null;
  }
  let best = active[0];
  let bestPct = toChartCoordinate(best.progress_pct);
  for (let i = 1; i < active.length; i += 1) {
    const pct = toChartCoordinate(active[i].progress_pct);
    if (pct > bestPct) {
      best = active[i];
      bestPct = pct;
    }
  }
  return best;
}

function MicroProgressRing({
  progressPct,
  strokeClass,
}: {
  progressPct: string;
  strokeClass: string;
}) {
  const r = 8;
  const c = 2 * Math.PI * r;
  const pct = Math.min(100, Math.max(0, toChartCoordinate(progressPct)));
  const offset = c * (1 - pct / 100);
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" className="shrink-0" aria-hidden="true">
      <circle cx={10} cy={10} r={r} fill="none" stroke="var(--track)" strokeWidth={2.25} />
      {pct > 0 && (
        <circle
          cx={10}
          cy={10}
          r={r}
          fill="none"
          strokeWidth={2.25}
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform="rotate(-90 10 10)"
          className={`${strokeClass} transition-[stroke-dashoffset] duration-300 ease-[var(--ease-emphasized)]`}
        />
      )}
    </svg>
  );
}

export function GoalsPage() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const isMobile = useIsMobile();
  const fmt = useFormatters();
  const t = useT();
  const { openQuickLog } = useQuickLog();

  const [viewMode, setViewMode] = useState<GoalsViewMode>(() => readInitialViewMode());
  const [selectedGoalId, setSelectedGoalId] = useState<number | null>(null);
  const [celebratingGoalId, setCelebratingGoalId] = useState<number | null>(null);
  const [sheenGoalId, setSheenGoalId] = useState<number | null>(null);
  const seenProgressRef = useRef<Map<number, number>>(new Map());
  const sheenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const modalPresence = useAnimatedPresence(modalOpen, 220);
  const [editing, setEditing] = useState<GoalMetrics | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>("COP");
  const [deadline, setDeadline] = useState("");
  const [manualIcon, setManualIcon] = useState<GoalIconSlug | null>(null);
  const [manualColor, setManualColor] = useState<GoalColorSlug | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const goalsQuery = useQuery({
    queryKey: queryKeys.goals,
    queryFn: () => api.listGoals(),
  });

  const createMutation = useMutation({
    mutationFn: (payload: GoalWritePayload) => api.createGoal(payload),
    onSuccess: (created) => {
      setSelectedGoalId(created.id);
      return invalidateFinanceData(queryClient);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Partial<GoalWritePayload> }) =>
      api.updateGoal(id, payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteGoal(id),
    onSuccess: (_data, deletedId) => {
      setActionError(null);
      if (selectedGoalId === deletedId) {
        setSelectedGoalId(null);
      }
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

  const handleViewModeChange = (mode: GoalsViewMode) => {
    setViewMode(mode);
    writeViewMode(mode);
  };

  const openCreate = () => {
    setEditing(null);
    setName("");
    setTargetAmount("");
    setCurrency("COP");
    setDeadline("");
    setManualIcon(null);
    setManualColor(null);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (goal: GoalMetrics) => {
    setEditing(goal);
    setName(goal.name);
    setTargetAmount(goal.target_amount);
    setCurrency(goal.currency);
    setDeadline(goal.deadline);
    setManualIcon(isValidGoalIcon(goal.icon) ? goal.icon : null);
    setManualColor(isValidGoalColor(goal.color) ? goal.color : null);
    setFormError(null);
    setModalOpen(true);
  };

  const handleAddFunds = (goal: GoalMetrics) => {
    if (isOffline) return;
    openQuickLog({ initialGoalId: goal.id, initialType: "Transfer" });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload: GoalWritePayload = {
      name: name.trim(),
      target_amount: targetAmount.trim(),
      currency,
      deadline,
      icon: manualIcon ?? "",
      color: manualColor ?? "",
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

  const goals = useMemo(() => goalsQuery.data ?? [], [goalsQuery.data]);
  const activeGoals = useMemo(() => goals.filter((g) => !isZeroMoney(g.remaining)), [goals]);
  const achievedGoals = useMemo(() => goals.filter((g) => isZeroMoney(g.remaining)), [goals]);

  const defaultSelectedGoal = useMemo(() => pickDefaultSpotlightGoal(goals), [goals]);
  const selectedGoal = useMemo(() => {
    if (selectedGoalId != null) {
      const found = goals.find((g) => g.id === selectedGoalId);
      if (found) return found;
    }
    return defaultSelectedGoal;
  }, [goals, selectedGoalId, defaultSelectedGoal]);

  // Seed initial per-goal progress silently; fire milestone sheen / 100% burst only on threshold crossings
  useEffect(() => {
    if (goals.length === 0) return;
    const seen = seenProgressRef.current;
    let newlyCompletedId: number | null = null;
    let newlyCrossedId: number | null = null;

    for (const g of goals) {
      const nextPct = isZeroMoney(g.remaining)
        ? 100
        : Math.min(100, Math.max(0, toChartCoordinate(g.progress_pct)));
      const prevPct = seen.get(g.id);
      seen.set(g.id, nextPct);

      if (prevPct === undefined) continue;
      if (prevPct < 100 && nextPct >= 100) {
        newlyCompletedId = g.id;
      } else {
        for (const threshold of [25, 50, 75]) {
          if (prevPct < threshold && nextPct >= threshold) {
            newlyCrossedId = g.id;
          }
        }
      }
    }

    if (newlyCompletedId !== null) {
      haptics.milestone();
      setCelebratingGoalId(newlyCompletedId);
      setSheenGoalId(newlyCompletedId);
    } else if (newlyCrossedId !== null) {
      haptics.milestone();
      setSheenGoalId(newlyCrossedId);
    }

    if (newlyCompletedId !== null || newlyCrossedId !== null) {
      if (sheenTimerRef.current !== null) {
        clearTimeout(sheenTimerRef.current);
      }
      sheenTimerRef.current = setTimeout(() => {
        sheenTimerRef.current = null;
        setSheenGoalId(null);
      }, 1150);
    }
  }, [goals]);

  useEffect(() => {
    return () => {
      if (sheenTimerRef.current !== null) {
        clearTimeout(sheenTimerRef.current);
      }
    };
  }, []);

  const handleCelebrationComplete = useCallback(() => {
    setCelebratingGoalId(null);
  }, []);

  // Live preview appearance for Create / Edit modal
  const suggestedAppearance = useMemo(() => suggestGoalAppearance(name), [name]);
  const previewIconSlug: GoalIconSlug = manualIcon ?? suggestedAppearance.icon;
  const previewColorSlug: GoalColorSlug = manualColor ?? suggestedAppearance.color;
  const PreviewIcon = GOAL_ICON_MAP[previewIconSlug].icon;
  const previewColor = GOAL_COLOR_MAP[previewColorSlug];
  const isOverridden = manualIcon !== null || manualColor !== null;

  const selectedAppearance = selectedGoal ? resolveGoalAppearance(selectedGoal) : null;
  const selectedCompleted = selectedGoal ? isZeroMoney(selectedGoal.remaining) : false;

  const renderRailRow = (goal: GoalMetrics, completed: boolean) => {
    const isSelected = selectedGoal?.id === goal.id;
    const appearance = resolveGoalAppearance(goal);
    const Icon = appearance.icon;
    const barClass = completed
      ? GOAL_COLOR_MAP.emerald.accentBarClass
      : appearance.color.accentBarClass;
    const hasProgress = !isZeroMoney(goal.progress);

    return (
      <button
        key={goal.id}
        type="button"
        onClick={() => setSelectedGoalId(goal.id)}
        aria-pressed={isSelected}
        className={`group relative flex w-full items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-left transition-[background-color,color,transform] duration-150 active:scale-[0.985] ${
          isSelected ? "bg-surface-2 text-ink" : "text-ink/90 hover:bg-surface-hover/65"
        }`}
      >
        {/* Thin vertical accent bar inset cleanly inside the rounded pill */}
        <span
          aria-hidden="true"
          className={`absolute left-1.5 top-2.5 bottom-2.5 w-1 rounded-full transition-opacity duration-200 ${barClass} ${
            isSelected ? "opacity-100" : "opacity-0"
          }`}
        />

        <div className="flex min-w-0 items-center gap-3 pl-2">
          <span
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${appearance.color.bgClass} ${appearance.color.textClass}`}
          >
            <Icon className="h-4 w-4 stroke-[1.85]" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`truncate text-[13px] font-medium ${
                  completed ? "text-muted" : "text-ink"
                }`}
              >
                {goal.name}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[11px] text-muted tabular-nums">
              {completed
                ? fmt.money(goal.target_amount, goal.currency)
                : hasProgress
                  ? `${fmt.money(goal.progress, goal.currency)} / ${fmt.money(goal.target_amount, goal.currency)}`
                  : fmt.pct(goal.progress_pct, 0)}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {!completed && !isZeroMoney(goal.req_monthly) && (
            <span className="hidden text-[11px] text-subtle tabular-nums sm:inline">
              {fmt.money(goal.req_monthly, goal.currency)}
              {t("goal.perMonth")}
            </span>
          )}
          {completed ? (
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-positive-soft text-positive">
              <CheckCircle2 className="h-3.5 w-3.5 stroke-[2]" />
            </span>
          ) : (
            <MicroProgressRing
              progressPct={goal.progress_pct}
              strokeClass={appearance.color.arcStrokeClass}
            />
          )}
        </div>
      </button>
    );
  };

  const subtitleText = goalsQuery.isLoading
    ? t("common.loading")
    : `${goals.length} ${goals.length === 1 ? t("goal.singular") : t("goal.plural")} · ${activeGoals.length} ${t("goal.activeLabel")} · ${achievedGoals.length} ${t("goal.achievedLabel")}`;

  return (
    <div className="space-y-4">
      {/* Clean Top Strip (no mixed-currency Total Reserved banner) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted tabular-nums">{subtitleText}</p>

        <div className="flex items-center gap-2">
          {/* Segmented Spotlight | List toggle */}
          <SegmentedControl
            role="tablist"
            ariaLabel="Goals view mode"
            value={viewMode}
            onChange={handleViewModeChange}
            options={[
              {
                value: "spotlight",
                label: t("goal.view.spotlight"),
                icon: <Target className="h-3.5 w-3.5" />,
              },
              {
                value: "list",
                label: t("goal.view.list"),
                icon: <List className="h-3.5 w-3.5" />,
              },
            ]}
          />

          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? t("common.offlineDisabled") : t("goal.newGoal")}
            onClick={() => {
              haptics.tap();
              openCreate();
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition-[background-color,transform] hover:bg-accent-hover active:scale-[0.975] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            {t("goal.newGoal")}
          </button>
        </div>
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

      {/* Spotlight Mode */}
      {viewMode === "spotlight" ? (
        goalsQuery.isLoading ? (
          <div className="glass-surface rounded-3xl px-6 py-16 text-center text-xs text-muted">
            {t("goal.loading")}
          </div>
        ) : goals.length === 0 || !selectedGoal || !selectedAppearance ? (
          <div className="glass-surface rounded-3xl px-6 py-16 text-center text-xs text-muted">
            {t("goal.empty")}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[3fr_2fr] lg:items-start">
            {/* Left (60%) — Spotlight Stage */}
            <section
              aria-label="Goal spotlight"
              className={`glass-surface relative overflow-hidden rounded-3xl p-5 sm:p-7 ${
                sheenGoalId === selectedGoal.id ? "goal-milestone-sheen" : ""
              }`}
            >
              <span
                aria-hidden="true"
                className="glass-sheen pointer-events-none absolute inset-x-0 top-0 h-40"
              />
              {/* Quiet Eyebrow + Goal Identity */}
              <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3.5">
                  <span
                    className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-colors duration-300 ${selectedAppearance.color.bgClass} ${selectedAppearance.color.textClass}`}
                  >
                    <selectedAppearance.icon className="h-5 w-5 stroke-[1.85]" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-subtle">
                      {selectedCompleted ? t("goal.eyebrow.achieved") : t("goal.eyebrow.focus")}
                    </div>
                    <h2 className="mt-0.5 truncate text-lg font-semibold tracking-tight text-ink sm:text-xl">
                      {selectedGoal.name}
                    </h2>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs text-muted tabular-nums">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      selectedGoal.currency === "USD"
                        ? "bg-info-soft text-info"
                        : "bg-positive-soft text-positive"
                    }`}
                  >
                    {selectedGoal.currency}
                  </span>
                  <span>{fmt.date(selectedGoal.deadline)}</span>
                </div>
              </div>

              {/* Precision Watch-Bezel SVG Dial */}
              <div className="my-5 sm:my-6">
                <GoalSpotlightDial
                  goal={selectedGoal}
                  color={selectedAppearance.color}
                  celebrating={celebratingGoalId === selectedGoal.id}
                  onCelebrationComplete={handleCelebrationComplete}
                />
              </div>

              {/* 3 Borderless Tonal Metric Tiles */}
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {selectedCompleted ? (
                  <>
                    <div className="min-w-0 rounded-2xl bg-surface-2 px-2.5 py-2.5 sm:px-3.5 sm:py-3">
                      <div className="truncate text-[9px] font-medium uppercase tracking-[0.08em] text-subtle sm:text-[10px]">
                        {t("goal.target")}
                      </div>
                      <div className="mt-1 truncate text-[11px] font-semibold text-ink tabular-nums sm:text-sm">
                        {fmt.money(selectedGoal.target_amount, selectedGoal.currency)}
                      </div>
                    </div>
                    <div className="min-w-0 rounded-2xl bg-surface-2 px-2.5 py-2.5 sm:px-3.5 sm:py-3">
                      <div className="truncate text-[9px] font-medium uppercase tracking-[0.08em] text-subtle sm:text-[10px]">
                        {t("goal.spent")}
                      </div>
                      <div className="mt-1 truncate text-[11px] font-semibold text-ink tabular-nums sm:text-sm">
                        {fmt.money(selectedGoal.spent, selectedGoal.currency)}
                      </div>
                    </div>
                    <div className="min-w-0 rounded-2xl bg-surface-2 px-2.5 py-2.5 sm:px-3.5 sm:py-3">
                      <div className="truncate text-[9px] font-medium uppercase tracking-[0.08em] text-subtle sm:text-[10px]">
                        {t("goal.targetDate")}
                      </div>
                      <div className="mt-1 truncate text-[11px] font-semibold text-ink tabular-nums sm:text-sm">
                        {fmt.date(selectedGoal.deadline)}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="min-w-0 rounded-2xl bg-surface-2 px-2.5 py-2.5 sm:px-3.5 sm:py-3">
                      <div className="truncate text-[9px] font-medium uppercase tracking-[0.08em] text-subtle sm:text-[10px]">
                        {t("goal.reserved")}
                      </div>
                      <div className="mt-1 truncate text-[11px] font-semibold text-ink tabular-nums sm:text-sm">
                        {fmt.money(selectedGoal.reserved, selectedGoal.currency)}
                      </div>
                    </div>
                    <div className="min-w-0 rounded-2xl bg-surface-2 px-2.5 py-2.5 sm:px-3.5 sm:py-3">
                      <div className="truncate text-[9px] font-medium uppercase tracking-[0.08em] text-subtle sm:text-[10px]">
                        {t("goal.remaining")}
                      </div>
                      <div className="mt-1 truncate text-[11px] font-semibold text-ink tabular-nums sm:text-sm">
                        <MoneyDisplay
                          value={fmt.money(selectedGoal.remaining, selectedGoal.currency)}
                          animate
                        />
                      </div>
                    </div>
                    <div className="min-w-0 rounded-2xl bg-surface-2 px-2.5 py-2.5 sm:px-3.5 sm:py-3">
                      <div className="truncate text-[9px] font-medium uppercase tracking-[0.08em] text-subtle sm:text-[10px]">
                        {t("goal.requiredPace")}
                      </div>
                      <div className="mt-1 truncate text-[11px] font-semibold text-ink tabular-nums sm:text-sm">
                        <span>{fmt.money(selectedGoal.req_monthly, selectedGoal.currency)}</span>
                        <span className="text-[10px] font-normal text-muted sm:text-[11px]">
                          {t("goal.perMonth")}
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Footer Actions (offline-safe) */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div>
                  {!selectedCompleted && (
                    <button
                      type="button"
                      disabled={isOffline}
                      title={isOffline ? t("common.offlineDisabled") : t("goal.addFunds")}
                      onClick={() => {
                        haptics.tap();
                        handleAddFunds(selectedGoal);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition-[background-color,transform] hover:bg-accent-hover active:scale-[0.975] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t("goal.addFunds")}
                    </button>
                  )}
                </div>

                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isOffline}
                    title={isOffline ? t("common.offlineDisabled") : t("goal.edit")}
                    onClick={() => openEdit(selectedGoal)}
                    aria-label={`Edit goal ${selectedGoal.name}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3.5 py-2 text-xs font-medium text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {t("goal.edit")}
                  </button>
                  <button
                    type="button"
                    disabled={isOffline}
                    title={isOffline ? t("common.offlineDisabled") : t("goal.delete")}
                    onClick={() => deleteMutation.mutate(selectedGoal.id)}
                    aria-label={`Delete goal ${selectedGoal.name}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3.5 py-2 text-xs font-medium text-muted transition hover:bg-expense-soft hover:text-expense active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("goal.delete")}
                  </button>
                </div>
              </div>
            </section>

            {/* Right (40%) — Quiet Selector Rail */}
            <aside
              aria-label="Goals selector"
              className="glass-surface space-y-4 rounded-3xl p-3.5 sm:p-4"
            >
              {activeGoals.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between px-2">
                    <h3 className="text-[10px] font-medium uppercase tracking-[0.12em] text-subtle">
                      {t("goal.section.active")}
                    </h3>
                    <span className="text-[10px] text-subtle tabular-nums">
                      {activeGoals.length}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {activeGoals.map((goal) => renderRailRow(goal, false))}
                  </div>
                </div>
              )}

              {achievedGoals.length > 0 && (
                <div className={activeGoals.length > 0 ? "pt-1" : ""}>
                  <div className="mb-2 flex items-center justify-between px-2">
                    <h3 className="text-[10px] font-medium uppercase tracking-[0.12em] text-subtle">
                      {t("goal.section.achieved")}
                    </h3>
                    <span className="text-[10px] text-subtle tabular-nums">
                      {achievedGoals.length}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {achievedGoals.map((goal) => renderRailRow(goal, true))}
                  </div>
                </div>
              )}
            </aside>
          </div>
        )
      ) : isMobile ? (
        /* List Mode — Mobile Stacked Cards */
        <div className="space-y-3">
          {goalsQuery.isLoading && (
            <div className="glass-surface rounded-2xl px-4 py-8 text-center text-xs text-muted">
              {t("goal.loading")}
            </div>
          )}

          {goals.map((goal) => {
            const completed = isZeroMoney(goal.remaining);
            const appearance = resolveGoalAppearance(goal);
            const Icon = appearance.icon;
            return (
              <div
                key={goal.id}
                className={`glass-surface rounded-2xl p-4 transition-transform duration-150 active:scale-[0.99] ${
                  completed ? "opacity-75" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${appearance.color.bgClass} ${appearance.color.textClass}`}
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
                    className={`h-full rounded-full transition-[width] duration-500 ease-[var(--ease-emphasized)] ${
                      completed ? GOAL_COLOR_MAP.emerald.swatchClass : appearance.color.swatchClass
                    }`}
                    style={{ width: clampPctForCss(goal.progress_pct) }}
                  />
                </div>

                {/* Reserved / Target / Remaining */}
                <div className="mt-3.5 grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <div className="text-subtle">{t("goal.reserved")}</div>
                    <div className="mt-0.5 font-medium text-ink tabular-nums">
                      {fmt.money(goal.reserved, goal.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-subtle">{t("goal.target")}</div>
                    <div className="mt-0.5 font-medium text-ink tabular-nums">
                      {fmt.money(goal.target_amount, goal.currency)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-subtle">{t("goal.remaining")}</div>
                    <div className="mt-0.5 font-medium text-ink tabular-nums">
                      {fmt.money(goal.remaining, goal.currency)}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-hairline pt-2.5 text-[11px] text-muted">
                  <span className="tabular-nums">
                    {t("goal.reqMonthly")}:{" "}
                    <strong className="font-semibold text-ink">
                      {fmt.money(goal.req_monthly, goal.currency)}
                    </strong>
                  </span>
                  <div className="inline-flex items-center gap-1">
                    {!completed && (
                      <button
                        type="button"
                        disabled={isOffline}
                        onClick={() => handleAddFunds(goal)}
                        aria-label={`Add funds to ${goal.name}`}
                        className="rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent transition hover:opacity-85 disabled:opacity-35"
                      >
                        + {t("goal.addFunds")}
                      </button>
                    )}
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
        /* List Mode — Desktop Table */
        <div className="glass-surface overflow-hidden rounded-3xl">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-hairline bg-surface-2/60 text-[10px] font-medium uppercase tracking-[0.1em] text-muted">
                  <th className="px-4 py-3 text-left">Goal</th>
                  <th className="px-3 py-3 text-center">{t("goal.currency")}</th>
                  <th className="px-3 py-3 text-right">{t("goal.target")}</th>
                  <th className="px-3 py-3 text-right">{t("goal.reserved")}</th>
                  <th className="px-3 py-3 text-right">{t("goal.spent")}</th>
                  <th className="px-3 py-3 text-right">{t("goal.progress")}</th>
                  <th className="px-3 py-3 text-right">{t("goal.remaining")}</th>
                  <th className="px-3 py-3 text-center">%</th>
                  <th className="px-3 py-3 text-center">{t("goal.deadline")}</th>
                  <th className="px-3 py-3 text-right">{t("goal.reqMonthly")}</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {goalsQuery.isLoading && (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-muted">
                      {t("goal.loading")}
                    </td>
                  </tr>
                )}

                {goals.map((goal) => {
                  const completed = isZeroMoney(goal.remaining);
                  const appearance = resolveGoalAppearance(goal);
                  const Icon = appearance.icon;
                  return (
                    <tr
                      key={goal.id}
                      className={`transition-colors hover:bg-surface-hover/50 ${
                        completed ? "text-muted" : "text-ink"
                      }`}
                    >
                      <td className="px-4 py-3 font-medium">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${appearance.color.bgClass} ${appearance.color.textClass}`}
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
                              className={`h-full rounded-full transition-[width] duration-500 ease-[var(--ease-emphasized)] ${
                                completed
                                  ? GOAL_COLOR_MAP.emerald.swatchClass
                                  : appearance.color.swatchClass
                              }`}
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
                          {!completed && (
                            <button
                              type="button"
                              disabled={isOffline}
                              title={isOffline ? t("common.offlineDisabled") : t("goal.addFunds")}
                              onClick={() => handleAddFunds(goal)}
                              aria-label={`Add funds to ${goal.name}`}
                              className="rounded-full p-1.5 text-muted transition hover:bg-accent-soft hover:text-accent disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isOffline}
                            title={isOffline ? t("common.offlineDisabled") : t("goal.edit")}
                            onClick={() => openEdit(goal)}
                            aria-label={`Edit goal ${goal.name}`}
                            className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-accent disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isOffline}
                            title={isOffline ? t("common.offlineDisabled") : t("goal.delete")}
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

      {/* Create / Edit Goal Modal with Live Auto-Suggest + Icon & Color Picker */}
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
              className={`fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
                modalPresence.state === "open" ? "opacity-100" : "opacity-0"
              }`}
            />
            <div
              className={`glass-modal relative z-10 flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
                modalPresence.state === "open" ? "scale-100 opacity-100" : "scale-[0.96] opacity-0"
              }`}
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-hairline px-6 py-4">
                <h2 className="text-base font-semibold text-ink">
                  {editing ? t("goal.editGoal") : t("goal.newGoal")}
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

              <form
                onSubmit={handleSubmit}
                className="flex-1 space-y-4 overflow-y-auto px-6 py-4 text-xs"
              >
                {/* Live Preview Header */}
                <div
                  data-testid="goal-modal-preview"
                  data-icon={previewIconSlug}
                  data-color={previewColorSlug}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 px-3.5 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${previewColor.bgClass} ${previewColor.textClass}`}
                    >
                      <PreviewIcon className="h-5 w-5 stroke-[1.85]" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-ink">
                        {name.trim() || t("goal.newGoal")}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                        <span className={`h-2 w-2 rounded-full ${previewColor.swatchClass}`} />
                        <span>{previewColor.label}</span>
                      </div>
                    </div>
                  </div>

                  {isOverridden ? (
                    <button
                      type="button"
                      onClick={() => {
                        setManualIcon(null);
                        setManualColor(null);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-[11px] font-medium text-muted transition hover:text-ink"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t("goal.resetAuto")}
                    </button>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-[10px] font-medium text-muted">
                      <Sparkles className="h-3 w-3" />
                      {t("goal.autoBadge")}
                    </span>
                  )}
                </div>

                {/* Goal Name */}
                <div>
                  <label className="mb-1 block text-muted" htmlFor="goal-name">
                    {t("goal.nameLabel")}
                  </label>
                  <input
                    id="goal-name"
                    type="text"
                    required
                    placeholder={t("goal.namePlaceholder")}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-ink placeholder:text-subtle focus:border-accent focus:outline-none"
                  />
                </div>

                {/* Target Amount + Currency */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-muted" htmlFor="goal-target">
                      {t("goal.targetAmount")}
                    </label>
                    <input
                      id="goal-target"
                      type="text"
                      inputMode="decimal"
                      required
                      value={targetAmount}
                      onChange={(e) => setTargetAmount(e.target.value)}
                      className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-muted" htmlFor="goal-currency">
                      {t("goal.currency")}
                    </label>
                    <select
                      id="goal-currency"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value as Currency)}
                      className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
                    >
                      <option value="COP">COP</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>

                {/* Deadline */}
                <div>
                  <label className="mb-1 block text-muted" htmlFor="goal-deadline">
                    {t("goal.deadline")}
                  </label>
                  <input
                    id="goal-deadline"
                    type="date"
                    required
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="w-full rounded-xl border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
                  />
                </div>

                {/* Color Swatch Row */}
                <div>
                  <div className="mb-2 text-muted">{t("goal.colorLabel")}</div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {GOAL_COLORS.map((preset) => {
                      const active = previewColorSlug === preset.slug;
                      return (
                        <button
                          key={preset.slug}
                          type="button"
                          onClick={() => setManualColor(preset.slug)}
                          aria-label={`Color ${preset.label}`}
                          aria-pressed={active}
                          title={preset.label}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition active:scale-95 ${
                            active
                              ? "ring-2 ring-ink ring-offset-2 ring-offset-surface"
                              : "opacity-80 hover:opacity-100"
                          }`}
                        >
                          <span className={`h-5 w-5 rounded-full ${preset.swatchClass}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Icon Picker Grid */}
                <div>
                  <div className="mb-2 text-muted">{t("goal.iconLabel")}</div>
                  <div className="grid max-h-40 grid-cols-7 gap-1.5 overflow-y-auto rounded-2xl bg-surface-2 p-2">
                    {GOAL_ICONS.map((opt) => {
                      const IconComp = opt.icon;
                      const active = previewIconSlug === opt.slug;
                      return (
                        <button
                          key={opt.slug}
                          type="button"
                          onClick={() => setManualIcon(opt.slug)}
                          aria-label={`Icon ${opt.label}`}
                          aria-pressed={active}
                          title={opt.label}
                          className={`flex h-9 w-full items-center justify-center rounded-xl transition active:scale-95 ${
                            active
                              ? `${previewColor.bgClass} ${previewColor.textClass} ring-1 ring-current/35`
                              : "text-muted hover:bg-surface-hover hover:text-ink"
                          }`}
                        >
                          <IconComp className="h-4 w-4 stroke-[1.85]" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-expense/30 bg-expense-soft px-3 py-2 text-xs text-expense"
                  >
                    {formError}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-xl border border-hairline-strong px-4 py-2 text-xs text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.97]"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={createMutation.isPending || updateMutation.isPending}
                    className="rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:opacity-50"
                  >
                    {editing ? t("goal.saveChanges") : t("goal.createGoal")}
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
