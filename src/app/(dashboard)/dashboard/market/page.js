"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Card, Button, Input, Toggle, CardSkeleton,
  Modal, ConfirmModal, SecretKeyModal,
} from "@/shared/components";
import { translate } from "@/i18n/runtime";

// "Market" (Fase 8) — jualan API secara MANUAL. Tab ini murni alat
// management pemilik: buat paket jatah, terbitkan key pembeli satu-satu
// dari sini, pantau + cabut. Tidak ada etalase publik, tidak ada link
// beli, tidak ada pembayaran di dalam sistem — harga cuma label, dan
// key diserahkan pemilik ke pembeli lewat jalurnya sendiri.
//
// Fase 11 (pemolesan): semua alur (buat/ubah paket, terbitkan pembeli)
// berjalan lewat modal; secret pembeli tampil di SecretKeyModal
// bersama; jeda/cabut memakai update optimistis di tempat (tanpa kedip
// reload); halaman memakai cakupan kaca ringan (glass-lite) agar mulus
// di HP kelas bawah.

const EMPTY_FORM = {
  name: "",
  parentKeyId: "",
  ownKey: true, // Fase 9: paket baru default punya key khusus sendiri
  priceAmount: "",
  priceCurrency: "Rp",
  rpm: "",
  perDay: "",
  perDayTokens: "",
  activeDays: "",
  stock: "",
  allowedModels: "",
  buyerNote: "",
  prompt: "",
};

const numOrNull = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

function quotaChips(pkg) {
  const chips = [];
  if (pkg.rpm) chips.push(`≤${pkg.rpm}/min`);
  if (pkg.perDay) chips.push(`≤${pkg.perDay} req/day`);
  if (pkg.perDayTokens) chips.push(`≤${pkg.perDayTokens.toLocaleString("id-ID")} token/day`);
  if (pkg.activeDays) chips.push(`${pkg.activeDays} days`);
  if (pkg.stock != null) chips.push(`Stock ${pkg.stock}`);
  if (pkg.allowedModels?.length) chips.push(`${pkg.allowedModels.length} model`);
  if (pkg.prompt) chips.push("Package prompt");
  if (pkg.buyerNote) chips.push("Buyer note");
  return chips.length ? chips : ["No special quota"];
}

// Fase 12: rincian jatah satu paket — dipakai popup "Jatah" dan
// ringkasan jatah di popup secret pembeli. Angka selalu dari config
// paket yang tersimpan; kosong = tanpa batas.
function quotaRows(pkg) {
  return [
    ["Max RPM", pkg.rpm ? `${Number(pkg.rpm).toLocaleString("id-ID")} req/min` : "Unlimited"],
    ["Requests per day", pkg.perDay ? `≤${Number(pkg.perDay).toLocaleString("id-ID")}` : "Unlimited"],
    ["Tokens per day", pkg.perDayTokens ? `≤${Number(pkg.perDayTokens).toLocaleString("id-ID")}` : "Unlimited"],
    ["Key active period", pkg.activeDays ? `${pkg.activeDays} days` : "Unlimited"],
    ["Allowed models", pkg.allowedModels?.length ? pkg.allowedModels.join(", ") : "All models"],
    ["Buyer stock", pkg.stock != null ? translate("{active} filled of {stock}").replace("{active}", pkg.buyersActive ?? 0).replace("{stock}", pkg.stock) : "Unlimited"],
  ];
}

