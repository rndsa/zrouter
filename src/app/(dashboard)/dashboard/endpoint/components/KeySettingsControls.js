"use client";

import { useState, useEffect } from "react";
import PropTypes from "prop-types";
import { translate } from "@/i18n/runtime";

// Per-key limits + system-prompt injection editor (Fase 2).
// Short labels only. Child keys inherit everything from their template,
// so they get a note instead of an editor.
const LEVELS = [
  { id: "lite", label: "Light" },
  { id: "full", label: "Full" },
  { id: "ultra", label: "Extreme" },
];

function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const numOrNull = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

export default function KeySettingsControls({ apiKey, onChange }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [perHour, setPerHour] = useState("");
  const [perDay, setPerDay] = useState("");
  const [concurrent, setConcurrent] = useState("");
  const [rpm, setRpm] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [preset, setPreset] = useState("");
  const [level, setLevel] = useState("full");
  const [prompt, setPrompt] = useState("");

  useEffect(() => {
    const limits = apiKey.limits || {};
    const inject = apiKey.inject || {};
    setPerHour(limits.perHour ?? "");
    setPerDay(limits.perDay ?? "");
    setConcurrent(limits.concurrent ?? "");
    setRpm(limits.rpm ?? "");
    setExpiresAt(toLocalInput(limits.expiresAt));
    setPreset(inject.preset || "");
    setLevel(inject.level || "full");
    setPrompt(inject.prompt || "");
  }, [apiKey]);

  if (apiKey.parentKeyId) {
    return <p className="text-xs text-text-muted mt-2">Limits & injection follow the parent key.</p>;
  }

  const limits = apiKey.limits || {};
  const inject = apiKey.inject || {};
  const chips = [];
  if (limits.perHour) chips.push(`≤${limits.perHour}${translate("/hr")}`);
  if (limits.perDay) chips.push(`≤${limits.perDay}${translate("/day")}`);
  if (limits.concurrent) chips.push(`${limits.concurrent} ${translate("concurrent")}`);
  if (limits.rpm) chips.push(`≤${limits.rpm}${translate("/min")}`);
  if (limits.expiresAt) chips.push(`${translate("until")} ${new Date(limits.expiresAt).toLocaleDateString("id-ID")}`);
  if (inject.preset === "ponytail") chips.push("PonyTail");
  if (inject.prompt) chips.push("Text injection");

  const handleSave = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/keys/${apiKey.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          limits: {
            perHour: numOrNull(perHour),
            perDay: numOrNull(perDay),
            concurrent: numOrNull(concurrent),
            rpm: numOrNull(rpm),
            expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
          },
          inject: {
            preset: preset || null,
            level,
            prompt: prompt.trim() ? prompt : null,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to save.");
        return;
      }
      onChange?.(data.key);
      setOpen(false);
    } catch {
      setError("Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const inputCls = "w-full rounded-lg border border-black/10 dark:border-white/10 bg-surface-2 px-2 py-1.5 text-sm outline-none focus:border-primary";
  const labelCls = "text-xs text-text-muted";

  return (
    <div className="mt-2">
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1 text-xs font-medium text-text-muted hover:text-primary transition-colors"
        >
          <span className="material-symbols-outlined text-[14px]">tune</span>
          Limits & Injection
          <span className="material-symbols-outlined text-[14px]">{open ? "expand_less" : "expand_more"}</span>
        </button>
        {chips.map((c) => (
          <span key={c} className="text-[11px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">{c}</span>
        ))}
      </div>

      {open && (
        <div className="mt-2 rounded-lg border border-border-subtle bg-surface-2/60 p-3 flex flex-col gap-3 max-w-xl">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <label className="flex flex-col gap-1">
              <span className={labelCls}>Limit/hour</span>
              <input type="number" min="1" value={perHour} onChange={(e) => setPerHour(e.target.value)} placeholder="∞" className={inputCls} />
            </label>
            <label className="flex flex-col gap-1">
              <span className={labelCls}>Limit/day</span>
              <input type="number" min="1" value={perDay} onChange={(e) => setPerDay(e.target.value)} placeholder="∞" className={inputCls} />
            </label>
            <label className="flex flex-col gap-1">
              <span className={labelCls}>Concurrent</span>
              <input type="number" min="1" value={concurrent} onChange={(e) => setConcurrent(e.target.value)} placeholder="∞" className={inputCls} />
            </label>
            <label className="flex flex-col gap-1">
              <span className={labelCls}>Limit/min (RPM)</span>
              <input type="number" min="1" value={rpm} onChange={(e) => setRpm(e.target.value)} placeholder="∞" className={inputCls} />
            </label>
            <label className="flex flex-col gap-1">
              <span className={labelCls}>Expires</span>
              <input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className={inputCls} />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className={labelCls}>Injection preset</span>
              <select value={preset} onChange={(e) => setPreset(e.target.value)} className={inputCls}>
                <option value="">None</option>
                <option value="ponytail">PonyTail — concise code</option>
              </select>
            </label>
            {preset === "ponytail" && (
              <label className="flex flex-col gap-1">
                <span className={labelCls}>Level</span>
                <select value={level} onChange={(e) => setLevel(e.target.value)} className={inputCls}>
                  {LEVELS.map((l) => (
                    <option key={l.id} value={l.id}>{l.label}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <label className="flex flex-col gap-1">
            <span className={labelCls}>Injection text</span>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={2}
              maxLength={4000}
              placeholder="Extra instructions for the model…"
              className={inputCls}
            />
          </label>

          {error && <p className="text-xs text-red-500">{error}</p>}
          <div className="flex gap-2">
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-medium hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
            <button
              onClick={() => setOpen(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-text-muted hover:text-text-main"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

KeySettingsControls.propTypes = {
  apiKey: PropTypes.object.isRequired,
  onChange: PropTypes.func,
};
