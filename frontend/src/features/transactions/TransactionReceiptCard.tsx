import { AlertTriangle, Pencil, ReceiptText, Trash2, X } from "lucide-react";

import { MoneyDisplay } from "../../components/ui/MoneyDisplay";
import { useFormatters } from "../../lib/appSettings";
import { getCategoryIconBadge } from "../../lib/categoryIcons";
import { useT, type TranslationKey } from "../../lib/i18n";
import { MASKED_AMOUNT } from "../../lib/money";
import type { Transaction, TransactionType } from "../../lib/types";

interface TransactionReceiptCardProps {
  transaction: Transaction | null;
  onEdit: (txn: Transaction) => void;
  onDelete: (txn: Transaction) => void;
  isOffline?: boolean;
  onClose?: () => void;
}

const TYPE_KEY_MAP: Record<TransactionType, TranslationKey> = {
  Expense: "txn.type.Expense",
  Income: "txn.type.Income",
  Transfer: "txn.type.Transfer",
  Lend: "txn.type.Lend",
  Return: "txn.type.Return",
};

function signedReceiptAmount(
  txn: Transaction,
  formatMoneyFn: (raw: string, currency: Transaction["currency"]) => string,
): { text: string; toneClass: string } {
  const formatted = formatMoneyFn(txn.amount, txn.currency);
  if (formatted === MASKED_AMOUNT) {
    return {
      text: MASKED_AMOUNT,
      toneClass:
        txn.transaction_type === "Income"
          ? "text-positive"
          : txn.transaction_type === "Expense"
            ? "text-expense"
            : "text-ink",
    };
  }
  if (txn.transaction_type === "Income") {
    return { text: `+${formatted}`, toneClass: "text-positive" };
  }
  if (txn.transaction_type === "Expense") {
    return { text: `-${formatted}`, toneClass: "text-expense" };
  }
  return { text: formatted, toneClass: "text-ink" };
}

