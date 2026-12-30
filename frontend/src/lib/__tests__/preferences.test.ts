import { beforeEach, describe, expect, it } from "vitest";

import {
  ATMOSPHERE_STORAGE_KEY,
  getAtmospherePreference,
  isValidAtmosphere,
  setAtmospherePreference,
} from "../preferences";

describe("atmosphere preference persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults to midnight when unset or invalid", () => {
    expect(getAtmospherePreference()).toBe("midnight");

    window.localStorage.setItem(ATMOSPHERE_STORAGE_KEY, "invalid-preset");
    expect(getAtmospherePreference()).toBe("midnight");
  });

  it("persists and reads valid atmosphere presets", () => {
    setAtmospherePreference("twilight");
    expect(window.localStorage.getItem(ATMOSPHERE_STORAGE_KEY)).toBe("twilight");
    expect(getAtmospherePreference()).toBe("twilight");

    setAtmospherePreference("obsidian");
    expect(window.localStorage.getItem(ATMOSPHERE_STORAGE_KEY)).toBe("obsidian");
    expect(getAtmospherePreference()).toBe("obsidian");

    setAtmospherePreference("midnight");
    expect(window.localStorage.getItem(ATMOSPHERE_STORAGE_KEY)).toBe("midnight");
    expect(getAtmospherePreference()).toBe("midnight");
  });

  it("validates atmosphere slugs strictly", () => {
    expect(isValidAtmosphere("midnight")).toBe(true);
    expect(isValidAtmosphere("twilight")).toBe(true);
    expect(isValidAtmosphere("obsidian")).toBe(true);
    expect(isValidAtmosphere("aurora")).toBe(false);
    expect(isValidAtmosphere("")).toBe(false);
    expect(isValidAtmosphere(null)).toBe(false);
  });
});
