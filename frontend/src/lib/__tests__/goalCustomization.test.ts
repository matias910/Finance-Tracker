import { Camera, Headphones, Plane, Shield, Smartphone, Sparkles, Target } from "lucide-react";
import { describe, expect, it } from "vitest";

import {
  GOAL_COLORS,
  GOAL_ICONS,
  resolveGoalAppearance,
  suggestGoalAppearance,
} from "../goalCustomization";

describe("goalCustomization helper", () => {
  it("exposes curated 28 icons and 8 quiet-luxury colors with dual-mode tokens", () => {
    expect(GOAL_ICONS).toHaveLength(28);
    expect(GOAL_COLORS).toHaveLength(8);
    for (const preset of GOAL_COLORS) {
      expect(preset.bgClass).toContain("dark:");
      expect(preset.textClass).toContain("dark:");
      expect(preset.arcStrokeClass).toContain("dark:");
    }
  });

  it("matches bilingual (en + es) keywords case-insensitively and ignores diacritics", () => {
    expect(suggestGoalAppearance("Viaje a Europa")).toEqual({ icon: "plane", color: "slate" });
    expect(suggestGoalAppearance("Apache SOAT Moto")).toEqual({ icon: "bike", color: "amber" });
    expect(suggestGoalAppearance("Licencia de conducir")).toEqual({
      icon: "car",
      color: "emerald",
    });
    expect(suggestGoalAppearance("Galaxy S25")).toEqual({ icon: "smartphone", color: "indigo" });
    expect(suggestGoalAppearance("Audífonos Pro")).toEqual({
      icon: "headphones",
      color: "indigo",
    });
    expect(suggestGoalAppearance("Tatuaje brazo")).toEqual({ icon: "sparkles", color: "plum" });
    expect(suggestGoalAppearance("Casco moto")).toEqual({ icon: "shield", color: "amber" });
    expect(suggestGoalAppearance("Guitarra acústica")).toEqual({
      icon: "music",
      color: "terracotta",
    });
    expect(suggestGoalAppearance("Apartamento propio")).toEqual({ icon: "home", color: "sage" });
    expect(suggestGoalAppearance("Maestría / Curso")).toEqual({
      icon: "graduation-cap",
      color: "slate",
    });
  });

  it("falls back to target + emerald when no keyword matches", () => {
    expect(suggestGoalAppearance("Unrecognized Objective")).toEqual({
      icon: "target",
      color: "emerald",
    });
    expect(suggestGoalAppearance("")).toEqual({
      icon: "target",
      color: "emerald",
    });
  });

  it("prefers explicit saved icon/color and falls back cleanly when blank or invalid", () => {
    const custom = resolveGoalAppearance({
      name: "Viaje a Europa",
      icon: "camera",
      color: "plum",
    });
    expect(custom.icon).toBe(Camera);
    expect(custom.iconSlug).toBe("camera");
    expect(custom.colorSlug).toBe("plum");
    expect(custom.isAutoIcon).toBe(false);
    expect(custom.isAutoColor).toBe(false);

    const auto = resolveGoalAppearance({ name: "Viaje a Europa", icon: "", color: "" });
    expect(auto.icon).toBe(Plane);
    expect(auto.colorSlug).toBe("slate");
    expect(auto.isAutoIcon).toBe(true);
    expect(auto.isAutoColor).toBe(true);

    const invalid = resolveGoalAppearance({
      name: "iPhone 17",
      icon: "nonexistent",
      color: "neon",
    });
    expect(invalid.icon).toBe(Smartphone);
    expect(invalid.colorSlug).toBe("indigo");
    expect(invalid.isAutoIcon).toBe(true);
    expect(invalid.isAutoColor).toBe(true);

    const partial = resolveGoalAppearance({
      name: "Audífonos",
      icon: "sparkles",
      color: "",
    });
    expect(partial.icon).toBe(Sparkles);
    expect(partial.colorSlug).toBe("indigo");
    expect(partial.isAutoIcon).toBe(false);
    expect(partial.isAutoColor).toBe(true);

    // Unused imports check
    expect(Headphones).toBeDefined();
    expect(Shield).toBeDefined();
    expect(Target).toBeDefined();
  });
});
