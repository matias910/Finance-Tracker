import {
  ArrowLeftRight,
  Briefcase,
  Car,
  CreditCard,
  Headphones,
  Landmark,
  Laptop,
  PiggyBank,
  Smartphone,
  Tag,
  Target,
  Utensils,
} from "lucide-react";
import { describe, expect, it } from "vitest";

import { getAccountTypeIconBadge, getCategoryIconBadge, getGoalIconBadge } from "../categoryIcons";

describe("categoryIcons helper", () => {
  it("maps transaction categories case-insensitively with dual-mode contrast classes", () => {
    const food = getCategoryIconBadge("Food & Coffee", "Expense");
    expect(food.icon).toBe(Utensils);
    expect(food.textClass).toContain("dark:");
    expect(food.bgClass).toContain("dark:");

    expect(getCategoryIconBadge("SALARY", "Income").icon).toBe(Briefcase);
    expect(getCategoryIconBadge("Uber / Transportation", "Expense").icon).toBe(Car);
    expect(getCategoryIconBadge("", "Transfer").icon).toBe(ArrowLeftRight);
    expect(getCategoryIconBadge("Otros", "Expense").icon).toBe(Tag);
  });

  it("maps account types to distinct tinted icon badges", () => {
    expect(getAccountTypeIconBadge("Bank").icon).toBe(Landmark);
    expect(getAccountTypeIconBadge("Savings").icon).toBe(PiggyBank);
    expect(getAccountTypeIconBadge("Credit Card").icon).toBe(CreditCard);
    expect(getAccountTypeIconBadge("Savings").textClass).toContain("dark:");
  });

  it("maps goal keywords and falls back to Target", () => {
    expect(getGoalIconBadge("Driver's License").icon).toBe(Car);
    expect(getGoalIconBadge("New Phone").icon).toBe(Smartphone);
    expect(getGoalIconBadge("Galaxy Buds").icon).toBe(Headphones);
    expect(getGoalIconBadge("MacBook Laptop").icon).toBe(Laptop);
    expect(getGoalIconBadge("Mystery Goal").icon).toBe(Target);
  });
});
