import { describe, expect, it } from "vitest";

import {
  clampPctForCss,
  formatCop,
  formatDate,
  formatDecimalInputDisplay,
  formatFxRate,
  formatMoney,
  formatPct,
  formatUsd,
  isNegativeMoney,
  isZeroMoney,
  MASKED_AMOUNT,
  parseDecimalInputToApiString,
} from "../money";

describe("string-only money formatters", () => {
  it("formats large COP strings without floating-point precision loss", () => {
    expect(formatCop("12345678901234567.00")).toBe("$12,345,678,901,234,567");
    expect(formatCop("13121995.49")).toBe("$13,121,995");
    expect(formatCop("13121995.50")).toBe("$13,121,996");
    expect(formatCop("-75000.00")).toBe("-$75,000");
    expect(formatCop("-0.00")).toBe("$0");
  });

  it("formats USD and native currencies with 2 decimals", () => {
    expect(formatUsd("2294.50")).toBe("$2,294.50");
    expect(formatMoney("250.50", "USD")).toBe("US$250.50");
    expect(formatMoney("500000.00", "COP")).toBe("$500,000");
  });

  it("detects zero and negative money strings accurately", () => {
    expect(isZeroMoney("0.00")).toBe(true);
    expect(isZeroMoney("-0.00")).toBe(true);
    expect(isZeroMoney("0.01")).toBe(false);
    expect(isNegativeMoney("-10.00")).toBe(true);
    expect(isNegativeMoney("-0.00")).toBe(false);
    expect(isNegativeMoney("10.00")).toBe(false);
  });

  it("formats FX rates and percentages cleanly", () => {
    expect(formatFxRate("3500.000000")).toBe("3,500.00");
    expect(formatFxRate("3431.521750")).toBe("3,431.52175");
    expect(formatPct("78.19", 2)).toBe("78.19%");
    expect(clampPctForCss("125.00")).toBe("100%");
    expect(clampPctForCss("-5.00")).toBe("0%");
    expect(clampPctForCss("42.50")).toBe("42.50%");
  });

  it("supports dot number separators, date formatting, and discreet masking", () => {
    expect(formatCop("12500000.00", { numberFormat: "dot" })).toBe("$12.500.000");
    expect(formatUsd("1234.50", { numberFormat: "dot" })).toBe("$1.234,50");
    expect(formatCop("12500000.00", { masked: true })).toBe(MASKED_AMOUNT);
    expect(formatMoney("250.50", "USD", { masked: true })).toBe(MASKED_AMOUNT);
    expect(formatDate("2026-12-30", "YYYY-MM-DD")).toBe("2026-12-30");
    expect(formatDate("2026-12-30", "DD/MM/YYYY")).toBe("30/12/2026");
  });

  it("formats and parses Net Worth Floor inputs cleanly without trailing .00", () => {
    expect(formatDecimalInputDisplay("10000000.00", "comma")).toBe("10,000,000");
    expect(formatDecimalInputDisplay("10000000.00", "dot")).toBe("10.000.000");
    expect(formatDecimalInputDisplay("10000000.50", "comma")).toBe("10,000,000.5");
    expect(formatDecimalInputDisplay("10000000.50", "dot")).toBe("10.000.000,5");

    // Comma mode: grouped and raw
    expect(parseDecimalInputToApiString("10,000,000", "comma")).toBe("10000000");
    expect(parseDecimalInputToApiString("10000000", "comma")).toBe("10000000");
    expect(parseDecimalInputToApiString("10,000,000.50", "comma")).toBe("10000000.50");
    expect(parseDecimalInputToApiString("10000000.50", "comma")).toBe("10000000.50");

    // Dot mode: grouped and raw unformatted
    expect(parseDecimalInputToApiString("10.000.000", "dot")).toBe("10000000");
    expect(parseDecimalInputToApiString("10.000.000,50", "dot")).toBe("10000000.50");
    expect(parseDecimalInputToApiString("10000000", "dot")).toBe("10000000");
    expect(parseDecimalInputToApiString("10000000.50", "dot")).toBe("10000000.50");

    // Invalid values rejected
    expect(parseDecimalInputToApiString("-500", "comma")).toBeNull();
    expect(parseDecimalInputToApiString("abc", "comma")).toBeNull();
    expect(parseDecimalInputToApiString("10.2.3", "dot")).toBeNull();
  });
});
