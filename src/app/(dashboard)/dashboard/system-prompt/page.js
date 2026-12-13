"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, Button, Toggle, CardSkeleton, ModelSelectModal } from "@/shared/components";
import { translate } from "@/i18n/runtime";

// "System Prompt" (Fase 4) — aturan system prompt per model. Aturan yang
// cocok dengan model yang dipanggil disisipkan ke pesan system, sesudah
// system asli client dan sebelum suntikan per-key.
//
// Fase 12: model dipilih lewat pencarian seperti halaman Combo
// (ModelSelectModal yang sama — ketik, hasil muncul, pilih; bisa lebih
// dari satu model, aturan dibuat satu per model). Aturan lama berbasis
// pola (mis. "subq/*") tetap tampil & berlaku apa adanya; mengeditnya
// tidak memaksa konversi — pola hanya berubah bila pemilik memilih
// model pengganti lewat pemilih.

const isPattern = (p) => typeof p === "string" && p.includes("*");

export default function SystemPromptPage() {
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [activeProviders, setActiveProviders] = useState([]);
  // Form state; editingId null = tambah baru
  const [prompt, setPrompt] = useState("");
  const [selectedModels, setSelectedModels] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [editingPattern, setEditingPattern] = useState(""); // pola aturan yang diedit
  const [converting, setConverting] = useState(false); // pola lama → pilihan model
  const [pickerOpen, setPickerOpen] = useState(false);
  // Fase 13: alias — nama panggilan untuk aturan model persis.
  const [alias, setAlias] = useState("");
  const [aliasManual, setAliasManual] = useState(false); // user mengetik sendiri → jangan timpa saran

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/model-prompts", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load rules");
      setRules((await res.json()).rules || []);
      setError("");
    } catch (e) {
      setError(e.message || "Failed to load rules");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Same source as the Combo page: active provider connections.
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/providers", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        setActiveProviders((data.connections || []).filter((c) => c.isActive !== false));
      } catch { /* pemilih tetap bisa dibuka; katalog statis jadi cadangan */ }
    })();
  }, []);

  const jsonFetch = async (url, options = {}) => {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `${translate("Failed")} (${res.status})`);
    return body;
  };

  const resetForm = () => {
    setPrompt("");
    setSelectedModels([]);
    setEditingId(null);
    setEditingPattern("");
    setConverting(false);
    setAlias("");
    setAliasManual(false);
  };

  // Saran alias otomatis: nama model polos + akhiran pendek (bisa diubah).
  const suggestAlias = (pattern) => {
    const bare = String(pattern || "").split("/").pop() || "";
    return bare ? `${bare}-rapi` : "";
  };

  // Alias hanya berlaku untuk tepat satu model persis (bukan pola lama,
  // bukan multi-pilih). Di luar itu kolomnya disembunyikan.
  const editingLegacyNow = !!editingId && isPattern(editingPattern) && !converting;
  const aliasApplicable = !editingLegacyNow && selectedModels.length === 1 && !isPattern(selectedModels[0]);

  // What the form will save as the rule's pattern(s):
  //  - editing a pattern rule without converting → the pattern itself;
  //  - otherwise → the picked models (1 in edit mode, many in create).
  const effectivePatterns = () => {
    if (editingId && isPattern(editingPattern) && !converting) return [editingPattern];
    return selectedModels;
  };

  const submit = async () => {
    const patterns = effectivePatterns();
    if (!patterns.length || !prompt.trim()) return;
    setBusy("save");
    setNotice("");
    try {
      if (editingId) {
        const payload = { pattern: patterns[0], prompt };
        // Alias dikirim hanya untuk aturan model persis; string kosong
        // menghapus alias yang ada.
        if (!editingLegacy) payload.alias = aliasApplicable ? alias.trim() : "";
        await jsonFetch(`/api/model-prompts/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      } else {
        // One rule per picked model; models that already have an exact
        // rule are skipped so prompts never stack up silently.
        const covered = new Set(rules.map((r) => r.pattern));
        const fresh = patterns.filter((p) => !covered.has(p));
        const skipped = patterns.filter((p) => covered.has(p));
        for (const pattern of fresh) {
          await jsonFetch("/api/model-prompts", {
            method: "POST",
            body: JSON.stringify({
              pattern,
              prompt,
              ...(aliasApplicable ? { alias: alias.trim() || undefined } : {}),
            }),
          });
        }
        if (skipped.length) {
          setNotice(`${translate("A rule already exists for:")} ${skipped.join(", ")} — ${translate("edit it from the list below.")}`);
        }
      }
      resetForm();
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const toggleRule = async (rule) => {
    setBusy(`toggle-${rule.id}`);
    try {
      await jsonFetch(`/api/model-prompts/${rule.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !rule.isActive }),
      });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const deleteRule = async (rule) => {
    setBusy(`del-${rule.id}`);
    try {
      await jsonFetch(`/api/model-prompts/${rule.id}`, { method: "DELETE" });
      if (editingId === rule.id) resetForm();
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const startEdit = (rule) => {
    setEditingId(rule.id);
    setEditingPattern(rule.pattern);
    setPrompt(rule.prompt);
    setConverting(false);
    setSelectedModels(isPattern(rule.pattern) ? [] : [rule.pattern]);
    setAlias(rule.alias || "");
    setAliasManual(false);
    setNotice("");
  };

  const handlePick = (model) => {
    const value = model?.value || model?.name || model;
    if (!value) return;
    if (editingId) {
      // Edit mode is single-model: picking replaces the rule's model.
      setSelectedModels([value]);
    } else {
      setSelectedModels((list) => (list.includes(value) ? list : [...list, value]));
    }
    // Isi saran alias bila tepat satu model persis terpilih dan pemilik
    // belum mengetik sendiri.
    if (!aliasManual && !isPattern(value)) {
      setAlias((prev) => prev || suggestAlias(value));
    }
  };

  const handleUnpick = (model) => {
    const value = model?.value || model?.name || model;
    setSelectedModels((list) => list.filter((m) => m !== value));
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-6 glass-lite">
        <CardSkeleton />
      </div>
    );
  }

  const editingLegacy = editingId && isPattern(editingPattern) && !converting;

  return (
    <div className="flex flex-col gap-6 glass-lite">
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">edit_note</span>
          System Prompt
        </h1>
        <p className="text-sm text-text-muted mt-1">
          Extra prompt for the selected model.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-500/10 text-red-600 dark:text-red-400 text-sm px-4 py-3">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-amber-300 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-sm px-4 py-3">
          {notice}
        </div>
      )}

      <Card>
        <h2 className="text-lg font-semibold mb-4">{editingId ? "Edit Rule" : "Add Rule"}</h2>
        <div className="flex flex-col gap-3">
          <div>
            <label className="text-sm font-medium block mb-1">Model</label>
            {editingLegacy ? (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-sm px-2.5 py-1.5 rounded-lg bg-surface-2 border border-border-subtle break-all">
                  {editingPattern}
                </span>
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-semibold">LEGACY PATTERN</span>
                <Button size="sm" variant="outline" onClick={() => { setConverting(true); setSelectedModels([]); }}>
                  Switch to model selection
                </Button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  {selectedModels.length === 0 ? (
                    <span className="text-sm text-text-muted">Not selected yet.</span>
                  ) : (
                    selectedModels.map((m) => (
                      <span key={m} className="inline-flex items-center gap-1 text-xs font-mono px-2 py-1 rounded-lg bg-primary/10 text-primary break-all">
                        {m}
                        <button
                          type="button"
                          aria-label={`${translate("Remove")} ${m}`}
                          className="hover:text-red-500"
                          onClick={() => handleUnpick(m)}
                        >
                          <span className="material-symbols-outlined text-[14px] leading-none">close</span>
                        </button>
                      </span>
                    ))
                  )}
                  <Button size="sm" variant="outline" icon="search" onClick={() => setPickerOpen(true)}>
                    {selectedModels.length ? "Pick again" : "Pick Model"}
                  </Button>
                </div>
                {!editingId && (
                  <p className="text-xs text-text-muted mt-1">
                    You can pick more than one — one rule is created per model.
                  </p>
                )}
              </>
            )}
          </div>
          {aliasApplicable && (
            <div>
              <label className="text-sm font-medium block mb-1">Alias (optional)</label>
              <input
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm font-mono"
                placeholder="e.g. savant-rapi"
                value={alias}
                onChange={(e) => { setAlias(e.target.value); setAliasManual(true); }}
              />
              <p className="text-xs text-text-muted mt-1">
                Call this name → this rule's prompt is attached. The original model name stays clean. Clear it to remove.
              </p>
            </div>
          )}
          <div>
            <label className="text-sm font-medium block mb-1">Prompt content</label>
            <textarea
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm min-h-[110px]"
              placeholder="Instructions inserted into the system prompt…"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <p className="text-xs text-text-muted mt-1">
              Merge order: client system → global → this model/alias prompt → per-package → per-key.
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              disabled={busy === "save" || !prompt.trim() || (!editingLegacy && selectedModels.length === 0)}
              onClick={submit}
            >
              {editingId ? "Save" : "Add"}
            </Button>
            {editingId && (
              <Button variant="ghost" onClick={resetForm}>
                Cancel
              </Button>
            )}
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold mb-4">Saved Rules</h2>
        {rules.length === 0 ? (
          <p className="text-sm text-text-muted">No rules yet.</p>
        ) : (
          <div className="flex flex-col divide-y divide-border-subtle">
            {rules.map((rule) => (
              <div key={rule.id} className="py-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-mono text-sm truncate" title={rule.pattern}>
                    {rule.pattern}
                    {isPattern(rule.pattern) && (
                      <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-semibold font-sans">PATTERN</span>
                    )}
                    {rule.alias && (
                      <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-primary/15 text-primary font-semibold font-sans">
                        alias: {rule.alias}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-text-muted mt-1 line-clamp-3 whitespace-pre-wrap">{rule.prompt}</p>
                </div>
                <div className="flex items-center justify-end gap-2 shrink-0">
                  <Toggle checked={rule.isActive} onChange={() => toggleRule(rule)} />
                  <Button size="sm" variant="outline" onClick={() => startEdit(rule)}>
                    Edit
                  </Button>
                  <Button size="sm" variant="danger" disabled={busy === `del-${rule.id}`} onClick={() => deleteRule(rule)}>
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Model picker — the same search modal the Combo page uses. */}
      <ModelSelectModal
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handlePick}
        onDeselect={handleUnpick}
        activeProviders={activeProviders}
        title="Pick Model"
        addedModelValues={selectedModels}
        closeOnSelect={!!editingId}
      />
    </div>
  );
}
