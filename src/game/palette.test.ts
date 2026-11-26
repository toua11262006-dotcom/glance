import { describe, expect, it } from "vitest";
import {
  DEFAULT_PALETTE,
  PALETTE_STORAGE_KEY,
  getPaletteColors,
  loadPalette,
  parsePalette,
  savePalette,
  togglePalette,
  type PaletteStorage,
} from "./palette";

function fakeStorage(initial: Record<string, string> = {}): PaletteStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe("palette", () => {
  it("parses stored values and defaults unknown values", () => {
    expect(parsePalette("high-contrast")).toBe("high-contrast");
    expect(parsePalette("default")).toBe(DEFAULT_PALETTE);
    expect(parsePalette("other")).toBe(DEFAULT_PALETTE);
    expect(parsePalette(null)).toBe(DEFAULT_PALETTE);
  });

  it("toggles between the two palette modes", () => {
    expect(togglePalette(DEFAULT_PALETTE)).toBe("high-contrast");
    expect(togglePalette("high-contrast")).toBe(DEFAULT_PALETTE);
  });

  it("provides default and high-contrast threat and friendly colours", () => {
    expect(getPaletteColors(DEFAULT_PALETTE)).toEqual({ threat: "#ff4d5e", friendly: "#7aa8ff" });
    expect(getPaletteColors("high-contrast")).toEqual({ threat: "#ff9f1c", friendly: "#b388ff" });
  });

  it("loads and saves the palette under its versioned key", () => {
    const storage = fakeStorage({ [PALETTE_STORAGE_KEY]: "high-contrast" });
    expect(loadPalette(storage)).toBe("high-contrast");
    savePalette(DEFAULT_PALETTE, storage);
    expect(storage.data[PALETTE_STORAGE_KEY]).toBe(DEFAULT_PALETTE);
    expect(loadPalette(storage)).toBe(DEFAULT_PALETTE);
  });

  it("falls back safely when storage is unavailable or throws", () => {
    const broken: PaletteStorage = {
      getItem: () => {
        throw new Error("storage unavailable");
      },
      setItem: () => {
        throw new Error("storage unavailable");
      },
    };
    expect(loadPalette(broken)).toBe(DEFAULT_PALETTE);
    expect(() => savePalette("high-contrast", broken)).not.toThrow();
    expect(loadPalette(undefined)).toBe(DEFAULT_PALETTE);
    expect(() => savePalette(DEFAULT_PALETTE, undefined)).not.toThrow();
  });
});