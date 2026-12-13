"use client";

import { useState, useEffect, useCallback } from "react";
import PropTypes from "prop-types";
import BackgroundLayer from "@/shared/components/BackgroundLayer";
import LogoMark from "@/shared/components/LogoMark";
import { translate } from "@/i18n/runtime";

// Public share page (Fase 6) — one page, everything the recipient needs,
// structured after the reference share page audited in AUDIT.md §1.3 but
// written from scratch in this app's own design system:
//   Ringkasan (overview: key, status, limits, family usage) → owner note
//   → base URL → the key itself (handoff) or enrollment form → models
//   with a live "Tes" button per model. Short Indonesian labels only.

function CopyButton({ value, label }) {
  const [done, setDone] = useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  };
  return (
    <button
      onClick={onCopy}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-medium hover:opacity-90 transition-opacity shrink-0"
    >
      <span className="material-symbols-outlined text-[14px]">{done ? "check" : "content_copy"}</span>
      {done ? "Copied" : label}
    </button>
  );
}

CopyButton.propTypes = { value: PropTypes.string.isRequired, label: PropTypes.string.isRequired };

function ValueCard({ title, hint, value, onSave }) {
  return (
    <div className="rounded-xl glass-panel p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">{title}</p>
      <div className="flex items-center gap-2 mt-2">
        <code className="flex-1 min-w-0 break-all font-mono text-sm bg-surface-2 rounded-lg px-3 py-2">{value}</code>
        <CopyButton value={value} label="Copy" />
      </div>
      <div className="flex items-center gap-3 mt-2">
        {hint && <p className="text-xs text-text-muted flex-1">{hint}</p>}
        {onSave && (
          <button
            onClick={onSave}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline shrink-0"
          >
            <span className="material-symbols-outlined text-[14px]">download</span>
            Save key
          </button>
        )}
      </div>
    </div>
  );
}

ValueCard.propTypes = {
  title: PropTypes.string.isRequired,
  hint: PropTypes.string,
  value: PropTypes.string.isRequired,
  onSave: PropTypes.func,
};

function saveAsText(filename, text) {
  try {
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  } catch { /* download is a convenience only */ }
}

function fmtDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

