"use client";

// "Bagikan" dialog for one API key: create/manage its share link and, for
// share templates, manage the recipient (child) keys issued from the link.
// Labels are deliberately plain-language: say what happens, not the
// mechanism's name.
import { useState, useEffect, useCallback } from "react";
import PropTypes from "prop-types";
import { Modal, Button, Input } from "@/shared/components";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { translate } from "@/i18n/runtime";

const EXPIRY_OPTIONS = [
  { value: "never", label: "Forever" },
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
];

export default function ShareKeyDialog({ apiKey, onClose }) {
  const [loading, setLoading] = useState(true);
  const [link, setLink] = useState(null);
  const [expiry, setExpiry] = useState("never");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [children, setChildren] = useState([]);
  const [summary, setSummary] = useState(null);
  const [maxChildrenInput, setMaxChildrenInput] = useState("");
  const [note, setNote] = useState("");
  const { copied, copy } = useCopyToClipboard();

  const isTemplate = apiKey.keyMode === "share";

  const loadChildren = useCallback(async () => {
    if (!isTemplate) return;
    try {
      const res = await fetch(`/api/keys/${apiKey.id}/shared-keys`);
      if (res.ok) {
        const data = await res.json();
        setChildren(data.children || []);
        setSummary(data.summary || null);
      }
    } catch (e) {
      console.log("Error loading shared keys:", e);
    }
  }, [apiKey.id, isTemplate]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/keys/${apiKey.id}/share`);
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setLink(data.link || null);
        setNote(data.link?.note || "");
        setMaxChildrenInput(data.maxChildren != null ? String(data.maxChildren) : "");
      } else {
        setError(data.error || "Failed to load the share link.");
      }
    } catch {
      setError("Failed to load the share link.");
    }
    setLoading(false);
    loadChildren();
  }, [apiKey.id, loadChildren]);

  useEffect(() => { load(); }, [load]);

  const expiryIso = () => {
    if (expiry === "never") return null;
    const days = parseInt(expiry, 10);
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  };

  const createLink = async (regenerate) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/keys/${apiKey.id}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expiresAt: expiryIso(), regenerate, note: note.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setLink(data.link || null);
      else setError(data.error || "Failed to create the link.");
    } catch {
      setError("Failed to create the link.");
    }
    setBusy(false);
  };

  const saveNote = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/keys/${apiKey.id}/share`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: note.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setLink(data.link || null);
      else setError(data.error || "Failed to save the note.");
    } catch {
      setError("Failed to save the note.");
    }
    setBusy(false);
  };

  const revokeLink = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/keys/${apiKey.id}/share`, { method: "DELETE" });
      if (res.ok) setLink(null);
      else setError("Failed to revoke the link.");
    } catch {
      setError("Failed to revoke the link.");
    }
    setBusy(false);
  };

  const revokeChild = async (childId) => {
    try {
      const res = await fetch(`/api/keys/${apiKey.id}/shared-keys/${childId}`, { method: "DELETE" });
      if (res.ok) loadChildren();
    } catch (e) {
      console.log("Error revoking child key:", e);
    }
  };

  const revokeScope = async (scope) => {
    try {
      const res = await fetch(`/api/keys/${apiKey.id}/shared-keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope }),
      });
      if (res.ok) loadChildren();
    } catch (e) {
      console.log("Error revoking child keys:", e);
    }
  };

  const saveMaxChildren = async () => {
    const raw = maxChildrenInput.trim();
    const value = raw === "" ? null : parseInt(raw, 10);
    if (raw !== "" && (!Number.isInteger(value) || value < 1)) {
      setError("Max recipients must be a number of 1 or more, or leave empty for no limit.");
      return;
    }
    setError("");
    try {
      const res = await fetch(`/api/keys/${apiKey.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxChildren: value }),
      });
      if (!res.ok) setError("Failed to save the max recipient count.");
    } catch {
      setError("Failed to save the max recipient count.");
    }
  };

  return (
    <Modal isOpen title={`${translate("Share")} — ${apiKey.name}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-text-muted">
          {isTemplate
            ? "Recipients claim their own key via the link. One address, one key."
            : "The link shows this key — anyone with the link can use it."}
        </p>

        {loading ? (
          <p className="text-sm text-text-muted">Loading…</p>
        ) : link ? (
          <>
            <div>
              <label className="text-xs font-medium text-text-muted">Share link</label>
              <div className="flex items-center gap-2 mt-1">
                <Input value={link.url} readOnly className="flex-1 font-mono text-xs" />
                <button
                  onClick={() => copy(link.url, "share-url")}
                  className="p-2 hover:bg-black/5 dark:hover:bg-white/5 rounded text-text-muted hover:text-primary transition-colors shrink-0"
                  title="Copy share link"
                >
                  <span className="material-symbols-outlined text-[18px]">{copied === "share-url" ? "check" : "content_copy"}</span>
                </button>
              </div>
              <p className="text-xs text-text-muted mt-1">
                {link.expiresAt
                  ? `${translate("Valid until")} ${new Date(link.expiresAt).toLocaleString("id-ID")}.`
                  : "Never expires."}
                {link.lastViewedAt && ` ${translate("Last opened")} ${new Date(link.lastViewedAt).toLocaleString("id-ID")}.`}
              </p>
            </div>
            <div>
              <label className="text-xs font-medium text-text-muted">Note for recipients</label>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Short message on the recipient page (optional)"
                maxLength={500}
                rows={2}
                className="mt-1 w-full rounded-lg border border-black/10 dark:border-white/10 bg-surface-2 px-3 py-2 text-sm outline-none resize-none"
              />
              <div className="flex justify-end mt-1">
                <Button onClick={saveNote} disabled={busy} variant="ghost">
                  Save note
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => createLink(true)} disabled={busy} variant="ghost">
                Replace link
              </Button>
              <Button onClick={revokeLink} disabled={busy} variant="ghost">
                Revoke link
              </Button>
            </div>
          </>
        ) : (
          <>
            <div>
              <label className="text-xs font-medium text-text-muted">Validity period</label>
              <select
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
                className="mt-1 w-full rounded-lg border border-black/10 dark:border-white/10 bg-surface-2 px-3 py-2 text-sm outline-none"
              >
                {EXPIRY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-text-muted">Note for recipients</label>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Short message on the recipient page (optional)"
                maxLength={500}
                rows={2}
                className="mt-1 w-full rounded-lg border border-black/10 dark:border-white/10 bg-surface-2 px-3 py-2 text-sm outline-none resize-none"
              />
            </div>
            <Button onClick={() => createLink(false)} disabled={busy} fullWidth>
              Create link
            </Button>
          </>
        )}

        {error && <p className="text-sm text-red-500">{error}</p>}

        {isTemplate && (
          <>
            <div className="border-t border-black/5 dark:border-white/5 pt-3">
              <label className="text-xs font-medium text-text-muted">Max recipients</label>
              <div className="flex items-center gap-2 mt-1">
                <Input
                  value={maxChildrenInput}
                  onChange={(e) => setMaxChildrenInput(e.target.value)}
                  placeholder="No limit"
                  type="number"
                  min="1"
                  className="flex-1"
                />
                <Button onClick={saveMaxChildren} variant="ghost">Save</Button>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-text-muted">
                Recipient keys{summary ? ` — ${summary.active} ${translate("active (24 hours)")}, ${summary.revoked} ${translate("revoked")}, ${summary.total} ${translate("total")}` : ""}
              </p>
              {children.length === 0 ? (
                <p className="text-sm text-text-muted mt-1">No recipients yet.</p>
              ) : (
                <div className="flex flex-col mt-1">
                  {children.map((child) => (
                    <div key={child.id} className="flex items-center justify-between gap-2 py-2 border-b border-black/[0.03] dark:border-white/[0.03] last:border-b-0">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{child.name}</p>
                        <p className="text-xs text-text-muted">
                          {child.keyPreview} · {child.requests} request · created {new Date(child.createdAt).toLocaleDateString("id-ID")}
                          {child.lastActive
                            ? ` · ${translate("active")} ${new Date(child.lastActive).toLocaleString("id-ID")}`
                            : ` · ${translate("never active")}`}
                          {!child.isActive && <span className="text-red-500"> · {translate("already revoked")}</span>}
                        </p>
                      </div>
                      {child.isActive && (
                        <button
                          onClick={() => revokeChild(child.id)}
                          className="text-xs text-red-500 hover:underline shrink-0"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {children.some((c) => c.isActive) && (
                <div className="flex flex-wrap gap-2 mt-3">
                  <Button onClick={() => revokeScope("unused")} variant="ghost">
                    Revoke unused
                  </Button>
                  <Button onClick={() => revokeScope("all")} variant="ghost">
                    Revoke all
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

ShareKeyDialog.propTypes = {
  apiKey: PropTypes.object.isRequired,
  onClose: PropTypes.func.isRequired,
};