export function TransactionReceiptCard({
  transaction,
  onEdit,
  onDelete,
  isOffline = false,
  onClose,
}: TransactionReceiptCardProps) {
  const fmt = useFormatters();
  const t = useT();

  if (!transaction) {
    return (
      <section
        aria-label={t("txn.receipt.eyebrow")}
        className="relative flex min-h-[280px] flex-col items-center justify-center overflow-hidden rounded-3xl bg-surface p-6 text-center"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-32 opacity-[0.06] dark:opacity-[0.1]"
          style={{
            background:
              "radial-gradient(ellipse 75% 100% at 50% 0%, var(--accent), transparent 72%)",
          }}
        />
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-2 text-subtle">
          <ReceiptText className="h-5 w-5 stroke-[1.7]" />
        </span>
        <p className="mt-3 max-w-[220px] text-xs text-muted">{t("txn.receipt.empty")}</p>
      </section>
    );
  }

  const badge = getCategoryIconBadge(transaction.category, transaction.transaction_type);
  const Icon = badge.icon;
  const localizedType = t(TYPE_KEY_MAP[transaction.transaction_type]);
  const title = transaction.description || transaction.category || localizedType;
  const signed = signedReceiptAmount(transaction, fmt.money);

  const isRouteType =
    transaction.transaction_type === "Transfer" ||
    transaction.transaction_type === "Lend" ||
    transaction.transaction_type === "Return";

  const accountValue =
    transaction.from_account_name && transaction.to_account_name
      ? `${transaction.from_account_name} → ${transaction.to_account_name}`
      : (transaction.from_account_name ?? transaction.to_account_name);

  const showCategory =
    (transaction.transaction_type === "Expense" || transaction.transaction_type === "Income") &&
    Boolean(transaction.category);

  const isUsd = transaction.currency === "USD";
  const hasTransferId = Boolean(transaction.transfer_id);

  return (
    <section
      aria-label={t("txn.receipt.eyebrow")}
      data-testid="transaction-receipt-inspector"
      className="relative flex flex-col overflow-hidden rounded-3xl bg-surface p-5 sm:p-6"
    >
      {/* Whisper-soft top-edge ambient glow */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-36 opacity-[0.06] dark:opacity-[0.11]"
        style={{
          background: "radial-gradient(ellipse 75% 100% at 50% 0%, var(--accent), transparent 72%)",
        }}
      />

      {/* Eyebrow & optional sheet close button */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-subtle">
          {t("txn.receipt.eyebrow")}
        </span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t("txn.receipt.close")}
            className="rounded-full p-1 text-muted transition hover:bg-surface-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Identity + Hero Amount */}
      <div className="relative z-10 mt-4 flex flex-col items-start gap-3">
        <div className="flex w-full items-center gap-3">
          <span
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${badge.bgClass} ${badge.textClass}`}
          >
            <Icon className="h-5 w-5 stroke-[1.85]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold tracking-tight text-ink sm:text-lg">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-muted">{fmt.date(transaction.date)}</p>
          </div>
        </div>

        <div className="pt-1">
          <div
            className={`text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl ${signed.toneClass}`}
          >
            <MoneyDisplay value={signed.text} />
          </div>
          {isUsd && (
            <div className="mt-1 text-xs text-muted tabular-nums">
              {fmt.cop(transaction.cop_equivalent)}
            </div>
          )}
        </div>
      </div>

      {/* Hairline Metadata Rows (strictly real populated fields only) */}
      <dl className="relative z-10 mt-5 divide-y divide-hairline border-t border-hairline text-xs">
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-muted">{t("txn.receipt.date")}</dt>
          <dd className="font-medium text-ink tabular-nums">{fmt.date(transaction.date)}</dd>
        </div>

        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-muted">{t("txn.receipt.type")}</dt>
          <dd className="font-medium text-ink">{localizedType}</dd>
        </div>

        {accountValue && (
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-muted">
              {isRouteType ? t("txn.receipt.route") : t("txn.receipt.account")}
            </dt>
            <dd className="truncate text-right font-medium text-ink">{accountValue}</dd>
          </div>
        )}

        {showCategory && (
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-muted">{t("txn.receipt.category")}</dt>
            <dd className="truncate text-right font-medium text-ink">{transaction.category}</dd>
          </div>
        )}

        {transaction.goal_name && (
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-muted">{t("txn.receipt.goal")}</dt>
            <dd>
              <span className="inline-flex rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent">
                {transaction.goal_name}
              </span>
            </dd>
          </div>
        )}

        {isUsd && (
          <>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted">{t("txn.receipt.lockedFxRate")}</dt>
              <dd className="tabular-nums">
                {transaction.fx_rate ? (
                  <span className="font-medium text-ink">{fmt.fxRate(transaction.fx_rate)}</span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning">
                    <AlertTriangle className="h-3 w-3" />
                    {t("txn.receipt.missingFx")}
                  </span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted">{t("txn.receipt.copEquivalent")}</dt>
              <dd className="font-medium text-ink tabular-nums">
                {fmt.cop(transaction.cop_equivalent)}
              </dd>
            </div>
          </>
        )}

        {hasTransferId && (
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-muted">{t("txn.receipt.fxTransfer")}</dt>
            <dd className="font-mono text-[11px] font-medium text-info">
              {transaction.transfer_id}
            </dd>
          </div>
        )}
      </dl>

      {/* Footer Actions */}
      <div className="relative z-10 mt-5 flex items-center gap-2 border-t border-hairline pt-4">
        <button
          type="button"
          disabled={isOffline}
          title={isOffline ? t("common.offlineDisabled") : t("txn.receipt.edit")}
          onClick={() => onEdit(transaction)}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-surface-2 px-4 py-2 text-xs font-medium text-ink transition hover:bg-surface-3 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Pencil className="h-3.5 w-3.5" />
          <span>{t("txn.receipt.edit")}</span>
        </button>
        <button
          type="button"
          disabled={isOffline}
          title={isOffline ? t("common.offlineDisabled") : t("txn.receipt.delete")}
          onClick={() => onDelete(transaction)}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-expense-soft px-4 py-2 text-xs font-medium text-expense transition hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>{t("txn.receipt.delete")}</span>
        </button>
      </div>
    </section>
  );
}
