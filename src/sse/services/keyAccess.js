// Per-API-key access control for the /v1/* inference keys.
//
// Two modes per key: UNRESTRICTED (default — exactly today's behaviour) or
// RESTRICTED, where the key may call ONLY the combos and models in its allow
// list. No wildcards, no deny mode. Matching is exact and case-insensitive, on
// RESOLVED identities, so every spelling that routes to the same target is
// treated the same and no spelling can route somewhere the list does not name:
//
//   * a request that routes as a combo (getComboModels — the lookup routing
//     itself uses) is allowed iff that combo's name is listed;
//   * a request that routes to a model is allowed iff its resolved
//     `providerId/model` equals the resolved `providerId/model` of a listed
//     model entry. So `cx/gpt-5`, `codex/gpt-5` and an alias that points there
//     are one target; a raw string that merely looks like a listed entry but
//     routes elsewhere (e.g. `MAIN` when the combo is `Main`, which routes to
//     `openai/MAIN`) is not;
//   * search/fetch (provider IS the model) are allowed iff the resolved
//     provider id is listed, or the request is a listed combo.
//
// An allowed combo grants its members when they are reached THROUGH that combo
// (the check runs once, on the requested target, before combo expansion). It
// does not grant calling a member directly by name — that needs its own entry.
// The check runs before any credential lookup, so a denied request never
// touches a provider account.
import { getApiKeyByKey, getApiKeyById, getApiKeyChildren } from "@/lib/db/repos/apiKeysRepo.js";
import { getMarketPackageById } from "@/lib/db/repos/marketRepo.js";
import { getShareIpPolicy, isIpBanned } from "@/lib/db/repos/shareIpRulesRepo.js";
import { getClientIp } from "@/lib/share/shareService.js";
import { sumTokensByApiKeys, recordKeyActivity, countActivityByKeyIds } from "@/lib/db/repos/usageRepo.js";
import { getCombos } from "@/lib/db/repos/combosRepo.js";
import { getModelInfo, getComboModels } from "./model.js";
import { resolveProviderId } from "@/shared/constants/providers.js";
import {
  KEY_ACCESS_COMBO_OWNER,
  KEY_ACCESS_PROVIDER_AS_MODEL_KINDS,
  keyAccessDeniedMessage,
} from "@/shared/constants/keyAccess.js";
import { errorResponse } from "open-sse/utils/error.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import * as log from "../utils/logger.js";

const lower = (s) => String(s).toLowerCase();
const canonicalModel = (provider, model) => lower(`${provider}/${model}`);

/**
 * The client key, read from the same places and in the same order as the
 * middleware (src/dashboardGuard.js) reads the key it authorizes a remote
 * /v1 call with: Bearer, x-api-key, x-goog-api-key, ?key=. Handlers' own
 * extractApiKey() only reads the first two, so using it here would let a
 * restricted key sent as x-goog-api-key look like "no key" (= unrestricted).
 */
