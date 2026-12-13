"use client";

import { useEffect, useState } from "react";
import { readAppearance, applyAccentColor } from "@/shared/utils/appearance";

// Fixed full-viewport background layer (Fase 2 artwork; Fase 4 modes).
// Follows the appearance mirror ("9r-appearance" localStorage + event):
// DashboardLayout/profile sync the server settings into it; standalone
// pages (login, share) read the same mirror. Modes: "default" = bundled
// Tanjiro artwork, "custom" = owner upload served by
// /api/appearance/background, "none" = no layer. This component also
// applies the accent color, since it is mounted on every surface that
// shows the background (dashboard, login, share). Fase 24: the glow +
// tint layers over the artwork are accent-tinted in CSS via the same
// brand tokens the accent application overrides, so the background
// itself follows the chosen accent.
export default function BackgroundLayer() {
  const [appearance, setAppearance] = useState(null);

  useEffect(() => {
    const read = () => {
      const a = readAppearance();
      setAppearance(a);
      applyAccentColor(a.accent);
      document.documentElement.classList.toggle("no-glass", a.glass === false);
    };
    read();
    window.addEventListener("9r-appearance", read);
    return () => window.removeEventListener("9r-appearance", read);
  }, []);

  if (!appearance || appearance.bgMode === "none" || !appearance.background) return null;

  const src =
    appearance.bgMode === "custom"
      ? `/api/appearance/background?v=${appearance.bgVersion || 0}`
      : "/tanjiro-bg.webp";

  return (
    <div className="bg-layer" aria-hidden="true">
      <img src={src} alt="" className="bg-layer-img" />
      <div className="bg-layer-glow" />
      <div className="bg-layer-tint" />
    </div>
  );
}
