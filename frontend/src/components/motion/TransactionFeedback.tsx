import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowLeftRight, Target, X } from "lucide-react";

import { useFormatters } from "../../lib/appSettings";
import { getCategoryIconBadge } from "../../lib/categoryIcons";
import { haptics } from "../../lib/haptics";
import { useT } from "../../lib/i18n";
import { MASKED_AMOUNT, toChartCoordinate } from "../../lib/money";
import type { GoalMetrics, Transaction } from "../../lib/types";
import { ModalPortal } from "./ModalPortal";
import {
  resolveExpenseAnimationFamily,
  TransactionFeedbackContext,
  type ExpenseAnimationFamily,
  type TransactionFeedbackEvent,
} from "./transactionFeedbackContext";
import { prefersReducedMotion, useAnimatedPresence } from "./useAnimatedPresence";

const EXPENSE_ANIM_CLASS: Record<ExpenseAnimationFamily, string> = {
  transport: "feedback-icon-transport",
  food: "feedback-icon-food",
  subscriptions: "feedback-icon-subscriptions",
  personal: "feedback-icon-personal",
  health: "feedback-icon-health",
  default: "feedback-icon-default",
};

const INCOME_SPARKS = [
  { left: "16%", delay: "0ms", x: "-6px" },
  { left: "30%", delay: "80ms", x: "4px" },
  { left: "48%", delay: "40ms", x: "-4px" },
  { left: "64%", delay: "120ms", x: "6px" },
  { left: "78%", delay: "60ms", x: "-3px" },
  { left: "88%", delay: "150ms", x: "5px" },
];

const AUTO_DISMISS_MS = 2800;
const LANDING_SHEEN_MS = 1500;

function findGoalPct(goalId: number | null | undefined, goals?: GoalMetrics[]): number | null {
  if (!goalId || !goals?.length) return null;
  const found = goals.find((g) => g.id === goalId);
  if (!found) return null;
  return Math.min(100, Math.max(0, toChartCoordinate(found.progress_pct)));
}

export function TransactionFeedbackProvider({ children }: { children: ReactNode }) {
  const [activeEvent, setActiveEvent] = useState<TransactionFeedbackEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [recentTransactionId, setRecentTransactionId] = useState<number | null>(null);
  const seqRef = useRef(0);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const landingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    if (landingTimerRef.current !== null) {
      clearTimeout(landingTimerRef.current);
      landingTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const dismiss = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    setVisible(false);
  }, []);

  const showEvent = useCallback((event: Omit<TransactionFeedbackEvent, "id">) => {
    if (dismissTimerRef.current !== null) {
      clearTimeout(dismissTimerRef.current);
    }
    if (landingTimerRef.current !== null) {
      clearTimeout(landingTimerRef.current);
    }

    seqRef.current += 1;
    const next: TransactionFeedbackEvent = { ...event, id: seqRef.current };
    setActiveEvent(next);
    setVisible(true);

    if (next.transactionId != null) {
      setRecentTransactionId(next.transactionId);
      landingTimerRef.current = setTimeout(() => {
        landingTimerRef.current = null;
        setRecentTransactionId(null);
      }, LANDING_SHEEN_MS);
    }

    if (next.kind === "income") {
      haptics.success();
    } else if (next.kind === "transfer" || next.kind === "fx") {
      haptics.transfer();
    } else {
      haptics.tap();
    }

    dismissTimerRef.current = setTimeout(() => {
      dismissTimerRef.current = null;
      setVisible(false);
    }, AUTO_DISMISS_MS);
  }, []);

  const emitTransaction = useCallback(
    (txn: Transaction, goals?: GoalMetrics[]) => {
      const kind: TransactionFeedbackEvent["kind"] =
        txn.transaction_type === "Income"
          ? "income"
          : txn.transaction_type === "Expense"
            ? "expense"
            : "transfer";

      showEvent({
        transactionId: txn.id,
        kind,
        transactionType: txn.transaction_type,
        amount: txn.amount,
        currency: txn.currency,
        category: txn.category,
        description: txn.description,
        fromAccountName: txn.from_account_name,
        toAccountName: txn.to_account_name,
        goalName: txn.goal_name,
        goalProgressPct: findGoalPct(txn.goal, goals),
      });
    },
    [showEvent],
  );

  const emitFxTransfer = useCallback(
    (
      result: { transfer_id: string; outgoing: Transaction; incoming: Transaction },
      goals?: GoalMetrics[],
    ) => {
      const { outgoing, incoming } = result;
      showEvent({
        transactionId: incoming.id,
        kind: "fx",
        transactionType: "Transfer",
        amount: outgoing.amount,
        currency: outgoing.currency,
        toAmount: incoming.amount,
        fromCurrency: outgoing.currency,
        toCurrency: incoming.currency,
        fromAccountName: outgoing.from_account_name,
        toAccountName: incoming.to_account_name,
        description: outgoing.description || incoming.description,
        goalName: incoming.goal_name ?? outgoing.goal_name,
        goalProgressPct: findGoalPct(incoming.goal ?? outgoing.goal, goals),
      });
    },
    [showEvent],
  );

  const value = useMemo(
    () => ({ emitTransaction, emitFxTransfer, dismiss, recentTransactionId }),
    [emitTransaction, emitFxTransfer, dismiss, recentTransactionId],
  );

  return (
    <TransactionFeedbackContext.Provider value={value}>
      {children}
      <TransactionFeedbackPill event={activeEvent} open={visible} onDismiss={dismiss} />
    </TransactionFeedbackContext.Provider>
  );
}

