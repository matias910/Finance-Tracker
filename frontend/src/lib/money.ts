import type { Currency } from "./types";

/**
 * Pure string-based monetary display formatters.
 * NEVER uses JavaScript floating-point arithmetic for monetary values.
 */

interface DecimalParts {
  negative: boolean;
  intDigits: string;
  fracDigits: string;
}

function parseDecimalString(raw: string | null | undefined): DecimalParts {
  if (!raw) {
    return { negative: false, intDigits: "0", fracDigits: "" };
  }
  const trimmed = raw.trim();
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    return { negative: false, intDigits: "0", fracDigits: "" };
  }
  const sign = match[1] === "-";
  const intDigits = match[2].replace(/^0+(?=\d)/, "");
  const fracDigits = match[3] ?? "";
  const allZero = /^0+$/.test(intDigits) && /^0*$/.test(fracDigits);
  return {
    negative: sign && !allZero,
    intDigits,
    fracDigits,
  };
}

/**
 * String-based ROUND_HALF_UP to `places` decimal digits (pure digit arithmetic, zero float).
 */
function roundDecimalString(raw: string | null | undefined, places: number): DecimalParts {
  const { negative, intDigits, fracDigits } = parseDecimalString(raw);
  const paddedFrac = fracDigits.padEnd(places + 1, "0");
  const keptFrac = paddedFrac.slice(0, places);
  const nextDigit = paddedFrac[places] ?? "0";

  if (nextDigit < "5") {
    const allZero = /^0+$/.test(intDigits) && /^0*$/.test(keptFrac);
    return { negative: negative && !allZero, intDigits, fracDigits: keptFrac };
  }

  // Carry +1 through digits from right to left
  const combined = (intDigits + keptFrac).split("");
  let carry = 1;
  for (let i = combined.length - 1; i >= 0 && carry > 0; i -= 1) {
    const sum = combined[i].charCodeAt(0) - 48 + carry;
    if (sum === 10) {
      combined[i] = "0";
      carry = 1;
    } else {
      combined[i] = String.fromCharCode(48 + sum);
      carry = 0;
    }
  }
  if (carry > 0) {
    combined.unshift("1");
  }

  const joined = combined.join("");
  const newInt = places > 0 ? joined.slice(0, joined.length - places) : joined;
  const newFrac = places > 0 ? joined.slice(joined.length - places) : "";
  const allZero = /^0+$/.test(newInt) && /^0*$/.test(newFrac);
  return {
    negative: negative && !allZero,
    intDigits: newInt || "0",
    fracDigits: newFrac,
  };
}

function addThousandsCommas(intDigits: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function isZeroMoney(raw: string | null | undefined): boolean {
  const { intDigits, fracDigits } = parseDecimalString(raw);
  return /^0+$/.test(intDigits) && /^0*$/.test(fracDigits);
}

export function isNegativeMoney(raw: string | null | undefined): boolean {
  return parseDecimalString(raw).negative;
}

export function formatCop(raw: string | null | undefined, options?: { decimals?: number }): string {
  const decimals = options?.decimals ?? 0;
  const { negative, intDigits, fracDigits } = roundDecimalString(raw, decimals);
  const sign = negative ? "-" : "";
  const body = addThousandsCommas(intDigits) + (decimals > 0 ? `.${fracDigits}` : "");
  return `${sign}$${body}`;
}

export function formatUsd(
  raw: string | null | undefined,
  options?: { decimals?: number; prefix?: string },
): string {
  const decimals = options?.decimals ?? 2;
  const prefix = options?.prefix ?? "$";
  const { negative, intDigits, fracDigits } = roundDecimalString(raw, decimals);
  const sign = negative ? "-" : "";
  const body = addThousandsCommas(intDigits) + (decimals > 0 ? `.${fracDigits}` : "");
  return `${sign}${prefix}${body}`;
}

export function formatMoney(
  raw: string | null | undefined,
  currency: Currency,
  options?: { compactCop?: boolean; usdPrefix?: string },
): string {
  if (currency === "USD") {
    return formatUsd(raw, { decimals: 2, prefix: options?.usdPrefix ?? "US$" });
  }
  return formatCop(raw, { decimals: options?.compactCop ? 0 : 0 });
}

export function formatPct(raw: string | null | undefined, decimals = 2): string {
  const { negative, intDigits, fracDigits } = roundDecimalString(raw, decimals);
  const sign = negative ? "-" : "";
  const body = intDigits + (decimals > 0 ? `.${fracDigits}` : "");
  return `${sign}${body}%`;
}

export function formatFxRate(raw: string | null | undefined): string {
  const { negative, intDigits, fracDigits } = parseDecimalString(raw);
  const sign = negative ? "-" : "";
  const trimmedFrac = fracDigits.replace(/0+$/, "");
  const displayFrac = trimmedFrac.length >= 2 ? trimmedFrac : fracDigits.slice(0, 2);
  return `${sign}${addThousandsCommas(intDigits)}${displayFrac ? `.${displayFrac}` : ""}`;
}

/**
 * Clamp a backend-computed percentage string to [0, 100] purely for CSS width styling.
 */
export function clampPctForCss(raw: string | null | undefined): string {
  const { negative, intDigits, fracDigits } = roundDecimalString(raw, 2);
  if (negative) return "0%";
  if (intDigits.length > 3 || (intDigits.length === 3 && intDigits > "100")) {
    return "100%";
  }
  if (intDigits === "100") return "100%";
  return `${intDigits}.${fracDigits}%`;
}

/**
 * Parse a backend decimal string into a JS number ONLY for visual chart SVG coordinates.
 * Never use this for monetary calculations or displayed text.
 */
export function toChartCoordinate(raw: string | null | undefined): number {
  if (!raw) return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

export function formatShortAxisCop(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    const m = abs / 1_000_000;
    return `${sign}$${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}$${Math.round(abs / 1_000)}k`;
  }
  return `${sign}$${Math.round(abs)}`;
}
