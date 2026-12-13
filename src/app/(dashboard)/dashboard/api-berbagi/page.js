"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, Button, Input, Badge, Modal, CardSkeleton, SecretKeyModal } from "@/shared/components";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { translate } from "@/i18n/runtime";

// "API Berbagi" (Fase 4) — pusat kendali berbagi API key: buat & atur link
// (penyerahan/pendaftaran), kelola penerima, jeda/cabut key, dan aturan IP
// (blokir + izin). Semua aksi memakai API yang sama dengan dialog Bagikan
// di Endpoint, dikumpulkan di satu tempat.

const EXPIRY_PRESETS = [
  { id: "none", label: "No limit" },
  { id: "1", label: "1 day" },
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
  { id: "custom", label: "Pick a date" },
];

function presetToExpiry(preset, customValue) {
  if (preset === "none") return null;
  if (preset === "custom") {
    const t = Date.parse(customValue || "");
    return Number.isFinite(t) ? new Date(t).toISOString() : null;
  }
  const days = Number(preset);
  return new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
}

function fmtNum(value) {
  if (value == null) return "∞";
  return Number(value).toLocaleString("id-ID");
}

function fmtDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

// Fase 18: chip nilai yang bisa disalin (hostname, alamat service) di
// panduan Domain Berbagi.
function CopyChip({ value }) {
  const [ok, setOk] = useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setOk(true);
      setTimeout(() => setOk(false), 1500);
    } catch { /* clipboard tidak tersedia */ }
  };
  return (
    <button
      type="button"
      onClick={onCopy}
      title="Copy"
      className="inline-flex items-center gap-1 align-middle rounded bg-surface-2 border border-border-subtle px-1.5 py-0.5 font-mono text-xs hover:bg-surface-3 break-all text-left"
    >
      {value}
      <span className="material-symbols-outlined shrink-0" style={{ fontSize: 13 }}>{ok ? "check" : "content_copy"}</span>
    </button>
  );
}

// Fase 18: blok kode konfigurasi (Caddy/Nginx) dengan tombol salin.
function CodeBlock({ label, code }) {
  const [ok, setOk] = useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setOk(true);
      setTimeout(() => setOk(false), 1500);
    } catch { /* clipboard tidak tersedia */ }
  };
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-semibold text-text-muted">{label}</span>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text-main"
        >
          <span className="material-symbols-outlined" style={{ fontSize: 13 }}>{ok ? "check" : "content_copy"}</span>
          {ok ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-lg bg-surface-2 border border-border-subtle p-3 font-mono text-xs leading-relaxed">{code}</pre>
    </div>
  );
}

