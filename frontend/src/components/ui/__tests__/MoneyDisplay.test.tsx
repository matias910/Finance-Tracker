import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MASKED_AMOUNT, splitFormattedMoney } from "../../../lib/money";
import { MoneyDisplay } from "../MoneyDisplay";

describe("MoneyDisplay & splitFormattedMoney", () => {
  it("splits comma-formatted COP, USD, and signed amounts cleanly", () => {
    expect(splitFormattedMoney("$11,500,000", "comma")).toEqual({
      prefix: "$",
      integer: "11,500,000",
      fraction: "",
      masked: false,
    });

    expect(splitFormattedMoney("US$1,234.56", "comma")).toEqual({
      prefix: "US$",
      integer: "1,234",
      fraction: ".56",
      masked: false,
    });

    expect(splitFormattedMoney("-$45,000", "comma")).toEqual({
      prefix: "-$",
      integer: "45,000",
      fraction: "",
      masked: false,
    });

    expect(splitFormattedMoney("+US$100.00", "comma")).toEqual({
      prefix: "+US$",
      integer: "100",
      fraction: ".00",
      masked: false,
    });
  });

  it("never misreads dot-mode thousands separators as decimals and splits comma decimals", () => {
    // Critical guardrail: "$1.000.000" in dot mode has NO fractional decimals
    expect(splitFormattedMoney("$1.000.000", "dot")).toEqual({
      prefix: "$",
      integer: "1.000.000",
      fraction: "",
      masked: false,
    });

    expect(splitFormattedMoney("US$1.234,56", "dot")).toEqual({
      prefix: "US$",
      integer: "1.234",
      fraction: ",56",
      masked: false,
    });

    expect(splitFormattedMoney("-US$750,00", "dot")).toEqual({
      prefix: "-US$",
      integer: "750",
      fraction: ",00",
      masked: false,
    });
  });

  it("renders Discreet Mode mask verbatim without splitting", () => {
    expect(splitFormattedMoney(MASKED_AMOUNT, "comma")).toEqual({
      prefix: "",
      integer: MASKED_AMOUNT,
      fraction: "",
      masked: true,
    });

    const { container } = render(<MoneyDisplay value={MASKED_AMOUNT} numberFormat="comma" />);
    const root = container.firstElementChild;
    expect(root).toHaveTextContent(MASKED_AMOUNT);
    expect(root?.children.length).toBe(0);
    expect(root?.className).toContain("whitespace-nowrap");
  });

  it("renders muted prefix, crisp integer, muted fraction, and whitespace-nowrap", () => {
    const { container } = render(<MoneyDisplay value="US$1,234.56" numberFormat="comma" />);
    const root = container.firstElementChild;
    expect(root).toHaveTextContent("US$1,234.56");
    expect(root?.className).toContain("whitespace-nowrap");
    expect(root?.children.length).toBe(3);
    expect(root?.children[0]).toHaveTextContent("US$");
    expect(root?.children[1]).toHaveTextContent("1,234");
    expect(root?.children[2]).toHaveTextContent(".56");
  });

  it("rolls only changed digits when animate=true and preserves exact text without sr-only duplication", () => {
    const { container, rerender } = render(
      <MoneyDisplay value="$11,500,000" numberFormat="comma" animate />,
    );
    expect(container.firstElementChild).toHaveTextContent("$11,500,000");
    // No rolling animation on initial mount
    expect(container.querySelectorAll(".money-digit-roll").length).toBe(0);

    // Updating a single digit rolls only that changed digit and keeps textContent exact
    rerender(<MoneyDisplay value="$11,550,000" numberFormat="comma" animate />);
    expect(container.firstElementChild).toHaveTextContent("$11,550,000");
    expect(container.querySelectorAll(".money-digit-roll").length).toBe(1);
  });

  it("bypasses digit rolling cleanly when Discreet Mode mask is active", () => {
    const { container, rerender } = render(
      <MoneyDisplay value="$11,500,000" numberFormat="comma" animate />,
    );
    rerender(<MoneyDisplay value={MASKED_AMOUNT} numberFormat="comma" animate />);
    expect(container.firstElementChild).toHaveTextContent(MASKED_AMOUNT);
    expect(container.querySelectorAll(".money-digit-roll").length).toBe(0);
  });
});
