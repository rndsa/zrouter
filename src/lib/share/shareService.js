import crypto from "node:crypto";
import { getAdapter } from "@/lib/db/driver.js";
import {
  getApiKeyById,
  getApiKeyChildren,
  createChildApiKey,
  getPoolKey,
} from "@/lib/db/repos/apiKeysRepo.js";
import {
  listShareRecipients,
  findRecipientByParentAndIp,
  countShareRecipients,
  upsertShareRecipient,
} from "@/lib/db/repos/shareRecipientsRepo.js";
import {
  createShareLink,
  getShareLinkByHash,
  getActiveShareLinkForKey,
  revokeShareLinksForKey,
  touchShareLink,
  updateShareLinkNote,
} from "@/lib/db/repos/shareLinksRepo.js";
import { getShareIpPolicy, checkEnrollIp } from "@/lib/db/repos/shareIpRulesRepo.js";
import { isRecipientActive } from "@/lib/db/repos/usageRepo.js";

// ─── API key sharing ──────────────────────────────────────────────────────
// Behaviour (implemented from scratch for ZRouter):
//   * Every top-level key can have ONE stable share link.
//   * Personal keys produce a "handoff" link: the public page shows the key
//     itself plus the endpoint base URL and the models the key may use.
//   * Share-template keys (keyMode "share") produce an "enroll" link:
//     Fase 27 (koreksi ren) — every recipient receives the SAME pool key
//     (one shared child marked poolKey), so the token quota is one shared
//     pot. Recipients are tracked per IP/name in shareRecipients for the
//     owner list, without distinct keys. Legacy per-person child keys
//     issued before Fase 27 stay valid and count against the same quota.
//   * Abuse guards on enrollment: owner-set cap on recipients
//     (maxChildren), IP ban/allow rules.
//   * Child keys inherit the template's model allow list at request time
//     (enforced in the key-access layer, which resolves the parent).
//   * Links can expire, be revoked, and be regenerated (old URL dies).

const TOKEN_BYTES = 32; // 256-bit bearer token, base64url-encoded (43 chars)
const MIN_TOKEN_LENGTH = 20;

export function generateShareToken() {
  return crypto.randomBytes(TOKEN_BYTES).toString("base64url");
}

export function hashShareToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

// Client IP for enrollment bookkeeping. custom-server.js stamps
// x-9r-real-ip from the TCP socket (trusting forwarding headers only from a
// loopback reverse proxy) and strips client-supplied copies, so it is the
// canonical source in production. The fallbacks cover bare `next dev`,
// where no stamp exists.
export function getClientIp(request) {
  const h = request?.headers;
  if (!h?.get) return "unknown";
  const stamped = h.get("x-9r-real-ip");
  if (stamped) return stamped.trim();
  const realIp = h.get("x-real-ip");
  if (realIp) return realIp.trim();
  const xff = h.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "unknown";
}

function isExpired(link) {
  if (!link?.expiresAt) return false;
  const t = Date.parse(link.expiresAt);
  return Number.isFinite(t) && t <= Date.now();
}

// Resolve a public token to its link + key, with an honest refusal code so
// the public page can explain exactly what happened to the link.
// Returns { ok: true, link, key } or { ok: false, code } where code is one
// of: not_found | expired | revoked | disabled | private.
// Fase 5: a key marked private refuses here, so every public surface
// (page data, enrollment, family stats) stops working at once — the link
// row itself is left untouched and works again if the flag is removed.
export async function resolveShareLink(token) {
  if (!token || typeof token !== "string" || token.length < MIN_TOKEN_LENGTH) {
    return { ok: false, code: "not_found" };
  }
  const link = await getShareLinkByHash(hashShareToken(token));
  if (!link) return { ok: false, code: "not_found" };
  if (!link.isActive) return { ok: false, code: "revoked" };
  if (isExpired(link)) return { ok: false, code: "expired" };
  const key = await getApiKeyById(link.apiKeyId);
  if (!key) return { ok: false, code: "revoked" };
  if (key.isPrivate) return { ok: false, code: "private" };
  if (!key.isActive) return { ok: false, code: "disabled" };
  return { ok: true, link, key };
}