function TransactionFeedbackPill({
  event,
  open,
  onDismiss,
}: {
  event: TransactionFeedbackEvent | null;
  open: boolean;
  onDismiss: () => void;
}) {
  const { mounted, state } = useAnimatedPresence(open && event !== null, 200);
  const fmt = useFormatters();
  const t = useT();

  if (!mounted || !event) return null;

  const isVisible = state === "open";
  const reducedMotion = prefersReducedMotion();
  const badge = getCategoryIconBadge(event.category, event.transactionType);
  const Icon = badge.icon;
  const expenseFamily =
    event.kind === "expense" ? resolveExpenseAnimationFamily(event.category) : null;
  const iconAnimClass = !reducedMotion && expenseFamily ? EXPENSE_ANIM_CLASS[expenseFamily] : "";

  const formattedPrimary = fmt.money(event.amount, event.currency);
  const displayAmount =
    formattedPrimary === MASKED_AMOUNT
      ? MASKED_AMOUNT
      : event.kind === "income"
        ? `+${formattedPrimary}`
        : event.kind === "expense"
          ? `-${formattedPrimary}`
          : formattedPrimary;

  const amountTone =
    event.kind === "income"
      ? "text-positive"
      : event.kind === "expense"
        ? "text-expense"
        : "text-ink";

  const headline =
    event.description ||
    event.category ||
    (event.kind === "income"
      ? t("feedback.incomeLogged")
      : event.kind === "expense"
        ? t("feedback.expenseLogged")
        : event.kind === "fx"
          ? t("feedback.fxLogged")
          : t("feedback.transferLogged"));

  const isTransferLike = event.kind === "transfer" || event.kind === "fx";
  const goalScale =
    event.goalProgressPct != null ? Math.max(0.06, Math.min(1, event.goalProgressPct / 100)) : 0.72;

  return (
    <ModalPortal>
      <div
        aria-live="polite"
        role="status"
        className="pointer-events-none fixed inset-x-0 top-[4.25rem] z-50 flex justify-center px-4"
      >
        <div
          key={event.id}
          data-testid="transaction-feedback-pill"
          data-feedback-kind={event.kind}
          data-expense-family={expenseFamily ?? undefined}
          className={`glass-modal pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-2xl px-3.5 py-2.5 transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
            isVisible
              ? "translate-y-0 scale-100 opacity-100"
              : "-translate-y-3 scale-[0.97] opacity-0"
          }`}
        >
          {/* Income emerald upward sweep + rising luminous sparks */}
          {event.kind === "income" && !reducedMotion && (
            <>
              <span
                aria-hidden="true"
                className="feedback-income-sweep pointer-events-none absolute inset-0"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden"
              >
                {INCOME_SPARKS.map((spark, idx) => (
                  <span
                    key={idx}
                    style={
                      {
                        left: spark.left,
                        bottom: "6px",
                        animationDelay: spark.delay,
                        "--spark-x": spark.x,
                      } as CSSProperties
                    }
                    className="feedback-spark absolute h-1.5 w-1.5 rounded-full bg-positive/80"
                  />
                ))}
              </span>
            </>
          )}

          <div className="relative z-10 flex items-center gap-3">
            {/* Leading category/type icon badge with category-aware micro-animation */}
            <div className="relative shrink-0">
              {expenseFamily === "personal" && !reducedMotion && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 36 36"
                  className="feedback-sparkle-ring pointer-events-none absolute -inset-1 h-11 w-11 text-rose-400/70"
                >
                  <circle
                    cx="18"
                    cy="18"
                    r="15"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.25"
                    strokeDasharray="3 4"
                  />
                </svg>
              )}
              <span
                data-testid="feedback-icon-badge"
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${badge.bgClass} ${badge.textClass} ${iconAnimClass}`}
              >
                {event.kind === "fx" ? (
                  <ArrowLeftRight className="h-4 w-4 stroke-[1.9]" />
                ) : (
                  <Icon className="h-4 w-4 stroke-[1.9]" />
                )}
              </span>
            </div>

            {/* Center details */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-ink">{headline}</span>
                <span className={`shrink-0 text-xs font-semibold tabular-nums ${amountTone}`}>
                  {displayAmount}
                </span>
              </div>

              {/* Transfer / FX animated route micro-strip */}
              {isTransferLike && (event.fromAccountName || event.toAccountName) && (
                <div
                  data-testid="feedback-route-strip"
                  className="mt-1 flex items-center gap-1.5 text-[11px] text-muted"
                >
                  <span className="max-w-[96px] truncate">{event.fromAccountName ?? "—"}</span>
                  <span
                    aria-hidden="true"
                    className="relative inline-flex h-3 w-12 shrink-0 items-center"
                  >
                    <span className="h-px w-full bg-hairline-strong" />
                    <span
                      className={`absolute top-1/2 left-0 h-1.5 w-1.5 rounded-full bg-info ${
                        reducedMotion ? "translate-x-5 -translate-y-1/2" : "feedback-route-dot"
                      }`}
                    />
                  </span>
                  <span className="max-w-[96px] truncate">{event.toAccountName ?? "—"}</span>
                  {event.kind === "fx" && event.fromCurrency && event.toCurrency && (
                    <span
                      data-testid="feedback-fx-badge"
                      className={`ml-auto shrink-0 rounded-full bg-info-soft px-1.5 py-0.5 text-[9px] font-semibold text-info ${
                        reducedMotion ? "" : "feedback-fx-flip"
                      }`}
                    >
                      {event.fromCurrency} ⇄ {event.toCurrency}
                    </span>
                  )}
                </div>
              )}

              {/* Goal-linked bonus progress strip */}
              {event.goalName && (
                <div data-testid="feedback-goal-strip" className="mt-1.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="inline-flex min-w-0 items-center gap-1 font-medium text-accent">
                      <Target className="h-3 w-3 shrink-0" />
                      <span className="truncate">{event.goalName}</span>
                    </span>
                    {event.goalProgressPct != null ? (
                      <span className="shrink-0 font-semibold text-muted tabular-nums">
                        {Math.round(event.goalProgressPct)}%
                      </span>
                    ) : (
                      <span className="shrink-0 text-muted">{t("feedback.goalFunded")}</span>
                    )}
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-track">
                    <div
                      style={
                        {
                          "--goal-bar-scale": String(goalScale),
                          transform: reducedMotion ? `scaleX(${goalScale})` : undefined,
                          transformOrigin: "left center",
                        } as CSSProperties
                      }
                      className={`h-full w-full rounded-full bg-accent ${
                        reducedMotion ? "" : "feedback-goal-bar"
                      }`}
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onDismiss}
              aria-label={t("feedback.dismiss")}
              className="shrink-0 rounded-full p-1 text-subtle transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