export default function ApiBerbagiPage() {
  const [data, setData] = useState(null);
  const [ipRules, setIpRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const { copied, copy } = useCopyToClipboard(2000);

  // Link dialog state: { key, mode, expiryPreset, expiryCustom, maxChildren }
  const [dialog, setDialog] = useState(null);
  // IP form state
  const [ipForm, setIpForm] = useState({ banIp: "", banNote: "", allowIp: "", allowNote: "" });
  // Fase 8: dedicated share domain ("Domain Berbagi")
  // Fase 11: savedDomain = nilai yang benar-benar tersimpan di server;
  // shareDomain = isi kolom (boleh belum disimpan).
  const [shareDomain, setShareDomain] = useState("");
  const [savedDomain, setSavedDomain] = useState("");
  // Fase 26: dua pilihan eksplisit — "router" (domain router sendiri,
  // default) atau "custom" (domain berbagi terpisah). shareMode = pilihan
  // di UI; savedMode = yang tersimpan di server.
  const [shareMode, setShareMode] = useState("router");
  const [savedMode, setSavedMode] = useState("router");
  const [domainError, setDomainError] = useState("");
  const [domainFlash, setDomainFlash] = useState(false); // umpan balik "Tersimpan"
  const [domainBusy, setDomainBusy] = useState(false);
  // Fase 18: hasil "Cek domain" — menyatu dengan chip status kartu.
  const [domainCheck, setDomainCheck] = useState(null); // null | "checking" | {status, reason}
  const [showAltWays, setShowAltWays] = useState(false); // blok lipat "Cara lain"
  const [ipError, setIpError] = useState("");
  // Fase 27: Pool — edit max token per induk + reveal key pool.
  const [quotaDraft, setQuotaDraft] = useState({}); // keyId -> string
  const [reveal, setReveal] = useState(null); // { secret, label }

  const load = useCallback(async () => {
    try {
      const [adminRes, ipRes] = await Promise.all([
        fetch("/api/share-admin", { cache: "no-store" }),
        fetch("/api/share-admin/ip-rules", { cache: "no-store" }),
      ]);
      if (!adminRes.ok) throw new Error("Failed to load sharing data");
      setData(await adminRes.json());
      if (ipRes.ok) setIpRules((await ipRes.json()).rules || []);
      setError("");
    } catch (e) {
      setError(e.message || "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Fase 12: silent refetch when the tab regains focus — recipient
  // counts used to sit stale until a manual reload (felt like delay).
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [load]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/settings", { cache: "no-store" });
        if (res.ok) {
          const body = await res.json();
          const saved = body.shareDomain || "";
          setShareDomain(saved);
          setSavedDomain(saved);
          const mode = body.shareDomainMode === "custom" ? "custom" : "router";
          setShareMode(mode);
          setSavedMode(mode);
        }
      } catch { /* kolom tetap kosong sampai bisa dimuat */ }
    })();
  }, []);

  // Validasi format domain berbagi di tempat (Fase 11). Mengikuti aturan
  // server (normalizeShareDomain): skema opsional, harus origin bersih
  // tanpa path/query. Kosong = sah (berbagi lewat domain utama).
  const validateDomain = (value) => {
    const v = value.trim().replace(/\/+$/, "");
    if (!v) return "";
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`;
    let url;
    try {
      url = new URL(withScheme);
    } catch {
      return "Invalid format — example: https://api.domain.id";
    }
    if (!/^https?:$/.test(url.protocol)) return "Invalid format — example: https://api.domain.id";
    if (!url.hostname.includes(".") && url.hostname !== "localhost")
      return "Invalid format — example: https://api.domain.id";
    if ((url.pathname && url.pathname !== "/") || url.search || url.hash)
      return "Domain only, no path.";
    return "";
  };

  // Simpan domain berbagi (Fase 11): tanpa reload halaman — tombol
  // memberi umpan balik "Tersimpan", status aktif diperbarui di tempat,
  // lalu daftar link dimuat ulang senyap agar URL link langsung memakai
  // domain baru.
  const saveDomain = async () => {
    if (!shareDomain.trim()) { setDomainError("Fill the domain first."); return; }
    const err = validateDomain(shareDomain);
    if (err) { setDomainError(err); return; }
    setDomainBusy(true);
    setDomainError("");
    try {
      await jsonFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ shareDomainMode: "custom", shareDomain: shareDomain.trim() }),
      });
      setSavedMode("custom");
      setSavedDomain(shareDomain.trim().replace(/\/+$/, ""));
      setDomainCheck(null);
      setDomainFlash(true);
      setTimeout(() => setDomainFlash(false), 2500);
      await load();
    } catch (e) {
      setDomainError(e.message || "Failed to save");
    } finally {
      setDomainBusy(false);
    }
  };

  // Fase 26: pilih "Domain router" — langsung tersimpan (domain lain yang
  // pernah diisi tetap disimpan, jadi balik ke "Domain lain" tinggal
  // Simpan lagi). Link lama tetap jalan lewat domain router.
  const selectRouterMode = async () => {
    setShareMode("router");
    setDomainError("");
    setDomainCheck(null);
    if (savedMode === "router") return;
    setDomainBusy(true);
    try {
      await jsonFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ shareDomainMode: "router" }),
      });
      setSavedMode("router");
      setDomainFlash(true);
      setTimeout(() => setDomainFlash(false), 2500);
      await load();
    } catch (e) {
      setDomainError(e.message || "Failed to save");
      setShareMode(savedMode);
    } finally {
      setDomainBusy(false);
    }
  };

  // Fase 18: "Cek domain" — server memeriksa DNS, jangkauan, dan apakah
  // proteksi domain berbagi benar-benar aktif di host itu. Hasilnya
  // menggerakkan chip status kartu yang sama (tidak ada status kedua).
  const checkDomain = async () => {
    const err = validateDomain(shareDomain);
    if (err) { setDomainError(err); return; }
    setDomainCheck("checking");
    try {
      const res = await jsonFetch("/api/share-admin/check-domain", {
        method: "POST",
        body: JSON.stringify({ domain: shareDomain.trim() }),
      });
      setDomainCheck(res);
    } catch {
      setDomainCheck({ status: "not_connected", reason: "unreachable" });
    }
  };

  const DOMAIN_REASON_TEXT = {
    dns: "DNS is not pointing here yet.",
    unreachable: "Server is not answering — tunnel/proxy is not up yet.",
    unprotected: "Protection is not active on this domain yet.",
    not_server: "This domain does not lead to this ZRouter server.",
  };

  // Hostname untuk chip panduan & contoh konfigurasi: dari isi kolom
  // (atau nilai tersimpan), jatuh ke contoh bila belum ada.
  const domainHost = (() => {
    const v = (shareDomain || savedDomain || "").trim().replace(/\/+$/, "");
    if (!v) return "api.domain.id";
    try {
      return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`).hostname || "api.domain.id";
    } catch {
      return "api.domain.id";
    }
  })();

  const caddySnippet =