// Owner side: create the key's stable link, or return the existing one.
// With { regenerate: true } the old link is revoked and a fresh token minted.
export async function createOrGetShareLink(key, { expiresAt = null, regenerate = false, note = undefined } = {}) {
  if (key.parentKeyId) {
    throw new Error("Child keys cannot be shared again");
  }
  // Fase 5: private keys can never get a share link (defense in depth —
  // the owner API routes refuse with a 403 before reaching this).
  if (key.isPrivate) {
    throw new Error("Private keys cannot be shared");
  }
  const kind = key.keyMode === "share" ? "enroll" : "handoff";
  if (!regenerate) {
    const existing = await getActiveShareLinkForKey(key.id);
    if (existing && !isExpired(existing)) {
      // Fase 6: an explicitly provided note updates the live link too.
      if (note !== undefined && note !== existing.note) {
        await updateShareLinkNote(existing.id, note);
        existing.note = note || null;
      }
      return existing;
    }
    if (existing) await revokeShareLinksForKey(key.id);
  } else {
    await revokeShareLinksForKey(key.id);
  }
  const token = generateShareToken();
  return createShareLink({
    apiKeyId: key.id,
    token,
    tokenHash: hashShareToken(token),
    kind,
    expiresAt,
    note: note ?? null,
  });
}

export function shareUrl(origin, token) {
  return `${String(origin || "").replace(/\/$/, "")}/share/${token}`;
}

// Fase 29: katalog persis seperti GET /v1/models untuk key ini — jalur
// yang sama, jadi combo, context_length, dan alias System Prompt yang
// berhak tampil persis seperti yang penerima lihat dari API. Impor dinamis
// menghindari siklus modul (route models → keyAccess → shareService).
// Key hanya dipakai internal di sini, tidak pernah ikut terkirim.
async function catalogForKey(key) {
  try {
    const { GET } = await import("@/app/api/v1/models/route.js");
    const request = new Request("http://zrouter.local/v1/models", {
      headers: { Authorization: `Bearer ${key.key}` },
    });
    const response = await GET(request);
    if (!response.ok) return [];
    const body = await response.json().catch(() => ({}));
    return Array.isArray(body.data) ? body.data.filter((m) => m?.id) : [];
  } catch {
    return [];
  }
}

function modelDetail(entry, fallbackId) {
  const contextLength = Number.isFinite(entry?.context_length)
    ? entry.context_length
    : Number.isFinite(entry?.capabilities?.contextWindow)
      ? entry.capabilities.contextWindow
      : null;
  return {
    id: entry?.id || fallbackId,
    contextLength,
    ownedBy: entry?.owned_by || null,
  };
}

// Data for the public share page. Never includes provider credentials — a
// recipient only ever sees gateway keys and model names.
export async function getSharePageData(token, origin) {
  const resolved = await resolveShareLink(token);
  if (!resolved.ok) return resolved;
  const { link, key } = resolved;
  await touchShareLink(link.id);

  const restricted = !!key.access?.restricted;
  const allModels = !restricted;
  const catalog = await catalogForKey(key);
  let models;
  let modelDetails;
  if (restricted) {
    // Terbatas: daftar tetap persis allowlist; katalog hanya mengisi
    // context_length/owner untuk model yang memang diizinkan.
    models = [...(key.access.allow || [])];
    const byId = new Map(catalog.map((m) => [m.id, m]));
    modelDetails = models.map((id) => modelDetail(byId.get(id), id));
  } else {
    // Tak-terbatas: tampilkan katalog beneran (Fase 29 — sebelumnya cuma
    // nama combo, penerima mengira cuma itu modelnya).
    modelDetails = catalog.map((m) => modelDetail(m, m.id));
    models = modelDetails.map((m) => m.id);
  }

  const children = link.kind === "enroll" ? await getApiKeyChildren(key.id) : [];
  // Fase 27: penerima = baris shareRecipients (key pool bersama) + child
  // lama yang masih aktif. "Aktif" penerima pool = terakhir mengambil
  // key < 24 jam (pemakaian per orang tidak bisa dibedakan, key-nya satu).
  const recipients = link.kind === "enroll" ? await listShareRecipients(key.id) : [];
  const liveLegacy = children.filter((c) => c.isActive && !c.poolKey && !c.packageId);
  const childrenTotal = recipients.length + liveLegacy.length;
  const activeChildren =
    recipients.filter((r) => isRecipientActive(r.lastSeenAt)).length +
    liveLegacy.filter((c) => isRecipientActive(c.lastUsedAt)).length;
  const sharedSecret = link.kind === "handoff" ? key.key : null;

  return {
    ok: true,
    data: {
      kind: link.kind,
      keyName: key.name || "API Key",
      baseUrl: `${String(origin || "").replace(/\/$/, "")}/v1`,
      expiresAt: link.expiresAt,
      // Fase 6: owner note + the policy facts the Overview section shows.
      // Status is always "Aktif" here — resolveShareLink already refused
      // paused/revoked/expired/private links above.
      note: link.note || null,
      status: "Active",
      limits: {
        perHour: key.limits?.perHour ?? null,
        perDay: key.limits?.perDay ?? null,
        concurrent: key.limits?.concurrent ?? null,
        keyExpiresAt: key.limits?.expiresAt || null,
        // Fase 27: plafon token pool (sisa dihitung di stats).
        tokenQuota: key.limits?.tokenQuota ?? null,
      },
      // Handoff only: the key itself. Enroll pages see the shared pool
      // key after claiming it with a name.
      apiKey: sharedSecret,
      models,
      modelDetails,
      allModels,
      maxChildren: key.maxChildren ?? null,
      childrenTotal: link.kind === "enroll" ? childrenTotal : null,
      activeChildren: link.kind === "enroll" ? activeChildren : null,
    },
  };
}

