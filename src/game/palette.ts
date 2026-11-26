export type PaletteMode = "default" | "high-contrast";

export interface PaletteColors {
  threat: string;
  friendly: string;
}

export interface PaletteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const PALETTE_STORAGE_KEY = "glance.palette.v1";
export const DEFAULT_PALETTE: PaletteMode = "default";

const DEFAULT_COLORS: PaletteColors = { threat: "#ff4d5e", friendly: "#7aa8ff" };
const HIGH_CONTRAST_COLORS: PaletteColors = { threat: "#ff9f1c", friendly: "#b388ff" };

export function parsePalette(value: string | null): PaletteMode {
  return value === "high-contrast" ? "high-contrast" : DEFAULT_PALETTE;
}

export function togglePalette(palette: PaletteMode): PaletteMode {
  return palette === "default" ? "high-contrast" : DEFAULT_PALETTE;
}

export function getPaletteColors(palette: PaletteMode): PaletteColors {
  return palette === "high-contrast" ? HIGH_CONTRAST_COLORS : DEFAULT_COLORS;
}

function browserStorage(): PaletteStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function loadPalette(storage: PaletteStorage | undefined = browserStorage()): PaletteMode {
  try {
    return parsePalette(storage?.getItem(PALETTE_STORAGE_KEY) ?? null);
  } catch {
    return DEFAULT_PALETTE;
  }
}

export function savePalette(palette: PaletteMode, storage: PaletteStorage | undefined = browserStorage()): void {
  try {
    storage?.setItem(PALETTE_STORAGE_KEY, palette);
  } catch {
    // Palette preference is optional; the game still works without storage.
  }
}