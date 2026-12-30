import { describe, expect, it } from "vitest";

import {
  countAccountsByFilter,
  getAccountCardStyle,
  isCashAccount,
  isObligationAccount,
  isVaultAccount,
  matchesAccountFilter,
  type AccountStyleInput,
} from "../accountCardStyles";

function makeAcc(overrides: Partial<AccountStyleInput>): AccountStyleInput {
  return {
    name: "Generic Account",
    account_type: "Bank",
    currency: "COP",
    is_available: true,
    current_balance: "1000000.00",
    ...overrides,
  };
}

describe("accountCardStyles", () => {
  it("classifies Bank accounts with EMV chip motif and brand-aware Nu undertone", () => {
    const nuMain = getAccountCardStyle(makeAcc({ name: "Nu Main", account_type: "Bank" }));
    expect(nuMain.archetype).toBe("bank");
    expect(nuMain.presentationKind).toBe("wallet");
    expect(nuMain.motif).toBe("emv");
    expect(nuMain.brandTone).toBe("nu");

    const generic = getAccountCardStyle(makeAcc({ name: "Bancolombia", account_type: "Bank" }));
    expect(generic.archetype).toBe("bank");
    expect(generic.brandTone).toBe("default");
    expect(generic.motif).toBe("emv");
  });

  it("classifies Credit Card with matte metal motif and luminous negative balance accent", () => {
    const positiveCard = getAccountCardStyle(
      makeAcc({ name: "Credit Card", account_type: "Credit Card", current_balance: "0.00" }),
    );
    expect(positiveCard.archetype).toBe("credit");
    expect(positiveCard.motif).toBe("metal");
    expect(positiveCard.brandTone).toBe("obsidian");
    expect(positiveCard.isNegative).toBe(false);
    expect(positiveCard.balanceClass).toBe("text-white");

    const negativeCard = getAccountCardStyle(
      makeAcc({
        name: "Credit Card",
        account_type: "Credit Card",
        current_balance: "-450000.00",
      }),
    );
    expect(negativeCard.isNegative).toBe(true);
    expect(negativeCard.balanceClass).not.toBe("text-white");
  });

  it("classifies Savings vaults with brand/currency undertones and no payment chip", () => {
    const nuSav = getAccountCardStyle(makeAcc({ name: "Nu Savings", account_type: "Savings" }));
    expect(nuSav.archetype).toBe("vault");
    expect(nuSav.motif).toBe("vault");
    expect(nuSav.brandTone).toBe("nu");

    const piBank = getAccountCardStyle(
      makeAcc({ name: "PiBank", account_type: "Savings", is_available: false }),
    );
    expect(piBank.archetype).toBe("vault");
    expect(piBank.brandTone).toBe("pibank");

    const arqUsd = getAccountCardStyle(
      makeAcc({ name: "Arq USD", account_type: "Savings", currency: "USD", is_available: false }),
    );
    expect(arqUsd.archetype).toBe("vault");
    expect(arqUsd.brandTone).toBe("arq");
  });

  it("classifies CDT as a locked certificate pass", () => {
    const nuCdt = getAccountCardStyle(
      makeAcc({ name: "Nu CDT", account_type: "CDT", is_available: false }),
    );
    expect(nuCdt.archetype).toBe("cdt");
    expect(nuCdt.motif).toBe("certificate");
    expect(nuCdt.brandTone).toBe("nu");

    const genericCdt = getAccountCardStyle(
      makeAcc({ name: "Term Deposit", account_type: "CDT", is_available: false }),
    );
    expect(genericCdt.archetype).toBe("cdt");
    expect(genericCdt.brandTone).toBe("certificate");
  });

  it("classifies Cash and word-boundary cash-named Savings accounts (e.g. USD cash) as paper banknotes", () => {
    const copCash = getAccountCardStyle(makeAcc({ name: "Cash", account_type: "Cash" }));
    expect(copCash.archetype).toBe("cash");
    expect(copCash.motif).toBe("banknote");
    expect(copCash.brandTone).toBe("cop-paper");

    const usdCashStoredAsSavings = getAccountCardStyle(
      makeAcc({ name: "USD cash", account_type: "Savings", currency: "USD", is_available: false }),
    );
    expect(usdCashStoredAsSavings.archetype).toBe("cash");
    expect(usdCashStoredAsSavings.motif).toBe("banknote");
    expect(usdCashStoredAsSavings.brandTone).toBe("usd-paper");
    expect(isCashAccount({ name: "USD cash", account_type: "Savings" })).toBe(true);
    expect(isVaultAccount({ name: "USD cash", account_type: "Savings" })).toBe(false);

    // Word boundary check: "Cashback Card" should NOT be misclassified as physical cash
    expect(isCashAccount({ name: "Cashback Card", account_type: "Credit Card" })).toBe(false);
  });

  it("classifies Receivable and Liability as tonal obligation slips outside the wallet deck", () => {
    const lent = getAccountCardStyle(
      makeAcc({ name: "Money Lent", account_type: "Receivable", is_available: false }),
    );
    expect(lent.archetype).toBe("receivable");
    expect(lent.presentationKind).toBe("obligation");
    expect(lent.motif).toBe("slip");
    expect(isObligationAccount({ account_type: "Receivable" })).toBe(true);

    const borrowed = getAccountCardStyle(
      makeAcc({
        name: "Money Borrowed",
        account_type: "Liability",
        is_available: false,
        current_balance: "-200000.00",
      }),
    );
    expect(borrowed.archetype).toBe("liability");
    expect(borrowed.presentationKind).toBe("obligation");
    expect(borrowed.motif).toBe("slip");
    expect(isObligationAccount({ account_type: "Liability" })).toBe(true);

    // Even if a Receivable has "cash" in its name, it stays an obligation slip
    expect(isCashAccount({ name: "Cash Lent", account_type: "Receivable" })).toBe(false);
  });

  it("computes count-only filters accurately, excluding cash-named accounts from Vaults", () => {
    const accounts: AccountStyleInput[] = [
      makeAcc({ name: "Nu Main", account_type: "Bank", currency: "COP", is_available: true }),
      makeAcc({ name: "Cash", account_type: "Cash", currency: "COP", is_available: true }),
      makeAcc({ name: "PiBank", account_type: "Savings", currency: "COP", is_available: false }),
      makeAcc({ name: "Nu CDT", account_type: "CDT", currency: "COP", is_available: false }),
      makeAcc({ name: "Arq USD", account_type: "Savings", currency: "USD", is_available: false }),
      makeAcc({ name: "USD cash", account_type: "Savings", currency: "USD", is_available: false }),
      makeAcc({
        name: "Money Lent",
        account_type: "Receivable",
        currency: "COP",
        is_available: false,
      }),
    ];

    expect(countAccountsByFilter(accounts)).toEqual({
      all: 7,
      liquid: 2,
      usd: 2,
      vaults: 3, // PiBank, Nu CDT, Arq USD (excludes USD cash)
    });

    expect(accounts.filter((a) => matchesAccountFilter(a, "vaults")).map((a) => a.name)).toEqual([
      "PiBank",
      "Nu CDT",
      "Arq USD",
    ]);
  });
});
