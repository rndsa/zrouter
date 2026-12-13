// Read side of the model catalog synced from models.dev.
//
// The file is the source of truth; the only thing held in memory is a parsed
// copy dropped as soon as the file's mtime changes. getCapabilitiesForModel is
// synchronous and runs per request, so the hot path is one stat (~1us) and the
// parse (~0.1ms on a ~18KB file) only reruns after a sync.

import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "@/lib/dataDir.js";

export const CATALOG_FILE = path.join(DATA_DIR, "model-catalog.json");
// Trimmed upstream catalog, read by the add-models skill (not by the router).
export const CATALOG_RAW_FILE = path.join(DATA_DIR, "model-catalog-raw.json");

// Older versions are rebuilt even when the upstream ETag is unchanged; v3 also
// carries the per-provider list prices read by pricingRepo. v4 (Fase 23) also
// carries scoped limits for models a registry provider only exposes live, so
// older files must be rebuilt rather than resumed from their ETag.
export const CATALOG_VERSION = 4;

const EMPTY = { models: {}, providers: {}, prices: {} };
let cache = EMPTY;
let cachedMtime = -1;
let rawMtime = -1;
let modelContextIndex = null;

// "zai-org/GLM-4.6V:free" -> "glm-4.6v"
function baseId(model) {
  if (!model) return "";
  const withoutVendor = model.includes("/") ? model.split("/").pop() : model;
  return withoutVendor.toLowerCase().split(":")[0];
}

function load() {
  let mtime;
  try {
    mtime = fs.statSync(CATALOG_FILE).mtimeMs;
  } catch {
    cache = EMPTY;
    cachedMtime = -1;
    return cache;
  }
  if (mtime === cachedMtime) return cache;

  cachedMtime = mtime;
  try {
    const parsed = JSON.parse(fs.readFileSync(CATALOG_FILE, "utf8"));
    cache = { models: parsed?.models || {}, providers: parsed?.providers || {}, prices: parsed?.prices || {} };
  } catch {
    cache = EMPTY;
  }
  return cache;
}

// Modalities are recorded per gateway upstream, and gateways disagree about the
// same weights — some do not proxy images at all — so the key is provider +
// model, in the local provider id space, exactly like the limits below. Keying
// by model id alone made short ids collide across vendors: "auto", "free" and
// "efficient" are router modes in one catalog and model names in another, and a
// request to the router mode inherited a stranger's vision.
export function getCatalogModalities(provider, model) {
  if (!provider) return null;
  return load().models[`${provider}:${baseId(model)}`] || null;
}

// Context and output limits are a property of the gateway too: each one
// truncates differently, so these stay keyed by provider + model.
export function getCatalogLimits(provider, model) {
  const byProvider = provider && load().providers[provider];
  if (!byProvider) return null;
  return byProvider[model] || byProvider[baseId(model)] || null;
}

// List price published upstream for this provider + model, in the same shape as
// MODEL_PRICING. Server only (pricingRepo); null when the catalog has none.
export function getCatalogPricing(provider, model) {
  if (!provider || !model) return null;
  return load().prices[`${provider}:${baseId(model)}`] || null;
}

// Force a re-read on the next lookup (called right after a sync writes the file).
export function invalidateCatalog() {
  cachedMtime = -1;
  rawMtime = -1;
  modelContextIndex = null;
}

// ── Model-level context detection (Fase 17) ─────────────────────────────
// The limits above are keyed by provider + model on purpose: each gateway
// truncates differently. But a model served through a provider the catalog
// has no scoped entry for (a custom compatible node, a gateway alias) then
// gets no detected limit at all and falls back to the generic pattern table
// — claude-haiku-5.5 published at 200000 through a node whose upstream
// window is 1000000. The slim raw catalog keeps every upstream listing, so
// the detected window for a model is the value its listings agree on: the
// mode across providers, ties broken by the larger value. Version spelling
// is canonicalized (claude-haiku-5-5 vs claude-haiku-5.5 are one model), and
// the vote count rides along: the caller only applies a value backed by at
// least two listings, so a lone (possibly padded or truncated) listing can
// neither inflate nor shrink a published number.
function canonModelKey(model) {
  return baseId(model).replace(/(\d)-(\d)/g, "$1.$2");
}

function loadModelContextIndex() {
  let mtime;
  try {
    mtime = fs.statSync(CATALOG_RAW_FILE).mtimeMs;
  } catch {
    return modelContextIndex || new Map();
  }
  if (mtime === rawMtime && modelContextIndex) return modelContextIndex;

  rawMtime = mtime;
  const votes = new Map();
  try {
    const parsed = JSON.parse(fs.readFileSync(CATALOG_RAW_FILE, "utf8"));
    for (const provider of Object.values(parsed || {})) {
      for (const [modelId, entry] of Object.entries(provider || {})) {
        const c = entry?.c;
        if (!Number.isFinite(c) || c <= 0) continue;
        const key = canonModelKey(modelId);
        let bucket = votes.get(key);
        if (!bucket) votes.set(key, (bucket = new Map()));
        bucket.set(c, (bucket.get(c) || 0) + 1);
      }
    }
  } catch {
    // Unreadable raw file: detection just stays off until the next sync.
  }

  modelContextIndex = new Map();
  for (const [key, bucket] of votes) {
    let best = null, bestVotes = 0, total = 0;
    for (const [value, count] of bucket) {
      total += count;
      if (count > bestVotes || (count === bestVotes && value > best)) {
        best = value;
        bestVotes = count;
      }
    }
    modelContextIndex.set(key, { contextWindow: best, votes: total });
  }
  return modelContextIndex;
}

// Detected context window for a model, regardless of serving provider.
// Returns { contextWindow, votes } or null when the catalog never saw it.
export function getCatalogModelContext(model) {
  if (!model) return null;
  return loadModelContextIndex().get(canonModelKey(model)) || null;
}

// Hand the reader to capabilities.js. That module is bundled into the browser
// too, so it cannot import this file directly — the server pushes it in.
export async function installCatalogSource() {
  const { setCatalogSource } = await import("./capabilities.js");
  setCatalogSource({ getModalities: getCatalogModalities, getLimits: getCatalogLimits, getModelContext: getCatalogModelContext });
}
