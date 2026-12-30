import type { CSSProperties } from "react";

import { isNegativeMoney } from "./money";
import type { Account } from "./types";

export type AccountCardArchetype =
  "bank" | "credit" | "vault" | "cdt" | "cash" | "receivable" | "liability";

export type AccountPresentationKind = "wallet" | "obligation";

export type AccountFilter = "all" | "liquid" | "usd" | "vaults";

export type AccountBrandTone =
  "nu" | "pibank" | "arq" | "cop-paper" | "usd-paper" | "obsidian" | "certificate" | "default";

export type AccountCardMotif = "emv" | "metal" | "vault" | "certificate" | "banknote" | "slip";

export interface AccountCardStyle {
  archetype: AccountCardArchetype;
  presentationKind: AccountPresentationKind;
  brandTone: AccountBrandTone;
  motif: AccountCardMotif;
  /** Pure CSS background gradient/texture for physical wallet cards (undefined for theme-native slips). */
  surfaceStyle?: CSSProperties;
  /** Dual-mode container classes (rim, shadow, surface). */
  containerClass: string;
  /** Accent stripe or inner border treatment. */
  accentClass: string;
  /** Primary balance text color class (handles luminous negative contrast on dark cards). */
  balanceClass: string;
  /** Pill class for account type / currency badge on card face. */
  badgeClass: string;
  /** Secondary pill class (e.g. USD highlight badge). */
  currencyBadgeClass: string;
  /** Whether the account currently carries a negative balance. */
  isNegative: boolean;
}

export type AccountStyleInput = Pick<
  Account,
  "name" | "account_type" | "currency" | "is_available" | "current_balance"
>;

const CASH_NAME_RE = /\bcash\b/i;
const NU_NAME_RE = /\bnu\b|nubank/i;
const PIBANK_NAME_RE = /\bpibank\b|pi\s*bank/i;
const ARQ_NAME_RE = /\barq\b/i;

/**
 * True when an account is an IOU / obligation (Receivable or Liability)
 * that should render as a calm tonal receipt slip outside the physical wallet deck.
 */
export function isObligationAccount(account: Pick<Account, "account_type">): boolean {
  return account.account_type === "Receivable" || account.account_type === "Liability";
}

/**
 * True when a non-obligation account represents physical cash, either by type ("Cash")
 * or by word-boundary name match (e.g. "USD cash" stored as Savings).
 */
export function isCashAccount(account: Pick<Account, "name" | "account_type">): boolean {
  if (isObligationAccount(account)) return false;
  return account.account_type === "Cash" || CASH_NAME_RE.test(account.name);
}

/**
 * True for Savings / CDT vault accounts (excluding cash-named accounts like "USD cash").
 */
export function isVaultAccount(account: Pick<Account, "name" | "account_type">): boolean {
  if (isCashAccount(account)) return false;
  return account.account_type === "Savings" || account.account_type === "CDT";
}

/**
 * Pure predicate for Accounts page count-only filter pills.
 */
export function matchesAccountFilter(
  account: Pick<Account, "name" | "account_type" | "currency" | "is_available">,
  filter: AccountFilter,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "liquid":
      return account.is_available;
    case "usd":
      return account.currency === "USD";
    case "vaults":
      return isVaultAccount(account);
  }
}

/**
 * Count-only summary for the filter strip (never sums balances on the client).
 */
export function countAccountsByFilter(
  accounts: readonly Pick<Account, "name" | "account_type" | "currency" | "is_available">[],
): Record<AccountFilter, number> {
  const counts: Record<AccountFilter, number> = {
    all: accounts.length,
    liquid: 0,
    usd: 0,
    vaults: 0,
  };
  for (const acc of accounts) {
    if (acc.is_available) counts.liquid += 1;
    if (acc.currency === "USD") counts.usd += 1;
    if (isVaultAccount(acc)) counts.vaults += 1;
  }
  return counts;
}

const WALLET_BASE_CLASS =
  "text-white ring-1 ring-black/12 shadow-[0_12px_28px_-12px_rgba(15,23,20,0.34)] dark:ring-white/10 dark:shadow-[0_10px_28px_-10px_rgba(0,0,0,0.72)]";

const WALLET_BADGE_CLASS = "bg-white/12 text-white/90 ring-1 ring-white/12";
const WALLET_USD_BADGE_CLASS = "bg-sky-300/18 text-sky-100 ring-1 ring-sky-200/25";
const WALLET_COP_BADGE_CLASS = "bg-emerald-300/15 text-emerald-100 ring-1 ring-emerald-200/20";