export default function SharePageClient({ token }) {
  const [state, setState] = useState({ phase: "loading" });
  const [name, setName] = useState("");
  const [issuing, setIssuing] = useState(false);
  const [issueError, setIssueError] = useState("");
  const [issuedKey, setIssuedKey] = useState(null);
  const [stats, setStats] = useState(null);
  const [tests, setTests] = useState({});
  const [modelQuery, setModelQuery] = useState("");

  const storageKey = `share-child-${token}`;

  const loadStats = useCallback(() => {
    fetch(`/api/share/${encodeURIComponent(token)}/stats`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => { if (s) setStats(s); })
      .catch(() => {});
  }, [token]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(token)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ phase: "error", message: data.error || "This link can't be opened." });
        return;
      }
      setState({ phase: "ready", data });
      loadStats();
    } catch {
      setState({ phase: "error", message: "Can't connect to the server. Check your connection, then reload this page." });
    }
  }, [token, loadStats]);

  useEffect(() => { load(); }, [load]);

  // A recipient key issued earlier in this browser is kept (like the
  // reference page) so a refresh does not lose it; it is never sent
  // anywhere except this browser's own storage.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) setIssuedKey(saved);
    } catch { /* storage unavailable */ }
  }, [storageKey]);

  // Family usage refreshes while the page stays open. Fase 12: the
  // interval drops from 30s to 10s and a refetch fires when the tab
  // becomes visible again — recipients saw stale counts for up to half
  // a minute after a new request (felt like a "delay" bug).
  useEffect(() => {
    if (state.phase !== "ready") return undefined;
    const t = setInterval(loadStats, 10000);
    const onVisible = () => { if (document.visibilityState === "visible") loadStats(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [state.phase, loadStats]);

  const handleIssue = async (e) => {
    e.preventDefault();
    if (!name.trim() || issuing) return;
    setIssuing(true);
    setIssueError("");
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(token)}/issue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIssueError(data.error || "Failed to claim the key. Try again.");
        return;
      }
      setIssuedKey(data.apiKey);
      try { window.localStorage.setItem(storageKey, data.apiKey); } catch { /* storage unavailable */ }
      loadStats();
    } catch {
      setIssueError("Can't connect to the server. Try again.");
    } finally {
      setIssuing(false);
    }
  };

  const data = state.phase === "ready" ? state.data : null;
  const effectiveKey = data ? (data.kind === "handoff" ? data.apiKey : issuedKey) : null;

  const testModel = async (model) => {
    if (!data || !effectiveKey) return;
    setTests((t) => ({ ...t, [model]: { state: "run" } }));
    const started = performance.now();
    try {
      const res = await fetch(`${data.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${effectiveKey}` },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "Tes. Balas: OK" }],
          max_tokens: 8,
          // Fase 34: tanpa ini upstream streaming dan responsnya SSE,
          // bukan JSON — usage tidak terbaca (0 token) dan tes terlihat gagal.
          stream: false,
        }),
      });
      const ms = Math.round(performance.now() - started);
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        const u = body?.usage || {};
        // Buffer 2000 di usage client bukan pemakaian nyata — jangan tampilkan.
        const inTok = Math.max(0, (u.prompt_tokens ?? u.input_tokens ?? 0) - (u.estimated ? 2000 : 0));
        const tokens = inTok + (u.completion_tokens ?? u.output_tokens ?? 0);
        setTests((t) => ({ ...t, [model]: { state: "ok", ms, tokens } }));
        loadStats();
      } else {
        const body = await res.json().catch(() => ({}));
        const msg = body?.error?.message || body?.error || `HTTP ${res.status}`;
        setTests((t) => ({ ...t, [model]: { state: "err", ms, msg: String(msg).slice(0, 120) } }));
      }
    } catch {
      setTests((t) => ({ ...t, [model]: { state: "err", msg: "Failed to connect" } }));
    }
  };

  const modelDetails = data
    ? (Array.isArray(data.modelDetails) && data.modelDetails.length
        ? data.modelDetails
        : (data.models || []).map((id) => ({ id, contextLength: null, ownedBy: null })))
    : [];
  const query = modelQuery.trim().toLowerCase();
  const visibleModels = query
    ? modelDetails.filter((m) => m.id.toLowerCase().includes(query) || (m.ownedBy || "").toLowerCase().includes(query))
    : modelDetails;

  const limitChips = [];
  if (data) {
    const L = data.limits || {};
    if (L.perHour) limitChips.push(`≤${L.perHour}/${translate("hour")}`);
    if (L.perDay) limitChips.push(`≤${L.perDay}/${translate("day")}`);
    if (L.concurrent) limitChips.push(`${L.concurrent} ${translate("concurrent")}`);
    if (L.keyExpiresAt) limitChips.push(`${translate("Key until")} ${fmtDate(L.keyExpiresAt)}`);
    if (data.expiresAt) limitChips.push(`${translate("Link until")} ${fmtDate(data.expiresAt)}`);
    if (L.tokenQuota) limitChips.push(`${translate("Token quota")} ${Number(L.tokenQuota).toLocaleString("id-ID")}`);
    if (data.kind === "enroll" && data.maxChildren != null) {
      limitChips.push(`${translate("Recipients")} ${data.childrenTotal ?? 0}/${data.maxChildren}`);
    }
  }

  return (
    <div className="min-h-screen text-text-main relative">
      <BackgroundLayer />
      <div className="max-w-2xl mx-auto px-4 py-10 sm:py-16 relative z-10">
        <div className="flex items-center gap-2 mb-8">
          <LogoMark className="size-7 rounded-lg" />
          <span className="font-semibold text-lg">ZRouter</span>
        </div>

        {state.phase === "loading" && (
          <p className="text-text-muted">Loading…</p>
        )}

        {state.phase === "error" && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-6 text-center">
            <span className="material-symbols-outlined text-red-500 text-[40px]">link_off</span>
            <h1 className="text-xl font-semibold mt-2">Link can't be opened</h1>
            <p className="text-text-muted mt-2">{state.message}</p>
          </div>
        )}

        {state.phase === "ready" && data && (
          <>
            <h1 className="text-2xl font-bold">Access for You</h1>
            <p className="text-text-muted mt-1">
              Key <strong className="text-text-main">“{data.keyName}”</strong> has been shared with you.
            </p>

            <div className="flex flex-col gap-4 mt-6">
              {/* Ringkasan */}
              <div className="rounded-xl glass-panel p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Overview</p>
                <dl className="mt-3 flex flex-col gap-2 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-text-muted shrink-0">Key</dt>
                    <dd className="font-medium text-right min-w-0 truncate">{data.keyName}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-text-muted shrink-0">Status</dt>
                    <dd className="text-right">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <span className="w-2 h-2 rounded-full bg-green-500 inline-block" />
                        {data.status || "Active"}
                      </span>
                      <span className="text-text-muted"> · {data.kind === "enroll" ? "Enrollment" : "Handoff"}</span>
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-text-muted shrink-0">Key limits</dt>
                    <dd className="text-right">
                      {limitChips.length > 0 ? (
                        <span className="inline-flex flex-wrap justify-end gap-1">
                          {limitChips.map((chip) => (
                            <span key={chip} className="text-xs bg-surface-2 rounded px-2 py-0.5">{chip}</span>
                          ))}
                        </span>
                      ) : (
                        "No special limits"
                      )}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-text-muted shrink-0">Model</dt>
                    <dd className="text-right font-medium">
                      {data.models.length > 0 ? `${data.models.length} model` : (data.allModels ? "All models" : "0 model")}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-text-muted shrink-0">Usage</dt>
                    <dd className="text-right">
                      {stats ? (
                        <>
                          <strong>{stats.requests}</strong> request · <strong>{Number(stats.tokens).toLocaleString("id-ID")}</strong> token{stats.tokenRemaining != null && (<> · <strong>{Number(stats.tokenRemaining).toLocaleString("id-ID")}</strong> {translate("tokens left")}</>)}
                          {typeof stats.children === "number" && stats.children > 0 && (
                            <> · <strong>{stats.children}</strong> recipients · <strong>{stats.activeChildren ?? 0}</strong> active (24h)</>
                          )}
                        </>
                      ) : (
                        "—"
                      )}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Catatan pemilik */}
              {data.note && (
                <div className="rounded-xl glass-panel p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-text-muted flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[14px]">sticky_note_2</span>
                    Note from the owner
                  </p>
                  <p className="text-sm mt-2 whitespace-pre-wrap">{data.note}</p>
                </div>
              )}

              <ValueCard
                title="Server address"
                hint="Enter it in your app (OpenAI format)."
                value={data.baseUrl}
              />

              {data.kind === "handoff" && data.apiKey && (
                <>
                  <ValueCard
                    title="Your API Key"
                    hint="Keep it like a password."
                    value={data.apiKey}
                    onSave={() => saveAsText("api-key.txt", data.apiKey)}
                  />
                </>
              )}

              {data.kind === "enroll" && !issuedKey && (
                <div className="rounded-xl glass-panel p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Claim your key</p>
                  <p className="text-sm text-text-muted mt-2">
                    Enter your name to claim the shared pool key — everyone on this link uses the same key and token pool.
                    {data.maxChildren != null && (
                      <> Spots left: {Math.max(0, data.maxChildren - (data.childrenTotal ?? 0))} of {data.maxChildren}.</>
                    )}
                  </p>
                  <form onSubmit={handleIssue} className="flex gap-2 mt-3">
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      maxLength={80}
                      className="flex-1 min-w-0 rounded-lg border border-black/10 dark:border-white/10 bg-surface-2 px-3 py-2 text-sm outline-none focus:border-primary"
                    />
                    <button
                      type="submit"
                      disabled={!name.trim() || issuing}
                      className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50 shrink-0"
                    >
                      {issuing ? "Claiming…" : "Claim key"}
                    </button>
                  </form>
                  {issueError && <p className="text-sm text-red-500 mt-2">{issueError}</p>}
                </div>
              )}

              {data.kind === "enroll" && issuedKey && (
                <>
                  <ValueCard
                    title="Your API Key"
                    hint="Shared pool key — save it now."
                    value={issuedKey}
                    onSave={() => saveAsText("api-key.txt", issuedKey)}
                  />
                  <div className="rounded-xl border border-orange-500/30 bg-orange-500/5 p-4 text-sm">
                    Lost your key? Claim it again from this link with your name.
                  </div>
                </>
              )}

              {/* Model + tes langsung (Fase 29: katalog penuh + cari + gulir) */}
              <div className="rounded-xl glass-panel p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Available models</p>
                  {data.models.length > 0 && (
                    <span className="text-xs bg-surface-2 rounded px-2 py-0.5 shrink-0">{data.models.length} model</span>
                  )}
                </div>
                {data.allModels && (
                  <p className="text-sm mt-2">
                    This key can use <strong>all models</strong>.
                  </p>
                )}
                {!effectiveKey && data.kind === "enroll" && (
                  <p className="text-sm text-text-muted mt-2">Claim your key first to test models.</p>
                )}
                {data.models.length > 6 && (
                  <div className="relative mt-3">
                    <span className="material-symbols-outlined text-[16px] absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none">search</span>
                    <input
                      value={modelQuery}
                      onChange={(e) => setModelQuery(e.target.value)}
                      placeholder="Search models..."
                      className="w-full h-9 rounded-lg border border-black/10 dark:border-white/10 bg-surface-2 pl-8 pr-3 text-sm outline-none focus:border-primary"
                    />
                  </div>
                )}
                {visibleModels.length > 0 ? (
                  <ul className="mt-3 flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-1">
                    {visibleModels.map((m) => {
                      const t = tests[m.id];
                      return (
                        <li key={m.id} className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-2">
                          <div className="flex-1 min-w-0">
                            <code className="block font-mono text-sm truncate" title={m.id}>{m.id}</code>
                            <p className="text-xs text-text-muted h-4 truncate">
                              {t?.state === "ok" && (
                                <span className="text-green-600 dark:text-green-400">Success · {t.ms} ms{t.tokens ? ` · ${t.tokens} token` : ""}</span>
                              )}
                              {t?.state === "err" && (
                                <span className="text-red-500">Failed{t.ms ? ` · ${t.ms} ms` : ""}{t.msg ? ` — ${t.msg}` : ""}</span>
                              )}
                              {!t && m.contextLength != null && <>ctx {Number(m.contextLength).toLocaleString("id-ID")}</>}
                            </p>
                          </div>
                          <button
                            onClick={() => testModel(m.id)}
                            disabled={!effectiveKey || t?.state === "run"}
                            className="inline-flex items-center justify-center gap-1 min-w-[72px] h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/10 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 transition-colors disabled:opacity-40 shrink-0"
                          >
                            <span className="material-symbols-outlined text-[14px]">play_arrow</span>
                            {t?.state === "run" ? "Testing…" : "Test"}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : data.models.length > 0 ? (
                  <p className="text-sm mt-3 text-text-muted">No models match.</p>
                ) : (
                  !data.allModels && <p className="text-sm mt-2 text-text-muted">No models allowed yet.</p>
                )}
              </div>

              <p className="text-xs text-text-muted">
                Having trouble? Contact the person who shared this link.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

SharePageClient.propTypes = { token: PropTypes.string.isRequired };
