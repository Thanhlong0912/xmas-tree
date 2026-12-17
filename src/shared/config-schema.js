// Schema for config.json.
// Shared by the server (validation before writing) and the browser (validation of
// what is read back / stored in localStorage in static mode), so both sides agree.
// Every key is optional on input: unknown or invalid values fall back to defaults.

export const LIGHT_THEMES = ["multicolor", "warm", "gold", "ice", "custom"];
export const BACKGROUNDS = ["emerald", "midnight", "aurora", "classic"];
export const SNOW_MODES = ["off", "light", "normal", "blizzard"];
export const DENSITIES = ["auto", "low", "medium", "high", "ultra"];
export const FINALE_SHAPES = ["heart", "star"];

export const DEFAULT_CONFIG = Object.freeze({
  // --- fields from the original project (kept for compatibility) ---
  recipient: "You",
  wish: "Wishing you a warm and joyful Christmas.",
  signature: "— With love",
  leafColor: "#20c268",
  music: "",
  photos: [],
  // --- new fields ---
  message: "",
  lightTheme: "multicolor",
  lightColor: "#ffd27a",
  background: "emerald",
  snow: "normal",
  speed: 1,
  density: "auto",
  brightness: 1,
  volume: 0.7,
  sound: true,
  webcam: true,
  finaleShape: "heart",
});

const TEXT_LIMITS = { recipient: 60, wish: 300, signature: 60, message: 500 };

export const isHexColor = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

const clampNum = (v, min, max) => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, n));
};

const oneOf = (v, list) => (list.includes(v) ? v : undefined);

/**
 * Returns only the valid, normalised preference fields of `input`
 * (text, colours, enums, numbers, booleans). File-backed fields
 * (music, photos) are handled by the caller because they depend on disk.
 */
export function pickPreferences(input) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  for (const [k, max] of Object.entries(TEXT_LIMITS))
    if (typeof input[k] === "string") out[k] = input[k].replace(/\r\n/g, "\n").slice(0, max);
  if (isHexColor(input.leafColor)) out.leafColor = input.leafColor.toLowerCase();
  if (isHexColor(input.lightColor)) out.lightColor = input.lightColor.toLowerCase();
  const enums = {
    lightTheme: LIGHT_THEMES,
    background: BACKGROUNDS,
    snow: SNOW_MODES,
    density: DENSITIES,
    finaleShape: FINALE_SHAPES,
  };
  for (const [k, list] of Object.entries(enums)) {
    const v = oneOf(input[k], list);
    if (v) out[k] = v;
  }
  const nums = { speed: [0.25, 2], brightness: [0.4, 1.8], volume: [0, 1] };
  for (const [k, [min, max]] of Object.entries(nums)) {
    const v = clampNum(input[k], min, max);
    if (v !== undefined) out[k] = Math.round(v * 100) / 100;
  }
  for (const k of ["sound", "webcam"]) if (typeof input[k] === "boolean") out[k] = input[k];
  return out;
}

/** Full normalised config: defaults + valid preferences + raw music/photos strings. */
export function normalizeConfig(input) {
  const cfg = { ...DEFAULT_CONFIG, photos: [], ...pickPreferences(input) };
  if (input && typeof input.music === "string") cfg.music = input.music;
  if (input && Array.isArray(input.photos)) cfg.photos = input.photos.filter((p) => typeof p === "string");
  return cfg;
}
