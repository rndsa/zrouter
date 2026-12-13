"use client";

import { cn } from "@/shared/utils/cn";

export default function SegmentedControl({
  options = [],
  value,
  onChange,
  size = "md",
  className,
}) {
  const sizes = {
    sm: "h-7 text-[11px] sm:text-xs",
    md: "h-9 text-sm",
    lg: "h-11 text-base",
  };

  return (
    <div
      className={cn(
        // Fase 31 (bug fungsi): bentuk upstream satu baris dipertahankan,
        // tapi opsi harus muat semua di mobile — sebelumnya "60 hari"/
        // "Semua" keluar viewport (overflow-x tanpa petunjuk scroll)
        // sehingga tidak bisa ditap. Tombol flex-1 + padding kecil di
        // mobile; desktop tetap ukuran natural upstream.
        "inline-flex max-w-full items-center p-1 rounded-[10px] overflow-x-auto",
        "bg-surface-2",
        className
      )}
    >
      {options.map((option) => (
        <button
          key={option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "min-w-0 flex-1 truncate px-1 sm:flex-none sm:px-4 rounded-[8px] font-medium transition-all",
            sizes[size],
            value === option.value
              ? "bg-surface text-text-main shadow-sm"
              : "text-text-muted hover:text-text-main"
          )}
        >
          {option.icon && (
            <span className="material-symbols-outlined text-[16px] mr-1.5">
              {option.icon}
            </span>
          )}
          {option.label}
        </button>
      ))}
    </div>
  );
}
