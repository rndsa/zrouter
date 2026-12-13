"use client";

import { useEffect } from "react";
import { readAppearance, applyAccentColor } from "@/shared/utils/appearance";

// ZRouter logo mark (desain Fase 21: "Z sebagai rute") sebagai SVG inline
// agar garis Z + bingkai nodusnya mengikuti warna aksen aktif (Fase 22).
// Sumber warnanya persis mekanisme Fase 4 yang sama dengan seluruh app:
// token --color-brand-* yang dipasang applyAccentColor() sebagai variabel
// inline di <html> (default statis di globals.css = merah brand #F04438,
// jadi tanpa kustomisasi tampilannya identik dengan berkas Fase 21).
// Isi nodus putih & tile gelap tetap. Berkas statis di luar sesi user
// (favicon, ikon PWA/manifest, ikon tray CLI) tetap merah brand tetap.
export default function LogoMark({ className = "" }) {
  useEffect(() => {
    // Permukaan yang tidak memasang BackgroundLayer (mis. landing) tetap
    // mendapat aksen pemilik: terapkan mirror tampilan bersama, persis
    // seperti yang dilakukan BackgroundLayer.
    const a = readAppearance();
    applyAccentColor(a.accent);
  }, []);

  const accentStroke = { stroke: "var(--color-brand-500)" };
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="ZRouter"
      focusable="false"
    >
      <rect width="64" height="64" rx="15" fill="#131318" />
      <path
        d="M21 19 H43 L21 45 H43"
        fill="none"
        style={accentStroke}
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="43" cy="19" r="5.4" fill="#FFFFFF" style={accentStroke} strokeWidth="2.6" />
      <circle cx="21" cy="45" r="5.4" fill="#FFFFFF" style={accentStroke} strokeWidth="2.6" />
    </svg>
  );
}