function QuotaList({ pkg }) {
  return (
    <dl className="flex flex-col divide-y divide-border-subtle">
      {quotaRows(pkg).map(([label, value]) => (
        <div key={label} className="py-2 flex items-baseline justify-between gap-3">
          <dt className="text-sm text-text-muted shrink-0">{label}</dt>
          <dd className="text-sm font-medium text-right min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const BUYER_SORTS = {
  urutan: ["Issue order", (a, b) => 0],
  request: ["Most requests", (a, b) => (b.requests || 0) - (a.requests || 0)],
  aktif: ["Last active", (a, b) => String(b.lastActive || "").localeCompare(String(a.lastActive || ""))],
  nama: ["Name", (a, b) => String(a.name).localeCompare(String(b.name))],
};

export default function MarketPage() {
  const [packages, setPackages] = useState([]);
  const [summary, setSummary] = useState(null);
  const [parentKeys, setParentKeys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [buyerSort, setBuyerSort] = useState({}); // { [packageId]: sortKey }
  const [issuePkg, setIssuePkg] = useState(null); // paket yang sedang diterbitkan key-nya
  const [issueName, setIssueName] = useState("");
  const [issued, setIssued] = useState(null); // { key, buyerName, packageName, pkg } → SecretKeyModal
  const [quotaPkg, setQuotaPkg] = useState(null); // paket yang popup Jatah-nya terbuka (Fase 12)
  const [confirmState, setConfirmState] = useState(null);

  // Silent refresh: never flips `loading` back on after first load, so
  // the list updates in place without a skeleton flicker.
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/market", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load packages");
      const data = await res.json();
      setPackages(data.packages || []);
      setSummary(data.summary || null);
      setError("");
    } catch (e) {
      setError(e.message || "Failed to load packages");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/keys", { cache: "no-store" });
        const data = await res.json();
        // Key induk paket: key utama saja, dan bukan key pribadi (Fase 5).
        setParentKeys((data.keys || []).filter((k) => !k.parentKeyId && !k.isPrivate));
      } catch { /* pilihan key induk kosong sampai Endpoint punya key */ }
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

  const parentName = (id) => parentKeys.find((k) => k.id === id)?.name || "(parent key deleted)";
  const parentLabel = (pkg) => (pkg.ownsKey ? "Dedicated key for this package" : parentName(pkg.parentKeyId));

  // --- optimistic local patchers -------------------------------------
  const patchLocalPkg = (id, patch) =>
    setPackages((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const patchLocalBuyer = (pkgId, buyerId, patch) =>
    setPackages((list) =>
      list.map((p) =>
        p.id === pkgId
          ? { ...p, buyers: (p.buyers || []).map((b) => (b.id === buyerId ? { ...b, ...patch } : b)) }
          : p
      )
    );

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError("");
    setFormOpen(true);
  };

  const startEdit = (pkg) => {
    setEditingId(pkg.id);
    setForm({
      name: pkg.name || "",
      parentKeyId: pkg.parentKeyId || "",
      ownKey: !!pkg.ownsKey,
      priceAmount: pkg.priceAmount ?? "",
      priceCurrency: pkg.priceCurrency || "",
      rpm: pkg.rpm ?? "",
      perDay: pkg.perDay ?? "",
      perDayTokens: pkg.perDayTokens ?? "",
      activeDays: pkg.activeDays ?? "",
      stock: pkg.stock ?? "",
      allowedModels: (pkg.allowedModels || []).join(", "),
      buyerNote: pkg.buyerNote || "",
      prompt: pkg.prompt || "",
    });
    setError("");
    setFormOpen(true);
  };

  const submit = async () => {
    setBusy("save");
    try {
      const payload = {
        name: form.name,
        priceAmount: numOrNull(form.priceAmount),
        priceCurrency: form.priceCurrency,
        rpm: numOrNull(form.rpm),
        perDay: numOrNull(form.perDay),
        perDayTokens: numOrNull(form.perDayTokens),
        activeDays: numOrNull(form.activeDays),
        stock: numOrNull(form.stock),
        allowedModels: form.allowedModels,
        buyerNote: form.buyerNote,
        prompt: form.prompt,
      };
      if (editingId) {
        await jsonFetch(`/api/market/${editingId}`, { method: "PATCH", body: JSON.stringify(payload) });
      } else if (form.ownKey) {
        payload.ownKey = true;
        await jsonFetch("/api/market", { method: "POST", body: JSON.stringify(payload) });
      } else {
        payload.parentKeyId = form.parentKeyId;
        await jsonFetch("/api/market", { method: "POST", body: JSON.stringify(payload) });
      }
      setFormOpen(false);
      setForm(EMPTY_FORM);
      setEditingId(null);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  // Toggle aktif/jeda paket: optimistic — flip di tempat dulu, server
  // menyusul; gagal → muat ulang senyap untuk sinkron lagi.
  const patchPkg = async (pkg, patch) => {
    patchLocalPkg(pkg.id, patch);
    try {
      await jsonFetch(`/api/market/${pkg.id}`, { method: "PATCH", body: JSON.stringify(patch) });
    } catch (e) {
      setError(e.message);
      await load();
    }
  };

  const deletePkg = (pkg) => {
    setConfirmState({
      title: "Delete Package",
      message: `${translate("Delete package")} "${pkg.name}"? ${translate("Buyer keys of this package will be deactivated too.")}`,
      confirmText: "Delete",
      onConfirm: async () => {
        setConfirmState(null);
        setPackages((list) => list.filter((p) => p.id !== pkg.id));
        try {
          await jsonFetch(`/api/market/${pkg.id}`, { method: "DELETE" });
          await load();
        } catch (e) {
          setError(e.message);
          await load();
        }
      },
    });
  };

  const submitIssue = async () => {
    const buyerName = issueName.trim();
    if (!buyerName || !issuePkg) return;
    setBusy("issue");
    try {
      const data = await jsonFetch(`/api/market/${issuePkg.id}/issue`, {
        method: "POST",
        body: JSON.stringify({ buyerName }),
      });
      const pkgName = issuePkg.name;
      const pkgSnapshot = issuePkg;
      setIssuePkg(null);
      setIssueName("");
      setIssued({ key: data.key, buyerName, packageName: pkgName, pkg: pkgSnapshot });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const buyerToggle = async (pkg, buyer) => {
    patchLocalBuyer(pkg.id, buyer.id, { isActive: !buyer.isActive });
    try {
      await jsonFetch(`/api/keys/${buyer.id}`, {
        method: "PUT",
        body: JSON.stringify({ isActive: !buyer.isActive }),
      });
    } catch (e) {
      setError(e.message);
      await load();
    }
  };

  const buyerRevoke = (pkg, buyer) => {
    setConfirmState({
      title: "Revoke Key",
      message: `${translate("Revoke key")} "${buyer.name}"? ${translate("The key will immediately become unusable.")}`,
      confirmText: "Revoke",
      onConfirm: async () => {
        setConfirmState(null);
        patchLocalBuyer(pkg.id, buyer.id, { isActive: false });
        try {
          await jsonFetch(`/api/keys/${buyer.id}`, { method: "DELETE" });
          await load();
        } catch (e) {
          setError(e.message);
          await load();
        }
      },
    });
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-6 glass-lite">
        <CardSkeleton />
      </div>
    );
  }

  const field = (label, node) => (
    <div className="min-w-0">
      <label className="text-sm font-medium block mb-1">{label}</label>
      {node}
    </div>
  );

  return (
    <div className="flex flex-col gap-6 glass-lite">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">storefront</span>
            Market
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Manual selling: create packages, issue buyer keys from here. Payments are handled outside the system.
          </p>
        </div>
        <Button icon="add" onClick={openCreate} className="w-full sm:w-auto shrink-0">Create Package</Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-500/10 text-red-600 dark:text-red-400 text-sm px-4 py-3">
          {error}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            ["Active packages", summary.activePackages],
            ["Total buyers", summary.totalBuyers],
            ["Total requests", summary.totalRequests],
            ["Total tokens", Number(summary.totalTokens || 0).toLocaleString("id-ID")],
          ].map(([label, value]) => (
            <Card key={label} className="text-center py-4">
              <p className="text-2xl font-semibold">{value}</p>
              <p className="text-xs text-text-muted mt-1">{label}</p>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <h2 className="text-lg font-semibold mb-4">Packages & Buyers</h2>
        {packages.length === 0 ? (
          <p className="text-sm text-text-muted">No packages yet. Create your first package using the button above.</p>
        ) : (
          <div className="flex flex-col divide-y divide-border-subtle">
            {packages.map((pkg) => (
              <div key={pkg.id} className="py-4 flex flex-col gap-3">
                <div className="flex items-start gap-3 flex-wrap">
                  <div className="flex-1 min-w-0 sm:min-w-[200px]">
                    <p className="font-medium break-words">
                      {pkg.name}
                      {pkg.priceAmount != null && (
                        <span className="text-text-muted font-normal"> · {pkg.priceCurrency} {Number(pkg.priceAmount).toLocaleString("id-ID")}</span>
                      )}
                      {pkg.isPaused && <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-semibold">PAUSED</span>}
                      {!pkg.isActive && <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-500 font-semibold">INACTIVE</span>}
                    </p>
                    <p className="text-xs text-text-muted mt-1 break-words">
                      Parent: {parentLabel(pkg)} · Buyers: {pkg.buyersActive}/{pkg.buyersTotal} active
                      {` · ${Number(pkg.totalRequests || 0).toLocaleString("id-ID")} request · ${Number(pkg.totalTokens || 0).toLocaleString("id-ID")} token`}
                    </p>
                    <div className="flex gap-1.5 flex-wrap mt-2">
                      {quotaChips(pkg).map((c) => (
                        <span key={c} className="text-[11px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">{c}</span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-text-muted">Active</span>
                    <Toggle checked={pkg.isActive} onChange={() => patchPkg(pkg, { isActive: !pkg.isActive })} />
                    <span className="text-xs text-text-muted">Pause</span>
                    <Toggle checked={pkg.isPaused} onChange={() => patchPkg(pkg, { isPaused: !pkg.isPaused })} />
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <Button size="sm" variant="outline" onClick={() => setQuotaPkg(pkg)}>Limits</Button>
                    <Button size="sm" variant="outline" onClick={() => startEdit(pkg)}>Edit</Button>
                    <Button size="sm" variant="outline" disabled={!pkg.isActive || pkg.isPaused} onClick={() => { setIssuePkg(pkg); setIssueName(""); }}>
                      Issue Key
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => deletePkg(pkg)}>Delete</Button>
                  </div>
                </div>

                {pkg.buyers.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-text-muted">Sort buyers:</span>
                      <select
                        className="rounded-lg border border-border bg-surface px-2 py-1 text-xs"
                        value={buyerSort[pkg.id] || "urutan"}
                        onChange={(e) => setBuyerSort((m) => ({ ...m, [pkg.id]: e.target.value }))}
                      >
                        {Object.entries(BUYER_SORTS).map(([key, [label]]) => (
                          <option key={key} value={key}>{label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col divide-y divide-border-subtle rounded-lg border border-border-subtle">
                      {[...pkg.buyers].sort(BUYER_SORTS[buyerSort[pkg.id] || "urutan"][1]).map((b) => (
                        <div key={b.id} className="px-3 py-2 flex items-center gap-x-3 gap-y-2 flex-wrap text-sm">
                          <span className="font-medium min-w-0 break-words">{b.name}</span>
                          <span className="text-xs text-text-muted min-w-0 break-words">
                            {new Date(b.createdAt).toLocaleDateString("id-ID")}
                            {b.expiresAt ? ` · until ${new Date(b.expiresAt).toLocaleDateString("id-ID")}` : ""}
                            {` · ${b.requests} req (${b.requestsToday || 0} today) · ${Number(b.tokens || 0).toLocaleString("id-ID")} token`}
                            {b.lastActive ? ` · active ${new Date(b.lastActive).toLocaleString("id-ID")}` : " · never active"}
                          </span>
                          <span className={`text-[11px] px-1.5 py-0.5 rounded font-semibold ${b.isActive ? "bg-green-500/15 text-green-500" : "bg-red-500/15 text-red-500"}`}>
                            {b.isActive ? "ACTIVE" : "OFF"}
                          </span>
                          <div className="flex gap-2 ml-auto">
                            <Button size="sm" variant="outline" onClick={() => buyerToggle(pkg, b)}>
                              {b.isActive ? "Pause" : "Activate"}
                            </Button>
                            <Button size="sm" variant="danger" onClick={() => buyerRevoke(pkg, b)}>
                              Revoke
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Buat / Ubah Paket — modal (Fase 11) */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? "Package Config" : "Create Package"}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button
              disabled={busy === "save" || !form.name.trim() || (!editingId && !form.ownKey && !form.parentKeyId)}
              onClick={submit}
              loading={busy === "save"}
            >
              {editingId ? "Save" : "Create Package"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="grid sm:grid-cols-2 gap-3">
            {field("Package name", (
              <Input placeholder="e.g. Budget 30 days" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            ))}
            {field("Parent key", editingId ? (
              <Input value={form.ownKey ? "Dedicated key for this package" : parentName(form.parentKeyId)} disabled />
            ) : (
              <div className="flex flex-col gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <Toggle
                    checked={form.ownKey}
                    onChange={() => setForm((f) => ({ ...f, ownKey: !f.ownKey }))}
                  />
                  Create a dedicated key for this package
                </label>
                {!form.ownKey && (
                  <select
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                    value={form.parentKeyId}
                    onChange={(e) => setForm((f) => ({ ...f, parentKeyId: e.target.value }))}
                  >
                    <option value="">— select a key —</option>
                    {parentKeys.map((k) => (
                      <option key={k.id} value={k.id}>{k.name}{k.keyMode === "share" ? " (template)" : ""}</option>
                    ))}
                  </select>
                )}
              </div>
            ))}
            {field("Price (label only)", (
              <div className="flex gap-2">
                <Input type="number" min="0" placeholder="50000" value={form.priceAmount} onChange={(e) => setForm((f) => ({ ...f, priceAmount: e.target.value }))} />
                <Input placeholder="Rp" className="max-w-[90px]" value={form.priceCurrency} onChange={(e) => setForm((f) => ({ ...f, priceCurrency: e.target.value }))} />
              </div>
            ))}
            {field("RPM (requests/min)", (
              <Input type="number" min="1" placeholder="∞" value={form.rpm} onChange={(e) => setForm((f) => ({ ...f, rpm: e.target.value }))} />
            ))}
            {field("Request limit/day", (
              <Input type="number" min="1" placeholder="∞" value={form.perDay} onChange={(e) => setForm((f) => ({ ...f, perDay: e.target.value }))} />
            ))}
            {field("Token limit/day", (
              <Input type="number" min="1" placeholder="∞" value={form.perDayTokens} onChange={(e) => setForm((f) => ({ ...f, perDayTokens: e.target.value }))} />
            ))}
            {field("Key active period (days)", (
              <Input type="number" min="1" placeholder="∞" value={form.activeDays} onChange={(e) => setForm((f) => ({ ...f, activeDays: e.target.value }))} />
            ))}
            {field("Buyer stock", (
              <Input type="number" min="1" placeholder="∞" value={form.stock} onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))} />
            ))}
          </div>
          {field("Allowed models (empty = all)", (
            <Input
              placeholder="Separate with commas — e.g. andro, subq/subq-savant-1.4"
              value={form.allowedModels}
              onChange={(e) => setForm((f) => ({ ...f, allowedModels: e.target.value }))}
            />
          ))}
          <div className="grid sm:grid-cols-2 gap-3">
            {field("Package system prompt (optional)", (
              <textarea
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm min-h-[72px]"
                placeholder="Extra instructions for all buyers of this package…"
                value={form.prompt}
                onChange={(e) => setForm((f) => ({ ...f, prompt: e.target.value }))}
              />
            ))}
            {field("Note for buyers (optional)", (
              <textarea
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm min-h-[72px]"
                placeholder="E.g. how to use / seller contact…"
                value={form.buyerNote}
                onChange={(e) => setForm((f) => ({ ...f, buyerNote: e.target.value }))}
              />
            ))}
          </div>
          <p className="text-xs text-text-muted">
            Config changes apply immediately to all buyer keys in this package.
          </p>
        </div>
      </Modal>

      {/* Terbitkan Key Pembeli — modal (Fase 11) */}
      <Modal
        isOpen={!!issuePkg}
        onClose={() => setIssuePkg(null)}
        title="Issue Key"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIssuePkg(null)}>Cancel</Button>
            <Button disabled={busy === "issue" || !issueName.trim()} onClick={submitIssue} loading={busy === "issue"}>
              Issue
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-muted">
            Package: <span className="text-text-main font-medium">{issuePkg?.name}</span>
          </p>
          {field("Buyer name", (
            <Input
              placeholder="Buyer name…"
              value={issueName}
              onChange={(e) => setIssueName(e.target.value)}
              autoFocus
            />
          ))}
        </div>
      </Modal>

      {/* Popup Jatah paket (Fase 12) */}
      <Modal
        isOpen={!!quotaPkg}
        onClose={() => setQuotaPkg(null)}
        title={quotaPkg ? `${translate("Limits")} — ${quotaPkg.name}` : translate("Limits")}
        size="sm"
        footer={
          <Button variant="ghost" onClick={() => setQuotaPkg(null)}>Close</Button>
        }
      >
        {quotaPkg && (
          <div className="flex flex-col gap-2">
            <QuotaList pkg={quotaPkg} />
            <p className="text-xs text-text-muted">
              Applies to all buyer keys in this package.
            </p>
          </div>
        )}
      </Modal>

      {/* Secret pembeli — popup bersama (Fase 11); Fase 12: ringkasan
          jatah paket ikut tampil di bawah key agar pemilik bisa
          langsung meneruskannya ke pembeli. */}
      <SecretKeyModal
        isOpen={!!issued}
        onClose={() => setIssued(null)}
        secret={issued?.key || ""}
        title="Buyer Key"
        label={issued ? `${issued.buyerName} · package ${issued.packageName}` : undefined}
        note="Shown once — copy & hand it to the buyer."
      >
        {issued?.pkg && (
          <div className="rounded-[10px] border border-border-subtle px-4 py-2">
            <p className="text-xs font-semibold text-text-muted pt-1">This package's quota</p>
            <QuotaList pkg={issued.pkg} />
          </div>
        )}
      </SecretKeyModal>

      <ConfirmModal
        isOpen={!!confirmState}
        onClose={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm()}
        title={confirmState?.title || "Confirm"}
        message={confirmState?.message}
        confirmText={confirmState?.confirmText || "Yes"}
        cancelText="Cancel"
      />
    </div>
  );
}
