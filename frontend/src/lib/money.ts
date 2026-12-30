import type { Currency } from "./types";

/**
 * Pure string-based monetary and date display formatters.
 * NEVER uses JavaScript floating-point arithmetic for monetary values.
 */

export type NumberFormatPreference = "comma" | "dot";
export type DateFormatPreference = "YYYY-MM-DD" | "DD/MM/YYYY";

export const MASKED_AMOUNT = "••••••";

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

function formatGroupedDigits(
  intDigits: string,
  fracDigits: string,
  numberFormat: NumberFormatPreference = "comma",
): string {
  const thousandsSep = numberFormat === "dot" ? "." : ",";
  const decimalSep = numberFormat === "dot" ? "," : ".";
  const groupedInt = intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, thousandsSep);
  return fracDigits ? `${groupedInt}${decimalSep}${fracDigits}` : groupedInt;
}

export function isZeroMoney(raw: string | null | undefined): boolean {
  const { intDigits, fracDigits } = parseDecimalString(raw);
  return /^0+$/.test(intDigits) && /^0*$/.test(fracDigits);
}

export function isNegativeMoney(raw: string | null | undefined): boolean {
  return parseDecimalString(raw).negative;
}

export function formatCop(
  raw: string | null | undefined,
  options?: { decimals?: number; numberFormat?: NumberFormatPreference; masked?: boolean },
): string {
  if (options?.masked) return MASKED_AMOUNT;
  const decimals = options?.decimals ?? 0;
  const { negative, intDigits, fracDigits } = roundDecimalString(raw, decimals);
  const sign = negative ? "-" : "";
  const body = formatGroupedDigits(
    intDigits,
    decimals > 0 ? fracDigits : "",
    options?.numberFormat ?? "comma",
  );
  return `${sign}$${body}`;
}

export function formatUsd(
  raw: string | null | undefined,
  options?: {
    decimals?: number;
    prefix?: string;
    numberFormat?: NumberFormatPreference;
    masked?: boolean;
  },
): string {
  if (options?.masked) return MASKED_AMOUNT;
  const decimals = options?.decimals ?? 2;
  const prefix = options?.prefix ?? "$";
  const { negative, intDigits, fracDigits } = roundDecimalString(raw, decimals);
  const sign = negative ? "-" : "";
  const body = formatGroupedDigits(
    intDigits,
    decimals > 0 ? fracDigits : "",
    options?.numberFormat ?? "comma",
  );
  return `${sign}${prefix}${body}`;
}

export function formatMoney(
  raw: string | null | undefined,
  currency: Currency,
  options?: {
    compactCop?: boolean;
    usdPrefix?: string;
    numberFormat?: NumberFormatPreference;
    masked?: boolean;
  },
): string {
  if (options?.masked) return MASKED_AMOUNT;
  if (currency === "USD") {
    return formatUsd(raw, {
      decimals: 2,
      prefix: options?.usdPrefix ?? "US$",
      numberFormat: options?.numberFormat,
    });
  }
  return formatCop(raw, {
    decimals: options?.compactCop ? 0 : 0,
    numberFormat: options?.numberFormat,
  });
}

export function formatPct(
  raw: string | null | undefined,
  decimals = 2,
  options?: { numberFormat?: NumberFormatPreference },
): string {
  const { negative, intDigits, fracDigits } = roundDecimalString(raw, decimals);
  const sign = negative ? "-" : "";
  const decimalSep = options?.numberFormat === "dot" ? "," : ".";
  const body = intDigits + (decimals > 0 ? `${decimalSep}${fracDigits}` : "");
  return `${sign}${body}%`;
}

export function formatFxRate(
  raw: string | null | undefined,
  options?: { numberFormat?: NumberFormatPreference },
): string {
  const { negative, intDigits, fracDigits } = parseDecimalString(raw);
  const sign = negative ? "-" : "";
  const trimmedFrac = fracDigits.replace(/0+$/, "");
  const displayFrac = trimmedFrac.length >= 2 ? trimmedFrac : fracDigits.slice(0, 2);
  const body = formatGroupedDigits(intDigits, displayFrac, options?.numberFormat ?? "comma");
  return `${sign}${body}`;
}

