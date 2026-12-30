import { createContext, useContext } from "react";

import type { Currency, GoalMetrics, Transaction, TransactionType } from "../../lib/types";

export type ExpenseAnimationFamily =
  "transport" | "food" | "subscriptions" | "personal" | "health" | "default";

export interface TransactionFeedbackEvent {
  id: number;
  transactionId?: number;
  kind: "income" | "expense" | "transfer" | "fx";
  transactionType: TransactionType;
  amount: string;
  currency: Currency;
  category?: string;
  description?: string;
  fromAccountName?: string | null;
  toAccountName?: string | null;
  fromCurrency?: Currency;
  toCurrency?: Currency;
  toAmount?: string;
  goalName?: string | null;
  goalProgressPct?: number | null;
}

export interface TransactionFeedbackContextValue {
  emitTransaction: (txn: Transaction, goals?: GoalMetrics[]) => void;
  emitFxTransfer: (
    result: { transfer_id: string; outgoing: Transaction; incoming: Transaction },
    goals?: GoalMetrics[],
  ) => void;
  dismiss: () => void;
  recentTransactionId: number | null;
}

const NOOP_CONTEXT: TransactionFeedbackContextValue = {
  emitTransaction: () => {},
  emitFxTransfer: () => {},
  dismiss: () => {},
  recentTransactionId: null,
};

export const TransactionFeedbackContext =
  createContext<TransactionFeedbackContextValue>(NOOP_CONTEXT);

export function useTransactionFeedback(): TransactionFeedbackContextValue {
  return useContext(TransactionFeedbackContext);
}

/**
 * Maps an expense category string to its signature single-pass icon micro-animation family.
 */
export function resolveExpenseAnimationFamily(
  category: string | null | undefined,
): ExpenseAnimationFamily {
  const norm = (category ?? "").trim().toLowerCase();
  if (!norm) return "default";
  if (/(transport|uber|taxi|bus|metro|gas|fuel|gasolina|parking|travel|viaje|flight)/.test(norm)) {
    return "transport";
  }
  if (/(food|comida|dining|grocer|coffee|cafe|restaurant|almuerzo)/.test(norm)) {
    return "food";
  }
  if (/(subscrip|stream|netflix|spotify|icloud|membership|plan|utilit|internet|bill)/.test(norm)) {
    return "subscriptions";
  }
  if (/(health|salud|gym|med|doctor|pharma|clinic)/.test(norm)) {
    return "health";
  }
  if (/(personal|gift|regalo|present|shop|cloth|ropa|compra|beauty|care|barber)/.test(norm)) {
    return "personal";
  }
  return "default";
}
