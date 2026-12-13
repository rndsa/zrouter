// Appearance settings mirror. The server-side settings (uiBackground /
// uiGlass / uiBackgroundMode / uiBackgroundVersion / uiAccent in
// /api/settings) are the source of truth; this mirror lets every page —
// including public ones that cannot call the settings API — apply the
// same choices instantly.
//
// Fase 4: the mirror also carries the background mode (default artwork /
// owner upload / none) and the accent color. The accent is applied by
// overriding the Fase 2 design-system brand tokens (--color-brand-*) as
// inline CSS variables on <html>, so the single existing token set keeps
// driving every surface — no second styling system.

const STORAGE_KEY = "9r-appearance";

export const ACCENT_PRESETS = [
  { id: "merah", label: "Merah", hex: "#F04438" },
  { id: "oranye", label: "Oranye", hex: "#F97316" },
  { id: "ungu", label: "Ungu", hex: "#8B5CF6" },
  { id: "biru", label: "Biru", hex: "#3B82F6" },
  { id: "hijau", label: "Hijau", hex: "#10B981" },
];

export const DEFAULT_ACCENT = "#F04438";

const DEFAULTS = {
  background: true,
  glass: true,
  bgMode: "default", // 'default' | 'custom' | 'none'
  bgVersion: 0,
  accent: "",
};

export function readAppearance() {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw);
    return {
      background: parsed.background !== false,
      glass: parsed.glass !== false,
      bgMode: ["default", "custom", "none"].includes(parsed.bgMode) ? parsed.bgMode : "default",
      bgVersion: Number(parsed.bgVersion) || 0,
      accent: typeof parsed.accent === "string" ? parsed.accent : "",
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function mix(rgb, target, amount) {
  const t = target === "white" ? 255 : 0;
  const c = (v) => Math.round(v + (t - v) * amount);
  return `rgb(${c(rgb.r)}, ${c(rgb.g)}, ${c(rgb.b)})`;
}

const BRAND_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];
const LIGHTEN = { 50: 0.93, 100: 0.86, 200: 0.7, 300: 0.48, 400: 0.24 };
const DARKEN = { 600: 0.12, 700: 0.24, 800: 0.37, 900: 0.48 };

// Apply (or clear, when hex is empty/invalid) the accent color by
// generating the brand scale from one base hex — the same scale shape
// globals.css defines statically for the default red.
export function applyAccentColor(hex) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const rgb = hexToRgb(hex);
  if (!rgb) {
    for (const step of BRAND_STEPS) root.style.removeProperty(`--color-brand-${step}`);
    root.style.removeProperty("--color-primary");
    root.style.removeProperty("--color-primary-hover");
    root.style.removeProperty("--shadow-focus");
    return;
  }
  for (const step of BRAND_STEPS) {
    const value =
      step === 500
        ? `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`
        : step < 500
          ? mix(rgb, "white", LIGHTEN[step])
          : mix(rgb, "black", DARKEN[step]);
    root.style.setProperty(`--color-brand-${step}`, value);
  }
  root.style.setProperty("--color-primary", `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`);
  root.style.setProperty("--color-primary-hover", mix(rgb, "black", DARKEN[600]));
  root.style.setProperty("--shadow-focus", `0 0 0 3px rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.22)`);
}

export function applyAppearance(next) {
  if (typeof window === "undefined") return;
  const current = readAppearance();
  const merged = { ...current, ...next };
  // Legacy Fase 2 toggle stays in sync with the mode: turning the layer
  // off means mode "none"; turning it back on restores the default mode.
  if (next.background === false) merged.bgMode = "none";
  if (next.background === true && merged.bgMode === "none") merged.bgMode = "default";
  if (next.bgMode && next.bgMode !== "none") merged.background = true;
  if (next.bgMode === "none") merged.background = false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch { /* storage unavailable */ }
  document.documentElement.classList.toggle("no-glass", merged.glass === false);
  applyAccentColor(merged.accent);
  window.dispatchEvent(new Event("9r-appearance"));
}
