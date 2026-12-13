"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { THEME_CONFIG } from "@/shared/constants/config";

// Fase 14: tema DIKUNCI GELAP. Store tetap ada agar pemanggil lama tidak
// rusak, tapi semua jalur (setTheme/toggleTheme/initTheme) selalu berakhir
// di 'dark' — preferensi terang/sistem lama diabaikan.
const useThemeStore = create(
  persist(
    (set, get) => ({
      theme: "dark",

      setTheme: () => {
        set({ theme: "dark" });
        applyTheme("dark");
      },

      toggleTheme: () => {
        set({ theme: "dark" });
        applyTheme("dark");
      },

      initTheme: () => {
        if (get().theme !== "dark") set({ theme: "dark" });
        applyTheme("dark");
      },
    }),
    {
      name: THEME_CONFIG.storageKey,
    }
  )
);

// Apply theme to document — selalu gelap (Fase 14)
function applyTheme() {
  if (typeof window === "undefined") return;
  document.documentElement.classList.add("dark");
}

export default useThemeStore;