// Fase 27: key pool bersama satu induk — dibuat sekali saat penerima
// pertama datang (atau owner membuka Pool), dipakai semua penerima.
export async function ensurePoolKey(key) {
  const existing = await getPoolKey(key.id);
  if (existing) return existing;
  return createChildApiKey({
    name: "Pool",
    parent: key,
    issuedClientIp: null,
    poolKey: true,
  });
}

// Enroll: penerima mengambil key pool BERSAMA (sama untuk semua orang).
// Nama/IP dicatat untuk daftar penerima owner; IP yang sama mengambil
// ulang key yang sama tanpa error.
export async function issueChildKey(token, { name } = {}, clientIp) {
  const resolved = await resolveShareLink(token);
  if (!resolved.ok) return resolved;
  const { link, key } = resolved;
  if (link.kind !== "enroll") {
    return { ok: false, code: "not_enroll" };
  }
  const cleanName = typeof name === "string" ? name.trim().slice(0, 80) : "";
  if (!cleanName) return { ok: false, code: "name_required" };

  const ip = clientIp || "unknown";
  // Fase 4 IP control: banned IPs may not enroll; when an allowlist
  // exists, only listed IPs may enroll.
  const ipGate = checkEnrollIp(await getShareIpPolicy(), ip);
  if (!ipGate.ok) return ipGate;

  const known = await findRecipientByParentAndIp(key.id, ip);
  if (!known && key.maxChildren != null) {
    const total = await countShareRecipients(key.id);
    if (total >= key.maxChildren) return { ok: false, code: "slot_full" };
  }

  const { recipient } = await upsertShareRecipient({ parentKeyId: key.id, name: cleanName, ip });
  const pool = await ensurePoolKey(key);
  return { ok: true, child: pool, recipient };
}

// Aggregate usage for a whole share family (template + its children), from
// the usage history rows that record the presented key string.
export async function getShareFamilyStats(apiKeyId) {
  const parent = await getApiKeyById(apiKeyId);
  if (!parent) return null;
  const children = await getApiKeyChildren(apiKeyId);
  const keyStrings = [parent.key, ...children.map((c) => c.key)].filter(Boolean);
  // Fase 11: requests are ADMITTED requests (apiKeys.requestCount,
  // recorded at admission for every key) — usageHistory only holds the
  // requests whose upstream reported token usage, so the family looked
  // idle on whole providers. Tokens still come from usageHistory.
  const requests = [parent, ...children].reduce((sum, k) => sum + (k.requestCount ?? 0), 0);
  let tokens = 0;
  if (keyStrings.length) {
    const db = await getAdapter();
    const placeholders = keyStrings.map(() => "?").join(", ");
    const row = db.get(
      `SELECT COALESCE(SUM(promptTokens + completionTokens), 0) AS tokens
       FROM usageHistory WHERE apiKey IN (${placeholders}) AND timestamp >= ?`,
      [...keyStrings, parent.limits?.tokenQuotaResetAt || "1970-01-01T00:00:00.000Z"]
    );
    tokens = row?.tokens ?? 0;
  }
  // Honest definitions (Fase 12): "penerima" = issued & not revoked;
  // "aktif" = used the key within the last 24 hours (isRecipientActive)
  // — no longer "used once, active forever".
  const liveLegacy = children.filter((c) => c.isActive && !c.poolKey && !c.packageId);
  const recipients = await listShareRecipients(apiKeyId);
  const tokenQuota = parent.limits?.tokenQuota ?? null;
  return {
    requests,
    tokens,
    // Fase 27: sisa pool bersama (null = tanpa batas).
    tokenQuota,
    tokenRemaining: tokenQuota != null ? Math.max(0, tokenQuota - tokens) : null,
    children: recipients.length + liveLegacy.length,
    activeChildren:
      recipients.filter((r) => isRecipientActive(r.lastSeenAt)).length +
      liveLegacy.filter((c) => isRecipientActive(c.lastUsedAt)).length,
  };
}