/**
 * Maps an Account to a quiet-luxury physical card archetype or tonal obligation slip.
 * Pure, deterministic, zero external assets, zero floating-point math.
 */
export function getAccountCardStyle(account: AccountStyleInput): AccountCardStyle {
  const isNegative = isNegativeMoney(account.current_balance);
  const name = account.name ?? "";
  const isUsd = account.currency === "USD";
  const currencyBadgeClass = isUsd ? WALLET_USD_BADGE_CLASS : WALLET_COP_BADGE_CLASS;

  // 1. Receivables & Liabilities -> Calm tonal receipt/ledger slips (never fake bank cards)
  if (account.account_type === "Receivable") {
    return {
      archetype: "receivable",
      presentationKind: "obligation",
      brandTone: "default",
      motif: "slip",
      containerClass:
        "bg-surface ring-1 ring-positive/18 shadow-[0_4px_16px_-10px_rgba(7,137,93,0.18)] dark:bg-surface dark:ring-positive/20 dark:shadow-none",
      accentClass: "bg-positive-soft text-positive",
      balanceClass: isNegative ? "text-expense" : "text-positive",
      badgeClass: "bg-positive-soft text-positive",
      currencyBadgeClass: isUsd ? "bg-info-soft text-info" : "bg-positive-soft text-positive",
      isNegative,
    };
  }

  if (account.account_type === "Liability") {
    return {
      archetype: "liability",
      presentationKind: "obligation",
      brandTone: "default",
      motif: "slip",
      containerClass:
        "bg-surface ring-1 ring-expense/18 shadow-[0_4px_16px_-10px_rgba(194,82,82,0.18)] dark:bg-surface dark:ring-expense/20 dark:shadow-none",
      accentClass: "bg-expense-soft text-expense",
      balanceClass: isNegative ? "text-expense" : "text-ink",
      badgeClass: "bg-expense-soft text-expense",
      currencyBadgeClass: isUsd ? "bg-info-soft text-info" : "bg-expense-soft text-expense",
      isNegative,
    };
  }

  // 2. Cash (type === "Cash" OR word-boundary "cash" in name, e.g. "USD cash") -> Paper banknote
  if (isCashAccount(account)) {
    const brandTone: AccountBrandTone = isUsd ? "usd-paper" : "cop-paper";
    const surfaceStyle: CSSProperties = isUsd
      ? {
          backgroundImage:
            "radial-gradient(circle at 86% 18%, rgba(167, 214, 206, 0.14), transparent 52%), linear-gradient(145deg, #21373a 0%, #192a2e 55%, #132124 100%)",
        }
      : {
          backgroundImage:
            "radial-gradient(circle at 86% 18%, rgba(182, 214, 186, 0.14), transparent 52%), linear-gradient(145deg, #25382e 0%, #1d2d25 55%, #16221c 100%)",
        };

    return {
      archetype: "cash",
      presentationKind: "wallet",
      brandTone,
      motif: "banknote",
      surfaceStyle,
      containerClass: WALLET_BASE_CLASS,
      accentClass: isUsd ? "border-teal-200/20" : "border-emerald-200/20",
      balanceClass: isNegative ? "text-[#F6A5A0]" : "text-white",
      badgeClass: WALLET_BADGE_CLASS,
      currencyBadgeClass,
      isNegative,
    };
  }

  // 3. Credit Card -> Matte obsidian/titanium metal card with subtle diagonal sheen
  if (account.account_type === "Credit Card") {
    return {
      archetype: "credit",
      presentationKind: "wallet",
      brandTone: "obsidian",
      motif: "metal",
      surfaceStyle: {
        backgroundImage:
          "linear-gradient(128deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0.01) 34%, rgba(255,255,255,0.05) 54%, rgba(255,255,255,0) 76%), linear-gradient(150deg, #22252a 0%, #16181c 52%, #101215 100%)",
      },
      containerClass: WALLET_BASE_CLASS,
      accentClass: isNegative ? "text-[#F5A39C]" : "text-white/55",
      balanceClass: isNegative ? "text-[#F7A19A]" : "text-white",
      badgeClass: WALLET_BADGE_CLASS,
      currencyBadgeClass,
      isNegative,
    };
  }

  // 4. CDT / Term Deposit -> Structured locked certificate pass
  if (account.account_type === "CDT") {
    const isNu = NU_NAME_RE.test(name);
    const brandTone: AccountBrandTone = isNu ? "nu" : "certificate";
    const surfaceStyle: CSSProperties = isNu
      ? {
          backgroundImage:
            "radial-gradient(circle at 90% 10%, rgba(196, 152, 224, 0.14), transparent 55%), linear-gradient(145deg, #2b2135 0%, #201829 55%, #181220 100%)",
        }
      : {
          backgroundImage:
            "radial-gradient(circle at 90% 10%, rgba(132, 196, 186, 0.13), transparent 55%), linear-gradient(145deg, #1d2d30 0%, #162326 55%, #111b1e 100%)",
        };

    return {
      archetype: "cdt",
      presentationKind: "wallet",
      brandTone,
      motif: "certificate",
      surfaceStyle,
      containerClass: WALLET_BASE_CLASS,
      accentClass: isNu ? "border-purple-200/20" : "border-teal-200/20",
      balanceClass: isNegative ? "text-[#F6A5A0]" : "text-white",
      badgeClass: WALLET_BADGE_CLASS,
      currencyBadgeClass,
      isNegative,
    };
  }

  // 5. Savings / Vault -> Brushed matte vault card (no payment chip)
  if (account.account_type === "Savings") {
    let brandTone: AccountBrandTone = "default";
    let surfaceStyle: CSSProperties = {
      backgroundImage:
        "radial-gradient(circle at 88% 16%, rgba(112, 196, 162, 0.13), transparent 52%), linear-gradient(145deg, #1a2c27 0%, #14221f 55%, #0f1917 100%)",
    };

    if (NU_NAME_RE.test(name)) {
      brandTone = "nu";
      surfaceStyle = {
        backgroundImage:
          "radial-gradient(circle at 88% 16%, rgba(198, 152, 232, 0.16), transparent 54%), linear-gradient(145deg, #2f1f3d 0%, #23172e 55%, #191122 100%)",
      };
    } else if (PIBANK_NAME_RE.test(name)) {
      brandTone = "pibank";
      surfaceStyle = {
        backgroundImage:
          "radial-gradient(circle at 88% 16%, rgba(132, 174, 224, 0.16), transparent 54%), linear-gradient(145deg, #1e2d40 0%, #172333 55%, #111a26 100%)",
      };
    } else if (ARQ_NAME_RE.test(name) || isUsd) {
      brandTone = "arq";
      surfaceStyle = {
        backgroundImage:
          "radial-gradient(circle at 88% 16%, rgba(124, 202, 208, 0.16), transparent 54%), linear-gradient(145deg, #1b3136 0%, #14262a 55%, #0f1d21 100%)",
      };
    }

    return {
      archetype: "vault",
      presentationKind: "wallet",
      brandTone,
      motif: "vault",
      surfaceStyle,
      containerClass: WALLET_BASE_CLASS,
      accentClass: "border-white/12",
      balanceClass: isNegative ? "text-[#F6A5A0]" : "text-white",
      badgeClass: WALLET_BADGE_CLASS,
      currencyBadgeClass,
      isNegative,
    };
  }

  // 6. Bank / Debit (and any unknown fallback) -> Sleek matte satin card with EMV chip
  const isNuBank = NU_NAME_RE.test(name);
  const brandTone: AccountBrandTone = isNuBank ? "nu" : "default";
  const surfaceStyle: CSSProperties = isNuBank
    ? {
        backgroundImage:
          "radial-gradient(circle at 18% 14%, rgba(206, 158, 240, 0.16), transparent 52%), linear-gradient(140deg, #332042 0%, #241730 56%, #1a1123 100%)",
      }
    : {
        backgroundImage:
          "radial-gradient(circle at 18% 14%, rgba(132, 186, 168, 0.13), transparent 52%), linear-gradient(140deg, #1e2629 0%, #161c1f 56%, #101517 100%)",
      };

  return {
    archetype: "bank",
    presentationKind: "wallet",
    brandTone,
    motif: "emv",
    surfaceStyle,
    containerClass: WALLET_BASE_CLASS,
    accentClass: "border-white/12",
    balanceClass: isNegative ? "text-[#F6A5A0]" : "text-white",
    badgeClass: WALLET_BADGE_CLASS,
    currencyBadgeClass,
    isNegative,
  };
}