`${domainHost} {
    reverse_proxy 127.0.0.1:20128
}`;

  const nginxSnippet =
`server {
    listen 443 ssl;
    server_name ${domainHost};

    location / {
        proxy_pass http://127.0.0.1:20128;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}`;

  const act = async (label, fn) => {
    setBusy(label);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e.message || "Action failed");
    } finally {
      setBusy("");
    }
  };

  const jsonFetch = async (url, options = {}) => {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `${translate("Failed")} (${res.status})`);
    return body;
  };

  // Fase 11: aksi jeda/cabut berjalan optimistis — UI berubah di tempat
  // dulu, server menyusul; gagal → muat ulang senyap untuk sinkron.
  const patchLocalKey = (id, patch) =>
    setData((d) => (d ? { ...d, keys: (d.keys || []).map((k) => (k.id === id ? { ...k, ...patch } : k)) } : d));
  const patchLocalChild = (id, patch) =>
    setData((d) => (d ? { ...d, children: (d.children || []).map((c) => (c.id === id ? { ...c, ...patch } : c)) } : d));

  const toggleKey = async (key) => {
    patchLocalKey(key.id, { isActive: !key.isActive });
    try {
      await jsonFetch(`/api/keys/${key.id}`, {
        method: "PUT",
        body: JSON.stringify({ isActive: !key.isActive }),
      });
    } catch (e) {
      setError(e.message || "Action failed");
      await load();
    }
  };

  const revokeLink = async (key) => {
    patchLocalKey(key.id, { link: key.link ? { ...key.link, isActive: false } : key.link });
    try {
      await jsonFetch(`/api/keys/${key.id}/share`, { method: "DELETE" });
    } catch (e) {
      setError(e.message || "Action failed");
      await load();
    }
  };

  const regenerateLink = (key) =>
    act(`link-${key.id}`, () =>
      jsonFetch(`/api/keys/${key.id}/share`, {
        method: "POST",
        body: JSON.stringify({ regenerate: true, expiresAt: key.link?.expiresAt || null, note: key.link?.note || null }),
      })
    );

  const revokeChild = async (child) => {
    patchLocalChild(child.id, { isActive: false });
    try {
      await jsonFetch(`/api/keys/${child.parentId}/shared-keys/${child.id}`, { method: "DELETE" });
    } catch (e) {
      setError(e.message || "Action failed");
      await load();
    }
  };

  const revokeAllChildren = (key, scope) =>
    act(`kids-${key.id}`, () =>
      jsonFetch(`/api/keys/${key.id}/shared-keys`, {
        method: "POST",
        body: JSON.stringify({ scope }),
      })
    );

  const openCreate = (key) =>
    setDialog({
      key,
      mode: key.keyMode === "share" ? "enroll" : "handoff",
      expiryPreset: "none",
      expiryCustom: "",
      maxChildren: key.maxChildren ?? "",
      note: "",
      editing: false,
    });

  const openEdit = (key) =>
    setDialog({
      key,
      mode: key.link?.kind || (key.keyMode === "share" ? "enroll" : "handoff"),
      expiryPreset: key.link?.expiresAt ? "custom" : "none",
      expiryCustom: key.link?.expiresAt ? key.link.expiresAt.slice(0, 16) : "",
      maxChildren: key.maxChildren ?? "",
      note: key.link?.note || "",
      editing: true,
    });

  const submitDialog = async () => {
    const { key, mode, expiryPreset, expiryCustom, maxChildren, note, editing } = dialog;
    const expiresAt = presetToExpiry(expiryPreset, expiryCustom);
    if (expiryPreset === "custom" && !expiresAt) {
      setError("Invalid expiry date");
      return;
    }
    await act(`dialog-${key.id}`, async () => {
      const wantMode = mode === "enroll" ? "share" : "personal";
      if (!editing && wantMode !== key.keyMode) {
        await jsonFetch(`/api/keys/${key.id}`, {
          method: "PUT",
          body: JSON.stringify({ keyMode: wantMode }),
        });
      }
      if (mode === "enroll") {
        const parsed =
          maxChildren === "" || maxChildren === null ? null : Number(maxChildren);
        if (parsed !== (key.maxChildren ?? null)) {
          await jsonFetch(`/api/keys/${key.id}`, {
            method: "PUT",
            body: JSON.stringify({ maxChildren: parsed }),
          });
        }
      }
      if (editing) {
        await jsonFetch(`/api/keys/${key.id}/share`, {
          method: "PATCH",
          body: JSON.stringify({ expiresAt, note: note.trim() || null }),
        });
      } else {
        await jsonFetch(`/api/keys/${key.id}/share`, {
          method: "POST",
          body: JSON.stringify({ expiresAt, note: note.trim() || null }),
        });
      }
    });
    setDialog(null);
  };

  // Fase 27: simpan max token pool (kosong/0 = tanpa batas).
  const saveQuota = (key) =>
    act(`quota-${key.id}`, async () => {
      const raw = (quotaDraft[key.id] ?? "").trim();
      const value = raw === "" ? null : Number(raw);
      if (value !== null && (!Number.isInteger(value) || value < 0)) {
        throw new Error("Max tokens must be a whole number");
      }
      await jsonFetch(`/api/keys/${key.id}`, {
        method: "PUT",
        body: JSON.stringify({ limits: { tokenQuota: value === 0 ? null : value } }),
      });
      setQuotaDraft((d) => { const next = { ...d }; delete next[key.id]; return next; });
    });

  const poolAction = (key, action) =>
    act(`pool-${action}-${key.id}`, () =>
      jsonFetch("/api/share-admin/quota", {
        method: "POST",
        body: JSON.stringify({ keyId: key.id, action }),
      })
    );

  // Reveal key utuh lewat SecretKeyModal — diambil saat diminta saja.
  const revealKey = async (id, label) => {
    try {
      const res = await jsonFetch("/api/keys");
      const found = (res.keys || []).find((k) => k.id === id);
      if (found?.key) setReveal({ secret: found.key, label });
    } catch (e) {
      setError(e.message || "Action failed");
    }
  };

  const addIpRule = (kind) =>
    act(`ip-${kind}`, async () => {
      const ip = kind === "ban" ? ipForm.banIp : ipForm.allowIp;
      const note = kind === "ban" ? ipForm.banNote : ipForm.allowNote;
      try {
        await jsonFetch("/api/share-admin/ip-rules", {
          method: "POST",
          body: JSON.stringify({ ip, kind, note }),
        });
        setIpForm((f) =>
          kind === "ban" ? { ...f, banIp: "", banNote: "" } : { ...f, allowIp: "", allowNote: "" }
        );
        setIpError("");
      } catch (e) {
        setIpError(e.message);
        throw e;
      }
    });

  const deleteIpRule = (rule) =>
    act(`ipdel-${rule.id}`, () =>
      jsonFetch(`/api/share-admin/ip-rules?id=${encodeURIComponent(rule.id)}`, { method: "DELETE" })
    );

  if (loading) {
    return (
      <div className="flex flex-col gap-6 glass-lite">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  // Fase 10: the API already excludes private keys entirely; filter once
  // more here so a private key can never render in this tab even if the
  // API response ever regresses.
  const keys = (data?.keys || []).filter((k) => !k.isPrivate);
  const children = (data?.children || []).filter((c) => !c.parentPrivate);
  const bans = ipRules.filter((r) => r.kind === "ban");
  const allows = ipRules.filter((r) => r.kind === "allow");

  return (
    <div className="flex flex-col gap-6 glass-lite">
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">share</span>
          Shared API
        </h1>
        <p className="text-sm text-text-muted mt-1">
          Create links, manage recipients.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-500/10 text-red-600 dark:text-red-400 text-sm px-4 py-3">
          {error}
        </div>
      )}

      {/* Fase 27: Pool — satu key bersama + kuota token bersama.
          Semua penerima menerima key pool yang sama; sisa token nyata. */}
      <Card>
        <div className="flex items-center gap-2 flex-wrap mb-3">
          <h2 className="text-lg font-semibold">Pool</h2>
          {data?.pool?.legacyActive > 0 && (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-semibold">
              {data.pool.legacyActive} {translate("old keys still active")}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
          {[
            ["Token quota", fmtNum(data?.pool?.quota)],
            ["Used", fmtNum(data?.pool?.used ?? 0)],
            ["Tokens left", fmtNum(data?.pool?.remaining)],
            ["Active keys", data?.pool?.keysActive ?? 0],
            ["Recipients", `${data?.pool?.recipientsActive ?? 0}/${data?.pool?.recipientsTotal ?? 0}`],
            ["Old keys", data?.pool?.legacyActive ?? 0],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg bg-surface-2 border border-border-subtle px-3 py-2 h-full">
              <p className="text-[11px] text-text-muted truncate">{label}</p>
              <p className="text-base font-semibold truncate">{value}</p>
            </div>
          ))}
        </div>
        {keys.length === 0 ? (
          <p className="text-sm text-text-muted">No keys yet — create one in Endpoint.</p>
        ) : (
          <div className="flex flex-col divide-y divide-border-subtle">
            {keys.map((key) => {
              const pool = key.pool || {};
              const pct = pool.quota ? Math.min(100, Math.round(((pool.used ?? 0) / pool.quota) * 100)) : 0;
              const draft = quotaDraft[key.id] ?? (pool.quota ?? "");
              return (
                <div key={key.id} className="py-3 flex flex-col gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium truncate">{key.name}</span>
                    <Badge>{key.keyMode === "share" ? "Template" : "Regular"}</Badge>
                    <Badge>{pool.remaining === 0 ? "Quota empty" : key.isActive ? "Active" : "Paused"}</Badge>
                    <span className="text-xs text-text-muted">
                      {fmtNum(pool.used ?? 0)} / {fmtNum(pool.quota)} token · {translate("tokens left")} {fmtNum(pool.remaining)}
                    </span>
                  </div>
                  {pool.quota != null && (
                    <div className="h-2 rounded-full bg-surface-2 border border-border-subtle overflow-hidden">
                      <div className={`h-full ${pct >= 100 ? "bg-red-500" : "bg-primary"}`} style={{ width: `${pct}%` }} />
                    </div>
                  )}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono text-text-muted">
                      {pool.poolKey ? pool.poolKey.keyPreview : key.keyMode === "share" ? "Pool key not created yet" : key.keyPreview}
                    </span>
                    {(pool.poolKey || key.keyMode !== "share") && (
                      <Button size="sm" variant="outline" onClick={() => revealKey(pool.poolKey?.id || key.id, key.name)}>
                        Show key
                      </Button>
                    )}
                    {key.keyMode === "share" && !pool.poolKey && (
                      <Button size="sm" variant="outline" disabled={busy === `pool-ensure-pool-${key.id}`} onClick={() => poolAction(key, "ensure-pool")}>
                        Create pool key
                      </Button>
                    )}
                    {pool.poolKey && (
                      <Button size="sm" variant="ghost" disabled={busy === `pool-rotate-pool-${key.id}`} onClick={() => poolAction(key, "rotate-pool")}>
                        Rotate pool key
                      </Button>
                    )}
                  </div>
                  <div className="flex items-end gap-2 flex-wrap">
                    <div>
                      <label className="text-xs text-text-muted block mb-1">Max tokens</label>
                      <Input
                        type="number"
                        min="0"
                        placeholder="Empty = no limit"
                        value={draft}
                        onChange={(e) => setQuotaDraft((d) => ({ ...d, [key.id]: e.target.value }))}
                        className="w-52 max-w-full"
                      />
                    </div>
                    <Button disabled={busy === `quota-${key.id}`} onClick={() => saveQuota(key)}>
                      Save
                    </Button>
                    <Button variant="outline" disabled={busy === `pool-reset-${key.id}`} onClick={() => poolAction(key, "reset")}>
                      Reset usage
                    </Button>
                    {pool.resetAt && (
                      <span className="text-xs text-text-muted">{translate("since")} {fmtDate(pool.resetAt)}</span>
                    )}
                  </div>
                  {pool.recipients?.length > 0 && (
                    <p className="text-xs text-text-muted">
                      {translate("Recipients")}: {pool.recipients.map((r) => r.name || r.ip || "?").join(", ")}
                    </p>
                  )}
                  {pool.legacyCount > 0 && (
                    <p className="text-xs text-amber-500">
                      {pool.legacyCount} {translate("old per-person keys still work and count against this quota. Revoke them below to stop them.")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Fase 26: Domain Berbagi = dua pilihan eksplisit. "Domain router"
          (default): link penerima memakai domain router sendiri. "Domain
          lain": domain berbagi terpisah (Fase 8/18 — panduan + Cek domain
          hanya tampil di pilihan ini). */}
      <Card className={domainFlash ? "ring-1 ring-green-500/50 transition-shadow" : "transition-shadow"}>
        <div className="flex items-center gap-2 flex-wrap mb-2">
          <h2 className="text-lg font-semibold">Share Domain</h2>
          {savedMode === "router" ? (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-green-500/15 text-green-500 font-semibold">
              ACTIVE: ROUTER DOMAIN
            </span>
          ) : domainCheck?.status === "connected" ? (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-green-500/15 text-green-500 font-semibold break-all">
              CONNECTED {"✓"}
            </span>
          ) : domainCheck?.status === "not_connected" ? (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-500 font-semibold break-all">
              NOT CONNECTED
            </span>
          ) : (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-green-500/15 text-green-500 font-semibold break-all">
              ACTIVE: {savedDomain}
            </span>
          )}
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {[
            {
              id: "router",
              label: "Router domain",
              desc: "Recipient links use this router's domain.",
              onSelect: selectRouterMode,
            },
            {
              id: "custom",
              label: "Other domain",
              desc: "Recipient links use a separate domain; dashboard stays private.",
              onSelect: () => { setShareMode("custom"); setDomainError(""); },
            },
          ].map((opt) => (
            <label
              key={opt.id}
              className={`flex items-start gap-2 cursor-pointer rounded-lg border px-3 py-2.5 transition-colors ${
                shareMode === opt.id ? "border-primary bg-surface-2" : "border-border-subtle hover:bg-surface-2"
              }`}
            >
              <input
                type="radio"
                name="share-domain-mode"
                checked={shareMode === opt.id}
                disabled={domainBusy}
                onChange={opt.onSelect}
                className="mt-1"
              />
              <span>
                <span className="text-sm font-medium">{opt.label}</span>
                <span className="block text-xs text-text-muted">{opt.desc}</span>
              </span>
            </label>
          ))}
        </div>

        {shareMode === "router" ? (
          <p className="text-sm text-text-muted mt-3">
            Recipient links:{" "}
            <CopyChip value={typeof window !== "undefined" ? window.location.origin : ""} />
          </p>
        ) : (
          <>
            <div className="flex gap-2 flex-wrap mt-3">
              <Input
                placeholder="https://api.domainlain.id"
                value={shareDomain}
                error={domainError || undefined}
                onChange={(e) => { setShareDomain(e.target.value); setDomainError(""); setDomainCheck(null); }}
                className="flex-1 min-w-0"
              />
              <Button
                disabled={domainBusy}
                loading={domainBusy}
                icon={domainFlash ? "check" : undefined}
                onClick={saveDomain}
                className="shrink-0"
              >
                {domainFlash ? "Saved" : "Save"}
              </Button>
              <Button
                variant="secondary"
                disabled={domainBusy || !shareDomain.trim()}
                loading={domainCheck === "checking"}
                onClick={checkDomain}
                className="shrink-0"
              >
                Check domain
              </Button>
            </div>
            {!domainError &&
              (savedMode !== "custom" || shareDomain.trim().replace(/\/+$/, "") !== savedDomain) && (
                <p className="text-xs text-amber-500 mt-2">Not saved yet.</p>
              )}
            {domainCheck?.status === "unsaved" && (
              <p className="text-xs text-amber-500 mt-2">Save first, then check.</p>
            )}
            {domainCheck?.status === "not_connected" && (
              <p className="text-xs text-red-500 mt-2">
                {DOMAIN_REASON_TEXT[domainCheck.reason] || DOMAIN_REASON_TEXT.unreachable}
              </p>
            )}

            {/* Fase 18: panduan sambung hostname */}
            <div className="border-t border-border-subtle mt-4 pt-3">
              <h3 className="text-sm font-semibold mb-2">How to connect</h3>
              <p className="text-xs font-semibold text-text-muted mb-1">Cloudflare Tunnel</p>
              <ol className="list-decimal list-inside text-sm text-text-muted flex flex-col gap-1.5">
                <li>Open Cloudflare Zero Trust → Tunnels, pick your tunnel.</li>
                <li>
                  Public Hostname → Add, then fill:{" "}
                  <span className="whitespace-nowrap">Hostname <CopyChip value={domainHost} /></span>{" "}
                  <span className="whitespace-nowrap">Service: HTTP</span>{" "}
                  <span className="whitespace-nowrap">URL <CopyChip value="localhost:20128" /></span>
                </li>
                <li>Save there, then press Check domain here.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowAltWays((v) => !v)}
                className="inline-flex items-center gap-1 text-sm font-semibold mt-3 hover:text-primary"
              >
                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>{showAltWays ? "expand_less" : "expand_more"}</span>
                Other ways (own server)
              </button>
              {showAltWays && (
                <div className="flex flex-col gap-3 mt-2">
                  <CodeBlock label="Caddy" code={caddySnippet} />
                  <CodeBlock label="Nginx" code={nginxSnippet} />
                </div>
              )}
              <p className="text-xs text-text-muted mt-3">
                Domain must point to this server; the dashboard stays on the main domain.
              </p>
            </div>
          </>
        )}
        {shareMode === "router" && domainError && (
          <p className="text-xs text-red-500 mt-2">{domainError}</p>
        )}
      </Card>

      {/* Keys & links */}
      <Card>
        <h2 className="text-lg font-semibold mb-4">Key &amp; Link</h2>
        {keys.length === 0 ? (
          <p className="text-sm text-text-muted">No keys yet — create one in Endpoint.</p>
        ) : (
          <div className="flex flex-col divide-y divide-border-subtle">
            {keys.map((key) => (
              <div key={key.id} className="py-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium truncate">{key.name}</span>
                      <Badge>{key.keyMode === "share" ? "Template" : "Regular"}</Badge>
                      <Badge>{key.isActive ? "Active" : "Paused"}</Badge>
                      {key.link?.isActive && (
                        <Badge>{key.link.kind === "enroll" ? "Enrollment Link" : "Handoff Link"}</Badge>
                      )}
                    </div>
                    <p className="text-xs text-text-muted font-mono mt-1">{key.keyPreview}</p>
                    <p className="text-xs text-text-muted mt-1">
                      {key.requests} request · {key.childrenTotal} recipients · {key.childrenActive} active (24 hours)
                      {key.link?.expiresAt ? ` · ${translate("link until")} ${fmtDate(key.link.expiresAt)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button size="sm" variant="outline" onClick={() => toggleKey(key)}>
                      {key.isActive ? "Pause" : "Resume"}
                    </Button>
                    {key.link?.isActive ? (
                      <>
                        <Button size="sm" variant="outline" onClick={() => openEdit(key)}>
                          Edit Link
                        </Button>
                        <Button size="sm" variant="outline" disabled={busy === `link-${key.id}`} onClick={() => regenerateLink(key)}>
                          New Link
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => revokeLink(key)}>
                          Revoke Link
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" disabled={busy === `dialog-${key.id}`} onClick={() => openCreate(key)}>
                        Create Link
                      </Button>
                    )}
                  </div>
                </div>
                {key.link?.isActive && (
                  <div className="flex items-center gap-2">
                    <Input value={key.link.url} readOnly className="flex-1 min-w-0 font-mono text-xs" />
                    <button
                      onClick={() => copy(key.link.url, `link-${key.id}`)}
                      className="p-2 hover:bg-black/5 dark:hover:bg-white/5 rounded text-text-muted hover:text-primary transition-colors shrink-0"
                      title="Copy share link"
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {copied === `link-${key.id}` ? "check" : "content_copy"}
                      </span>
                    </button>
                  </div>
                )}
                {key.childrenTotal > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-text-muted">Revoke recipients:</span>
                    <Button size="sm" variant="ghost" disabled={busy === `kids-${key.id}`} onClick={() => revokeAllChildren(key, "active")}>
                      All active
                    </Button>
                    <Button size="sm" variant="ghost" disabled={busy === `kids-${key.id}`} onClick={() => revokeAllChildren(key, "unused")}>
                      Unused ones
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Recipients */}
      <Card>
        <h2 className="text-lg font-semibold mb-4">Recipients</h2>
        {children.length === 0 ? (
          <p className="text-sm text-text-muted">No recipients yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-text-muted border-b border-border">
                  <th className="py-2 pr-3 font-medium">Name</th>
                  <th className="py-2 pr-3 font-medium">Parent Key</th>
                  <th className="py-2 pr-3 font-medium">IP</th>
                  <th className="py-2 pr-3 font-medium">Created</th>
                  <th className="py-2 pr-3 font-medium">Request</th>
                  <th className="py-2 pr-3 font-medium">Tokens</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {children.map((child) => (
                  <tr key={child.id} className="border-b border-border-subtle">
                    <td className="py-2 pr-3">
                      {child.name}{" "}
                      {child.poolKey ? <Badge>Pool</Badge> : !child.packageId ? <Badge>Old key</Badge> : null}
                      <span className="block text-xs text-text-muted font-mono">{child.keyPreview}</span>
                    </td>
                    <td className="py-2 pr-3">{child.parentName}</td>
                    <td className="py-2 pr-3 font-mono text-xs">{child.issuedClientIp || "—"}</td>
                    <td className="py-2 pr-3 text-xs">{fmtDate(child.createdAt)}</td>
                    <td className="py-2 pr-3">
                      {child.requests}
                      <span className="block text-xs text-text-muted">
                        {child.lastActive ? `${translate("active")} ${fmtDate(child.lastActive)}` : "Never active"}
                      </span>
                    </td>
                    <td className="py-2 pr-3">{fmtNum(child.tokensUsed ?? 0)}</td>
                    <td className="py-2 pr-3">
                      <Badge>{child.isActive ? "Active" : "Revoked"}</Badge>
                    </td>
                    <td className="py-2 text-right">
                      {child.isActive && (
                        <Button size="sm" variant="danger" onClick={() => revokeChild(child)}>
                          Revoke
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* IP rules */}
      <Card>
        <h2 className="text-lg font-semibold mb-2">IP Rules</h2>
        <p className="text-xs text-text-muted mb-4">
          Blocked IPs cannot claim a key; the allowlist limits who may.
        </p>
        {ipError && <p className="text-sm text-red-500 mb-3">{ipError}</p>}
        <div className="grid gap-6 md:grid-cols-2">
          {[
            { kind: "ban", title: "Blocked", list: bans, ipKey: "banIp", noteKey: "banNote" },
            { kind: "allow", title: "Allowed", list: allows, ipKey: "allowIp", noteKey: "allowNote" },
          ].map((section) => (
            <div key={section.kind}>
              <h3 className="font-medium mb-2">{section.title}</h3>
              <div className="flex gap-2 mb-3">
                <Input
                  placeholder="IP address"
                  value={ipForm[section.ipKey]}
                  onChange={(e) => setIpForm((f) => ({ ...f, [section.ipKey]: e.target.value }))}
                  className="font-mono text-xs"
                />
                <Input
                  placeholder="Note"
                  value={ipForm[section.noteKey]}
                  onChange={(e) => setIpForm((f) => ({ ...f, [section.noteKey]: e.target.value }))}
                />
                <Button size="sm" disabled={busy === `ip-${section.kind}`} onClick={() => addIpRule(section.kind)}>
                  Add
                </Button>
              </div>
              {section.list.length === 0 ? (
                <p className="text-xs text-text-muted">Empty.</p>
              ) : (
                <ul className="flex flex-col divide-y divide-border-subtle">
                  {section.list.map((rule) => (
                    <li key={rule.id} className="py-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-xs">
                        {rule.ip}
                        {rule.note ? <span className="text-text-muted font-sans"> · {rule.note}</span> : null}
                      </span>
                      <Button size="sm" variant="ghost" disabled={busy === `ipdel-${rule.id}`} onClick={() => deleteIpRule(rule)}>
                        Delete
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </Card>

      <SecretKeyModal
        isOpen={!!reveal}
        onClose={() => setReveal(null)}
        secret={reveal?.secret || ""}
        title="API Key"
        label={reveal?.label}
      />

      {/* Create / edit link dialog */}
      <Modal
        isOpen={!!dialog}
        onClose={() => setDialog(null)}
        title={dialog?.editing ? "Edit Link" : "Create Link"}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button disabled={busy.startsWith("dialog-")} onClick={submitDialog}>
              Save
            </Button>
          </div>
        }
      >
        {dialog && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-text-muted">
              Key: <span className="text-text-main font-medium">{dialog.key.name}</span>
            </p>
            {!dialog.editing && (
              <div>
                <p className="text-sm font-medium mb-2">Mode</p>
                <div className="flex flex-col gap-2">
                  {[
                    { id: "handoff", label: "Handoff", desc: "The link shows this key directly." },
                    { id: "enroll", label: "Enrollment", desc: "Each recipient gets their own key." },
                  ].map((m) => (
                    <label key={m.id} className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="share-mode"
                        checked={dialog.mode === m.id}
                        onChange={() => setDialog((d) => ({ ...d, mode: m.id }))}
                        className="mt-1"
                      />
                      <span>
                        <span className="text-sm font-medium">{m.label}</span>
                        <span className="block text-xs text-text-muted">{m.desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {dialog.mode === "enroll" && (
              <div>
                <label className="text-sm font-medium block mb-1">Recipient limit</label>
                <Input
                  type="number"
                  min="1"
                  max="10000"
                  placeholder="Empty = no limit"
                  value={dialog.maxChildren}
                  onChange={(e) => setDialog((d) => ({ ...d, maxChildren: e.target.value }))}
                />
              </div>
            )}
            <div>
              <label className="text-sm font-medium block mb-1">Link validity</label>
              <select
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                value={dialog.expiryPreset}
                onChange={(e) => setDialog((d) => ({ ...d, expiryPreset: e.target.value }))}
              >
                {EXPIRY_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              {dialog.expiryPreset === "custom" && (
                <Input
                  type="datetime-local"
                  className="mt-2"
                  value={dialog.expiryCustom}
                  onChange={(e) => setDialog((d) => ({ ...d, expiryCustom: e.target.value }))}
                />
              )}
            </div>
            <div>
              <label className="text-sm font-medium block mb-1">Note for recipients</label>
              <textarea
                value={dialog.note}
                onChange={(e) => setDialog((d) => ({ ...d, note: e.target.value }))}
                placeholder="Short message on the recipient page (optional)"
                maxLength={500}
                rows={2}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none resize-none"
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