export function formatDate(
  isoDate: string | null | undefined,
  format: DateFormatPreference = "YYYY-MM-DD",
): string {
  if (!isoDate) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  if (format === "DD/MM/YYYY") {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Pure string-based display formatter for editable decimal inputs (e.g. Net Worth Floor).
 * Strips trailing all-zero fractional parts (".00") and applies the user's grouping separator
 * while preserving non-zero decimals. Never uses JS float arithmetic.
 */
export function formatDecimalInputDisplay(
  raw: string | null | undefined,
  numberFormat: NumberFormatPreference = "comma",
): string {
  if (!raw || !raw.trim()) return "";
  const trimmed = raw.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return trimmed;
  const intDigits = match[1].replace(/^0+(?=\d)/, "");
  const fracDigits = (match[2] ?? "").replace(/0+$/, "");
  return formatGroupedDigits(intDigits, fracDigits, numberFormat);
}

/**
 * Pure string-based parser that converts user-typed or formatted non-negative monetary input
 * back to a strict backend Decimal string (dot decimal, max 2 decimal places, no grouping).
 * Accepts both grouped strings ("10,000,000" / "10.000.000") and raw numeric strings
 * ("10000000" / "10000000.50") cleanly in both comma and dot modes. Returns null if invalid.
 */
export function parseDecimalInputToApiString(
  raw: string,
  numberFormat: NumberFormatPreference = "comma",
): string | null {
  const compact = raw.trim().replace(/\s+/g, "");
  if (!compact) return null;

  let normalized = compact;
  if (numberFormat === "dot") {
    if (compact.includes(",")) {
      // Standard dot-mode with comma decimal: "10.000.000,50" or "10000000,50"
      if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(compact)) {
        return null;
      }
      normalized = compact.replace(/\./g, "").replace(",", ".");
    } else if (/^\d{1,3}(\.\d{3})+$/.test(compact)) {
      // Grouped integer in dot-mode: "10.000.000" or "1.000"
      normalized = compact.replace(/\./g, "");
    } else if (/^\d+(\.\d{1,2})?$/.test(compact)) {
      // Raw unformatted decimal string pasted or typed: "10000000" or "10000000.50"
      normalized = compact;
    } else {
      return null;
    }
  } else {
    if (compact.includes(",")) {
      // Grouped comma-mode: "10,000,000" or "10,000,000.50"
      if (!/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(compact)) {
        return null;
      }
      normalized = compact.replace(/,/g, "");
    } else if (/^\d+(\.\d{1,2})?$/.test(compact)) {
      // Raw unformatted string: "10000000" or "10000000.50"
      normalized = compact;
    } else {
      return null;
    }
  }

  const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!parts) return null;
  const intDigits = parts[1].replace(/^0+(?=\d)/, "");
  const fracDigits = parts[2];
  return fracDigits ? `${intDigits}.${fracDigits}` : intDigits;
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

export function formatShortAxisCop(value: number, masked = false): string {
  if (masked) return "•••";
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

export interface FormattedMoneyParts {
  prefix: string;
  integer: string;
  fraction: string;
  masked: boolean;
}

/**
 * Pure string-based splitter for already-formatted monetary strings from `useFormatters()`.
 * Zero floating-point arithmetic. Respects active `numberFormat` ("comma" vs "dot") so
 * thousands separators (e.g. "$1.000.000" in dot mode) are never misread as decimals.
 */
export function splitFormattedMoney(
  value: string,
  numberFormat: NumberFormatPreference = "comma",
): FormattedMoneyParts {
  const trimmed = value.trim();
  if (!trimmed || trimmed === MASKED_AMOUNT || trimmed.includes("•")) {
    return { prefix: "", integer: value, fraction: "", masked: true };
  }

  const prefixMatch = /^([+-]?(?:US\$|\$))\s*(.+)$/.exec(trimmed);
  if (!prefixMatch) {
    return { prefix: "", integer: value, fraction: "", masked: true };
  }

  const prefix = prefixMatch[1];
  const numericBody = prefixMatch[2];

  if (numberFormat === "dot") {
    const dotMatch = /^([0-9.]+)(,\d+)$/.exec(numericBody);
    if (dotMatch) {
      return { prefix, integer: dotMatch[1], fraction: dotMatch[2], masked: false };
    }
    if (/^[0-9.]+$/.test(numericBody)) {
      return { prefix, integer: numericBody, fraction: "", masked: false };
    }
  } else {
    const commaMatch = /^([0-9,]+)(\.\d+)$/.exec(numericBody);
    if (commaMatch) {
      return { prefix, integer: commaMatch[1], fraction: commaMatch[2], masked: false };
    }
    if (/^[0-9,]+$/.test(numericBody)) {
      return { prefix, integer: numericBody, fraction: "", masked: false };
    }
  }

  return { prefix: "", integer: value, fraction: "", masked: true };
}