export function extractClientApiKey(request) {
  const headers = request?.headers;
  if (!headers?.get) return null;
  const auth = headers.get("Authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7);
  const xApiKey = headers.get("x-api-key");
  if (xApiKey) return xApiKey;
  const googKey = headers.get("x-goog-api-key");
  if (googKey) return googKey;
  try {
    return new URL(request.url).searchParams.get("key") || null;
  } catch {
    return null;
  }
}

function normalizeLimits(limits) {
  if (!limits) return null;
  const out = {
    perHour: limits.perHour ?? null,
    perDay: limits.perDay ?? null,
    concurrent: limits.concurrent ?? null,
    expiresAt: limits.expiresAt || null,
    // Fase 8: RPM (admission-time) + per-day token cap (market packages).
    rpm: limits.rpm ?? null,
    perDayTokens: limits.perDayTokens ?? null,
    // Fase 27: kuota token pool berbagi (plafon keluarga, sejak reset).
    tokenQuota: limits.tokenQuota ?? null,
    tokenQuotaResetAt: limits.tokenQuotaResetAt || null,
  };
  return out.perHour || out.perDay || out.concurrent || out.expiresAt || out.rpm || out.perDayTokens || out.tokenQuota ? out : null;
}

/**
 * Access context for the request's key, or null when the request carries no
 * identified key with any policy (no key, unknown key, or a key with neither
 * an allow list nor limits). Keys are only authenticated elsewhere
 * (middleware / requireApiKey); this decides what an identified key may call
 * and which usage limits apply to it.
 */
export async function getKeyAccessContext(request) {
  const apiKey = extractClientApiKey(request);
  if (!apiKey) return null;
  const record = await getApiKeyByKey(apiKey);
  if (!record) return null;
  // Child keys (issued from a share template) carry no policy of their own:
  // the parent template's allow list and limits are the child's policy, read
  // live so editing the template changes every recipient at once.
  let policyHolder = record;
  if (record.parentKeyId) {
    const parent = await getApiKeyById(record.parentKeyId);
    if (!parent) return null;
    policyHolder = parent;
  }
  let restricted = !!policyHolder.access?.restricted;
  let limits = normalizeLimits(policyHolder.limits);
  let allow = policyHolder.access.allow || [];
  let policyId = policyHolder.id;
  // Fase 5: a child key whose parent was marked private is denied
  // outright — a private key must not have working shared keys. The
  // parent key itself is unaffected (the owner keeps using it).
  const parentPrivate = !!record.parentKeyId && !!policyHolder.isPrivate;
  // Fase 4: a child key presented from a banned IP is denied outright,
  // even when the family carries no other policy.
  let ipBanned = false;
  if (record.parentKeyId) {
    try {
      ipBanned = isIpBanned(await getShareIpPolicy(), getClientIp(request));
    } catch { /* policy lookup failure must not break normal traffic */ }
  }
  // Fase 8: a market (sold) key takes its WHOLE policy from its package —
  // quota, model list, and hold state — not from its parent template.
  // The buyer is counted individually (family = the buyer's key alone),
  // and the key's own expiry (issuance + package activeDays) applies.
  let marketHeld = false;
  let familyKeys = null;
  let familyKeyIds = null;
  if (record.packageId) {
    let pkg = null;
    try { pkg = await getMarketPackageById(record.packageId); } catch { pkg = null; }
    if (!pkg) {
      marketHeld = true; // package deleted: fail closed
      restricted = false;
      limits = null;
    } else {
      marketHeld = !pkg.isActive || !!pkg.isPaused;
      const pkgModels = Array.isArray(pkg.allowedModels) ? pkg.allowedModels.filter(Boolean) : [];
      restricted = pkgModels.length > 0;
      allow = pkgModels;
      limits = normalizeLimits({
        rpm: pkg.rpm,
        perDay: pkg.perDay,
        perDayTokens: pkg.perDayTokens,
        expiresAt: record.limits?.expiresAt || null,
      });
    }
    policyId = record.id;
    familyKeys = [record.key];
    familyKeyIds = [record.id];
  }
  if (!restricted && !limits && !ipBanned && !parentPrivate && !marketHeld) {
    // Fase 11: a valid key with NO policy still returns a bare context —
    // every consumer treats it exactly like the old null (unrestricted,
    // no limits) — so that its admitted requests can be recorded for
    // activity counting. Activity must not depend on a key having a
    // policy, nor on the upstream reporting token usage.
    return {
      keyId: record.id,
      keyName: record.name || record.id,
      policyId: record.id,
      restricted: false,
      allow: [],
      limits: null,
      ipBanned: false,
      parentPrivate: false,
      marketHeld: false,
      familyKeys: [record.key],
      familyKeyIds: [record.id],
      _requestKeyId: record.id,
      _sets: null,
      _limitChecked: false,
      _admissionRecorded: false,
    };
  }
  if (!familyKeys) {
    // Raw key strings of the whole share family (policy holder + its issued
    // children): rate limits are counted across the family, like the shared
    // quota on the public share page. familyKeyIds mirrors the same set by
    // apiKeys id for the admission-activity counters (Fase 11).
    familyKeys = [policyHolder.key];
    familyKeyIds = [policyHolder.id];
    if (policyHolder.id !== record.id) {
      familyKeys.push(record.key);
      familyKeyIds.push(record.id);
    }
    try {
      const children = await getApiKeyChildren(policyHolder.id);
      for (const child of children) {
        if (child.key && !familyKeys.includes(child.key)) familyKeys.push(child.key);
        if (child.id && !familyKeyIds.includes(child.id)) familyKeyIds.push(child.id);
      }
    } catch { /* counting falls back to the keys already collected */ }
  }
  return {
    keyId: record.id,
    keyName: record.name || record.id,
    policyId,
    restricted,
    allow,
    limits,
    ipBanned,
    parentPrivate,
    marketHeld,
    familyKeys,
    familyKeyIds,
    _requestKeyId: record.id,
    _sets: null,
    _limitChecked: false,
    _admissionRecorded: false,
  };
}

// Fase 5: first gate of every enforce* function — a child of a private
// parent is denied before any other policy is consulted.
export function privateDeniedResponse(ctx) {
  if (!ctx?.parentPrivate) return null;
  log.warn("AUTH", `key-private: key penerima "${ctx.keyName}" ditolak — key induk dijadikan pribadi`);
  return errorResponse(
    HTTP_STATUS.FORBIDDEN,
    "The parent key has been made private by its owner. This recipient key can no longer be used."
  );
}

// Fase 8: a sold key whose package is paused/inactive/deleted is held —
// the seller paused the package (or took it off the market), so every
// buyer key of that package stops at once.
export function marketHeldResponse(ctx) {
  if (!ctx?.marketHeld) return null;
  log.warn("AUTH", `market: key pembeli "${ctx.keyName}" ditolak — paket sedang ditahan`);
  return errorResponse(
    HTTP_STATUS.FORBIDDEN,
    "This key's package is on hold by the seller. Contact the seller if this is a mistake."
  );
}

// Fase 4: shared first gate of every enforce* function.
export function ipBanDeniedResponse(ctx) {
  if (!ctx?.ipBanned) return null;
  log.warn("AUTH", `share-ip: key "${ctx.keyName}" ditolak — IP diblokir`);
  return errorResponse(
    HTTP_STATUS.FORBIDDEN,
    "This IP address is blocked by the key owner. Contact the key owner if this is a mistake."
  );
}

/**
 * Expiry + request-count limits for the context's key family. Returns a
 * denial Response, or null when the request is within limits. Runs at most
 * once per context (contexts are per-request).
 */
// Fase 8: RPM windows, counted at ADMISSION time (when the request is
// accepted into the pipeline, inside checkKeyLimits) — not from the usage
// history, which only records requests whose upstream reported token
// usage (the Fase 2 caveat). In-memory per presented key, like the
// concurrency counters below: the server is a single process, and the
// window is only 60 seconds, so a restart costs at most one window.
const rpmHits = new Map();

function checkRpm(ctx) {
  const rpm = ctx.limits?.rpm;
  if (!rpm) return null;
  const now = Date.now();
  const cutoff = now - 60_000;
  const hits = (rpmHits.get(ctx.keyId) || []).filter((t) => t > cutoff);
  if (hits.length >= rpm) {
    rpmHits.set(ctx.keyId, hits);
    log.warn("AUTH", `key-limits: key "${ctx.keyName}" hit rpm cap (${hits.length}/${rpm})`);
    return errorResponse(HTTP_STATUS.RATE_LIMITED, `Rate limit of ${rpm} requests per minute reached. Try again in a moment.`);
  }
  hits.push(now);
  rpmHits.set(ctx.keyId, hits);
  return null;
}

// Fase 11: record one admitted request for the context's presented key.
// Called by the enforce* gates at the exact point a request is let
// through (after expiry/limit/IP/private/market checks and the allow
// list), once per context. This is what makes activity & recipient
// numbers honest: the record exists whether or not the upstream later
// reports token usage. Recording must never break traffic.
async function recordAdmission(ctx) {
  if (!ctx || ctx._admissionRecorded || !ctx._requestKeyId) return;
  ctx._admissionRecorded = true;
  try {
    await recordKeyActivity(ctx._requestKeyId);
  } catch { /* activity recording is best-effort */ }
}

export async function checkKeyLimits(ctx) {
  if (!ctx?.limits || ctx._limitChecked) return null;
  ctx._limitChecked = true;
  const limits = ctx.limits;
  if (limits.expiresAt && new Date(limits.expiresAt).getTime() <= Date.now()) {
    log.warn("AUTH", `key-limits: key "${ctx.keyName}" expired`);
    return errorResponse(HTTP_STATUS.FORBIDDEN, "This key has expired.");
  }
  const rpmDenied = checkRpm(ctx);
  if (rpmDenied) return rpmDenied;
  // Fase 11: hour/day request caps count ADMITTED requests (keyActivity),
  // not usageHistory — the history only holds requests whose upstream
  // reported token usage, so caps silently under-counted whole providers
  // (the Fase 2 caveat). Token caps still count usageHistory tokens:
  // tokens only exist there.
  if (limits.perHour) {
    const since = new Date(Date.now() - 3600_000).toISOString();
    const used = await countActivityByKeyIds(ctx.familyKeyIds, since);
    if (used >= limits.perHour) {
      log.warn("AUTH", `key-limits: key "${ctx.keyName}" hit hourly cap (${used}/${limits.perHour})`);
      return errorResponse(HTTP_STATUS.RATE_LIMITED, `Limit of ${limits.perHour} requests per hour reached. Try again later.`);
    }
  }
  if (limits.perDay) {
    const since = new Date(Date.now() - 86400_000).toISOString();
    const used = await countActivityByKeyIds(ctx.familyKeyIds, since);
    if (used >= limits.perDay) {
      log.warn("AUTH", `key-limits: key "${ctx.keyName}" hit daily cap (${used}/${limits.perDay})`);
      return errorResponse(HTTP_STATUS.RATE_LIMITED, `Limit of ${limits.perDay} requests per day reached. Try again tomorrow.`);
    }
  }
  // Fase 27: kuota pool — token keluarga (induk + key pool + key lama)
  // sejak reset manual owner. Token hanya ada di usageHistory, jadi
  // provider yang tidak melaporkan usage tidak mengurangi kuota
  // (keterbatasan yang sama dengan cap token harian Market).
  if (limits.tokenQuota) {
    const since = limits.tokenQuotaResetAt || "1970-01-01T00:00:00.000Z";
    const usedTokens = await sumTokensByApiKeys(ctx.familyKeys, since);
    if (usedTokens >= limits.tokenQuota) {
      log.warn("AUTH", `key-limits: pool "${ctx.keyName}" kuota token habis (${usedTokens}/${limits.tokenQuota})`);
      return errorResponse(HTTP_STATUS.RATE_LIMITED, `Kuota token berbagi habis (${usedTokens}/${limits.tokenQuota} token). Hubungi pemilik key.`);
    }
  }
  if (limits.perDayTokens) {
    const since = new Date(Date.now() - 86400_000).toISOString();
    const usedTokens = await sumTokensByApiKeys(ctx.familyKeys, since);
    if (usedTokens >= limits.perDayTokens) {
      log.warn("AUTH", `key-limits: key "${ctx.keyName}" hit daily token cap (${usedTokens}/${limits.perDayTokens})`);
      return errorResponse(HTTP_STATUS.RATE_LIMITED, `Limit of ${limits.perDayTokens} tokens per day reached. Try again tomorrow.`);
    }
  }
  return null;
}

// In-flight request counters per policy holder (a share family shares one
// counter). Single-process server, so an in-memory map is authoritative.
const keyInflight = new Map();

/**
 * Try to take one concurrency slot for the context's key family.
 * Returns { full: true } when the cap is reached, otherwise
 * { release } — release is null when the key has no concurrency cap.
 */
export function tryAcquireKeySlot(ctx) {
  const max = ctx?.limits?.concurrent;
  if (!max) return { release: null };
  const id = ctx.policyId || ctx.keyId;
  const current = keyInflight.get(id) || 0;
  if (current >= max) return { full: true, release: null };
  keyInflight.set(id, current + 1);
  let released = false;
  return {
    release: () => {
      if (released) return;
      released = true;
      const next = (keyInflight.get(id) || 1) - 1;
      if (next <= 0) keyInflight.delete(id);
      else keyInflight.set(id, next);
    },
  };
}

export function keySlotFullResponse(ctx) {
  log.warn("AUTH", `key-limits: key "${ctx.keyName}" hit concurrency cap (${ctx.limits.concurrent})`);
  return errorResponse(HTTP_STATUS.RATE_LIMITED, `Limit of ${ctx.limits.concurrent} concurrent requests reached. Wait for other requests to finish.`);
}

/**
 * Effective system-prompt injection for a raw API key string: the key's own
 * preset/custom prompt, or its parent template's when it is a child key.
 * Returns null when the key configures no injection.
 */
export async function getKeyInjectConfig(apiKey) {
  if (!apiKey) return null;
  const record = await getApiKeyByKey(apiKey);
  if (!record) return null;
  let holder = record;
  if (record.parentKeyId) {
    const parent = await getApiKeyById(record.parentKeyId);
    if (!parent) return null;
    holder = parent;
  }
  const inject = holder.inject || {};
  if (!inject.preset && !inject.prompt) return null;
  return {
    preset: inject.preset || null,
    level: inject.level || "full",
    prompt: inject.prompt || null,
  };
}

/**
 * Fase 9: per-package system prompt for a market (sold) key. Buyer keys
 * take their policy from the package (see getKeyAccessContext), and the
 * package prompt is one layer of it — read live from the package row, so
 * editing the package changes every buyer at once. Returns null when the
 * key is not a sale or the package sets no prompt.
 */
export async function getPackagePrompt(apiKey) {
  if (!apiKey) return null;
  const record = await getApiKeyByKey(apiKey);
  if (!record?.packageId) return null;
  let pkg = null;
  try { pkg = await getMarketPackageById(record.packageId); } catch { pkg = null; }
  const prompt = pkg?.prompt?.trim();
  return prompt ? pkg.prompt : null;
}

// Resolve the allow list once per request: combo names, resolved model ids,
// and resolved provider ids (for provider-as-model kinds).
async function getAllowSets(ctx) {
  if (ctx._sets) return ctx._sets;
  const comboNames = new Set((await getCombos()).map((c) => lower(c.name)));
  const combos = new Set();
  const models = new Set();
  const providers = new Set();
  for (const entry of ctx.allow) {
    const key = lower(entry);
    if (comboNames.has(key)) {
      combos.add(key);
      continue;
    }
    const info = await getModelInfo(entry);
    if (info?.provider && info.model) models.add(canonicalModel(info.provider, info.model));
    if (!entry.includes("/")) providers.add(lower(resolveProviderId(entry)));
  }
  ctx._sets = { combos, models, providers };
  return ctx._sets;
}

async function isModelStringAllowed(ctx, requested) {
  const sets = await getAllowSets(ctx);
  const info = await getModelInfo(requested);
  // provider null ⇔ an existing combo with no members (routes nowhere).
  if (!info?.provider) return sets.combos.has(lower(requested));
  return sets.models.has(canonicalModel(info.provider, info.model));
}

export function keyAccessDeniedResponse(ctx, requested) {
  log.warn("AUTH", `key-access: key "${ctx.keyName}" denied "${requested}"`);
  return errorResponse(HTTP_STATUS.FORBIDDEN, keyAccessDeniedMessage(requested));
}

/**
 * Gate for endpoints whose `model` may be a combo or a model (chat, image, tts).
 * Call with the requested string BEFORE combo expansion.
 * @returns {Promise<Response|null>} a 403 Response, or null when allowed.
 */
export async function enforceKeyAccess(ctx, requested) {
  if (!ctx) return null;
  const privDenied = privateDeniedResponse(ctx);
  if (privDenied) return privDenied;
  const mktDenied = marketHeldResponse(ctx);
  if (mktDenied) return mktDenied;
  const ipDenied = ipBanDeniedResponse(ctx);
  if (ipDenied) return ipDenied;
  const limitDenied = await checkKeyLimits(ctx);
  if (limitDenied) return limitDenied;
  if (!ctx.restricted) {
    await recordAdmission(ctx);
    return null;
  }
  if (typeof requested !== "string" || !requested) return keyAccessDeniedResponse(ctx, String(requested ?? ""));
  const sets = await getAllowSets(ctx);
  const comboModels = await getComboModels(requested);
  const allowed = comboModels
    ? sets.combos.has(lower(requested))
    : await isModelStringAllowed(ctx, requested);
  if (!allowed) return keyAccessDeniedResponse(ctx, requested);
  await recordAdmission(ctx);
  return null;
}

/**
 * Gate for endpoints that resolve a single provider/model themselves
 * (embeddings, stt, systemone, video, Gemini-native TTS). A missing model
 * (e.g. a multipart video body we do not parse) is denied for restricted keys:
 * an unverifiable target is not an allowed one.
 */
export async function enforceKeyAccessResolved(ctx, requested, provider, model) {
  if (!ctx) return null;
  const privDenied = privateDeniedResponse(ctx);
  if (privDenied) return privDenied;
  const mktDenied = marketHeldResponse(ctx);
  if (mktDenied) return mktDenied;
  const ipDenied = ipBanDeniedResponse(ctx);
  if (ipDenied) return ipDenied;
  const limitDenied = await checkKeyLimits(ctx);
  if (limitDenied) return limitDenied;
  if (!ctx.restricted) {
    await recordAdmission(ctx);
    return null;
  }
  const label = requested || (provider ? `${provider}/${model ?? ""}` : "");
  if (!provider || !model) return keyAccessDeniedResponse(ctx, label);
  const sets = await getAllowSets(ctx);
  if (!sets.models.has(canonicalModel(provider, model))) return keyAccessDeniedResponse(ctx, label);
  await recordAdmission(ctx);
  return null;
}

/**
 * Gate for search/fetch, where the provider IS the model.
 * @param {string[]|null} comboModels - routing's own combo resolution for `requested`
 */
export async function enforceKeyAccessProvider(ctx, requested, comboModels) {
  if (!ctx) return null;
  const privDenied = privateDeniedResponse(ctx);
  if (privDenied) return privDenied;
  const mktDenied = marketHeldResponse(ctx);
  if (mktDenied) return mktDenied;
  const ipDenied = ipBanDeniedResponse(ctx);
  if (ipDenied) return ipDenied;
  const limitDenied = await checkKeyLimits(ctx);
  if (limitDenied) return limitDenied;
  if (!ctx.restricted) {
    await recordAdmission(ctx);
    return null;
  }
  if (typeof requested !== "string" || !requested) return keyAccessDeniedResponse(ctx, String(requested ?? ""));
  const sets = await getAllowSets(ctx);
  const allowed = comboModels
    ? sets.combos.has(lower(requested))
    : sets.providers.has(lower(resolveProviderId(requested)));
  if (!allowed) return keyAccessDeniedResponse(ctx, requested);
  await recordAdmission(ctx);
  return null;
}

/**
 * Capacity-adapter models are appended by the gateway, not chosen by the
 * client. For a restricted key keep only the adapter models the key may call
 * directly; the original targets (already gated) are always kept. Dropping a
 * model just shortens the fallback list, so combo failover is unaffected.
 */
export async function filterAdapterModels(ctx, augmented, original) {
  if (ctx?.parentPrivate || ctx?.marketHeld) return original || [];
  if (!ctx || !ctx.restricted || !Array.isArray(augmented)) return augmented;
  const keep = new Set(original || []);
  const out = [];
  for (const m of augmented) {
    if (keep.has(m) || await isModelStringAllowed(ctx, m)) out.push(m);
    else log.info("AUTH", `key-access: key "${ctx.keyName}" skips adapter model "${m}" (not allowed)`);
  }
  return out;
}

/** /v1/models: a restricted key sees only the combos and models it may call. */
export async function filterModelsListForKey(ctx, list) {
  if (ctx?.parentPrivate || ctx?.marketHeld) return [];
  if (!ctx || !ctx.restricted || !Array.isArray(list)) return list;
  const sets = await getAllowSets(ctx);
  const out = [];
  for (const entry of list) {
    if (!entry?.id) continue;
    if (entry.owned_by === KEY_ACCESS_COMBO_OWNER) {
      if (sets.combos.has(lower(entry.id))) out.push(entry);
      continue;
    }
    const info = await getModelInfo(entry.id);
    if (!info?.provider) continue;
    if (KEY_ACCESS_PROVIDER_AS_MODEL_KINDS.includes(entry.kind)) {
      if (sets.providers.has(lower(info.provider))) out.push(entry);
      continue;
    }
    if (sets.models.has(canonicalModel(info.provider, info.model))) out.push(entry);
  }
  return out;
}
