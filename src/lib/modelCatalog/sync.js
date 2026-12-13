// Daily refresh of model capabilities and list prices from models.dev.
//
// Downloads the catalog, keeps the per-gateway context windows it declares
// (plus whatever else differs from the hand-written tables), and writes it
// next to the database. Failures are swallowed on purpose: a stale or
// missing file just means those tables keep deciding on their own.

import fs from "node:fs";
import path from "node:path";
import { CATALOG_FILE, CATALOG_RAW_FILE, CATALOG_VERSION, invalidateCatalog, installCatalogSource } from "open-sse/providers/catalogOverride.js";

const CATALOG_URL = "https://models.dev/api.json";
const FETCH_TIMEOUT_MS = 60000;

export const SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
const STARTUP_DELAY_MS = 60 * 1000;   // let the server boot and serve first requests
const RETRY_DELAY_MS = 30 * 60 * 1000;

const MODALITY_BY_INPUT = { image: "vision", pdf: "pdf", audio: "audioInput", video: "videoInput" };
// Ignore OUTPUT differences below this: gateways round 200000 vs 202752.
// Context is exempt (Fase 17): the detected window is published as-is, so a
// small relative difference (1000000 in the tables vs 1048576 upstream) is
// still a real delta worth recording.
const LIMIT_TOLERANCE = 0.1;

// zrouter provider id -> models.dev provider id: the same gateway under another
// name. Both halves of the catalog are stored against the local id, so this runs
// while building rather than on every lookup. Providers absent here keep whatever
// the local pattern table resolves; names that already match need no entry.
export const PROVIDER_ALIASES = {
  "github": "github-copilot",
  "glm": "zai",
  "glm-cn": "zhipuai",
  "claude": "anthropic",
  "gemini": "google",
  "kimi": "moonshotai",
  "kimi-cn": "moonshotai-cn",
  "qwen": "alibaba",
  "qwen-cn": "alibaba-cn",
  "zhipu": "zhipuai",
  "hunyuan": "tencent",
  "doubao": "volcengine",
  "cloudflare-ai": "cloudflare-workers-ai",
};

let state = { running: false, lastSync: null, lastError: null, lastResult: null, etag: null, fileVersion: null };
let timer = null;

export function getSyncState() {
  return { ...state, file: CATALOG_FILE, url: CATALOG_URL, intervalMs: SYNC_INTERVAL_MS };
}

// "zai-org/GLM-4.6V:free" -> "glm-4.6v"
function baseId(modelId) {
  const withoutVendor = modelId.includes("/") ? modelId.split("/").pop() : modelId;
  return withoutVendor.toLowerCase().split(":")[0];
}

function writeAtomic(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, contents, "utf8");
  fs.renameSync(`${file}.tmp`, file);
}

// Trimmed copy of the upstream catalog, kept for the add-models skill: same
// models, ~470KB instead of 4.3MB.
function slim(catalog) {
  const out = {};
  for (const [providerId, provider] of Object.entries(catalog)) {
    const models = {};
    for (const [modelId, model] of Object.entries(provider?.models || {})) {
      models[modelId] = {
        i: (model?.modalities?.input || []).filter((x) => x !== "text"),
        c: model?.limit?.context,
        o: model?.limit?.output,
        r: model?.reasoning || undefined,
      };
    }
    out[providerId] = models;
  }
  return out;
}

// models.dev cost (USD per 1M tokens) -> our pricing shape. A "context" tier
// (e.g. Claude Haiku 5.5 above 100K prompt tokens) becomes long_context.
export function toPricing(cost) {
  if (!cost || typeof cost !== "object") return null;
  const { input, output } = cost;
  if (!(Number.isFinite(input) && Number.isFinite(output))) return null;
  const rates = (c) => {
    const r = { input: c.input, output: c.output, reasoning: c.reasoning ?? c.output };
    if (Number.isFinite(c.cache_read)) r.cached = c.cache_read;
    if (Number.isFinite(c.cache_write)) r.cache_creation = c.cache_write;
    return r;
  };
  const pricing = rates(cost);
  const tier = (cost.tiers || []).find((t) => t?.tier?.type === "context" && Number.isFinite(t.tier.size)
    && Number.isFinite(t.input) && Number.isFinite(t.output));
  if (tier) pricing.long_context = { threshold: tier.tier.size, ...rates(tier) };
  return pricing;
}

export function build(catalog, entries) {
  // Upstream provider id -> the local ids it belongs to, taken from the registry
  // snapshot so a gateway listed upstream under another name is still filed
  // under the name requests arrive with. One upstream name can back more than one
  // local id (glm-cn and zhipu are both zhipuai) and each has to resolve; the
  // snapshot only covers the built-in registry, so an upstream provider it does
  // not mention keeps its own name.
  const localIds = new Map();
  for (const { provider } of entries) {
    const upstreamId = PROVIDER_ALIASES[provider] || provider;
    let locals = localIds.get(upstreamId);
    if (!locals) localIds.set(upstreamId, (locals = []));
    if (!locals.includes(provider)) locals.push(provider);
  }

  // Index once: the raw upstream record per provider+model for limits, and the
  // modalities each gateway declares for it.
  const byProvider = {};
  const providers = {};
  const registryIds = new Set(entries.map(({ provider }) => provider));
  // Registry snapshot coverage per local provider (base ids), so the loop
  // below can tell which catalog models the delta loop will never see.
  const registryModels = new Map();
  for (const { provider, model } of entries) {
    let covered = registryModels.get(provider);
    if (!covered) registryModels.set(provider, (covered = new Set()));
    covered.add(baseId(model));
  }
  // Modalities are recorded per gateway upstream and gateways disagree about the
  // same weights — some do not proxy images at all — so the key is provider +
  // model. Keying by model id alone let short ids collide across vendors: "auto",
  // "free" and "efficient" are router modes in one catalog and model names in
  // another, so a router mode inherited a stranger's vision.
  const models = {};
  // Prices are the gateway's own list price, so like limits they are keyed by
  // provider + model, filed under every local id the upstream provider backs.
  const prices = {};
  for (const [providerId, provider] of Object.entries(catalog)) {
    const locals = localIds.get(providerId) || [providerId];
    const modelsById = {};
    const seen = new Set();
    for (const [modelId, model] of Object.entries(provider?.models || {})) {
      const id = baseId(modelId);
      modelsById[id] = model;
      const { context, output } = model?.limit || {};
      const limits = {
        ...(Number.isFinite(context) && context > 0 ? { contextWindow: context } : {}),
        ...(Number.isFinite(output) && output > 0 ? { maxOutput: output } : {}),
      };
      // A custom gateway can use this catalog ID as its public prefix even
      // though it has no built-in registry entry to compute a delta against.
      if (!registryIds.has(providerId)) {
        if (Object.keys(limits).length) (providers[providerId] ||= {})[modelId] = limits;
      }
      // A built-in gateway whose lineup is fetched live (OpenCode Free's
      // free lane is the standing example) lists most of its models only in
      // the catalog: the registry snapshot enumerates a few, so the delta
      // loop below never computes scoped limits for the rest and resolution
      // had no gateway number to consult — a hand-written table entry
      // published 330000 for deepseek-v4.1-flash-free while the gateway's
      // own listing declares 200000 (Fase 23). File the gateway's numbers
      // for the unlisted remainder under the local ids requests arrive
      // with, keyed by base id the way the reader looks them up.
      if (Object.keys(limits).length) {
        for (const local of locals) {
          if (!registryIds.has(local)) continue;
          if (registryModels.get(local)?.has(id)) continue;
          const scoped = (providers[local] ||= {});
          if (!scoped[id]) scoped[id] = limits;
        }
      }
      // One entry per provider+model: several upstream ids can normalize to the
      // same model (claude-opus-4-thinking:1024, :8192, :32768 …) and must not
      // stack their modalities.
      if (seen.has(id)) continue;
      seen.add(id);
      const pricing = toPricing(model?.cost);
      if (pricing) {
        for (const local of locals) prices[`${local}:${id}`] = pricing;
        if (!locals.includes(providerId)) prices[`${providerId}:${id}`] = pricing;
      }
      const declared = {};
      for (const input of model?.modalities?.input || []) {
        const key = MODALITY_BY_INPUT[input];
        if (key) declared[key] = true;
      }
      if (Object.keys(declared).length) {
        // Filed under every local id requests arrive with, and under the upstream
        // id too: a custom provider node can carry the upstream name without
        // appearing in the registry snapshot, and nothing else would resolve for
        // it. The reader takes whichever key it is handed.
        for (const local of locals) models[`${local}:${id}`] = declared;
        if (!locals.includes(providerId)) models[`${providerId}:${id}`] = declared;
      }
    }
    byProvider[providerId] = modelsById;
  }

  // Limits belong to the gateway — each truncates differently — so only the
  // matching provider's own numbers are used, keyed by provider + model.
  for (const { provider, model, contextLength, current } of entries) {
    const alias = PROVIDER_ALIASES[provider];
    const upstream = catalog[provider] ? provider : (alias && catalog[alias] ? alias : null);
    const entry = upstream && byProvider[upstream]?.[baseId(model)];
    if (!entry) continue;

    const delta = {};
    const { context, output } = entry.limit || {};
    // Context is recorded whenever the gateway lists one (Fase 17). Three
    // vetoes used to shrink or lose the published window: the 10% tolerance
    // swallowed 1048576 vs the tables' rounded 1000000; a registry-declared
    // contextLength blocked the delta entirely — but capability resolution
    // never reads that registry field, so morph-dsv4flash (registry 1048576,
    // catalog 1048576) stayed at the pattern floor of 200000; and recording
    // only differences made "the catalog agrees with the tables" look like
    // "no data", leaving room for cross-gateway guesses to override a
    // gateway whose own number was right there. Presence is the signal:
    // a scoped value in the file means this gateway's number is known.
    if (context > 0) {
      delta.contextWindow = context;
    }
    if (output > 0
      && Math.abs(output - current.maxOutput) / current.maxOutput > LIMIT_TOLERANCE) {
      delta.maxOutput = output;
    }
    if (Object.keys(delta).length) (providers[provider] || (providers[provider] = {}))[model] = delta;
  }

  return { models, providers, prices };
}

// Snapshot every registered model with the capabilities the hand-written tables
// resolve on their own, so build() can tell which upstream values are a change.
//
// The previous catalog MUST be detached first. Leaving it installed makes each
// delta relative to the last one, so a value that still agrees with upstream
// looks like "no change" and is dropped — the file erases itself over two runs.
async function collectEntries() {
  const [{ default: registry }, { getCapabilitiesForModel, setCatalogSource }] = await Promise.all([
    import("open-sse/providers/registry/index.js"),
    import("open-sse/providers/capabilities.js"),
  ]);
  setCatalogSource(null);

  const entries = [];
  for (const provider of registry) {
    for (const model of provider.models || []) {
      entries.push({
        provider: provider.id,
        model: model.id,
        contextLength: model.contextLength,
        current: getCapabilitiesForModel(provider.id, model.id),
      });
    }
  }
  return entries;
}

// Run one sync. Returns a summary, or null when it could not complete.
export async function syncModelCatalog() {
  if (state.running) return null;
  state.running = true;
  try {
    const headers = { accept: "application/json" };
    // A file written by an older schema has to be rebuilt even when upstream is
    // unchanged, so only ask upstream for a 304 when the file is current.
    if (state.etag && state.fileVersion === CATALOG_VERSION) headers["if-none-match"] = state.etag;
    const response = await fetch(CATALOG_URL, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });

    let result;
    if (response.status === 304) {
      result = { status: "unchanged" };
    } else if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    } else {
      // ~23ms to parse, once a day, on a server that is otherwise idle at this
      // point — not worth a worker thread.
      const catalog = await response.json();
      const etag = response.headers.get("etag") || null;
      const entries = await collectEntries();
      const { models, providers, prices } = build(catalog, entries);
      const serialized = JSON.stringify({ v: CATALOG_VERSION, etag, syncedAt: Date.now(), models, providers, prices });

      writeAtomic(CATALOG_FILE, serialized);
      writeAtomic(CATALOG_RAW_FILE, JSON.stringify(slim(catalog)));

      state.etag = etag;
      state.fileVersion = CATALOG_VERSION;
      invalidateCatalog();
      result = {
        status: "updated",
        etag,
        bytes: Buffer.byteLength(serialized),
        models: Object.keys(models).length,
        providers: Object.keys(providers).length,
      };
      console.log(`[modelCatalog] ${result.models} models, ${result.providers} providers, ${(result.bytes / 1024).toFixed(1)}KB`);
    }

    state.lastSync = Date.now();
    state.lastError = null;
    state.lastResult = result;
    return result;
  } catch (error) {
    state.lastError = error?.message || String(error);
    console.log(`[modelCatalog] sync failed: ${state.lastError}`);
    return null;
  } finally {
    // collectEntries() detaches the reader; put it back whatever happened.
    await installCatalogSource().catch(() => {});
    state.running = false;
  }
}

// The etag lives in the file we wrote, so a restart can resume from it instead
// of re-downloading 4.3MB to be told nothing changed.
function restoreEtag() {
  try {
    const parsed = JSON.parse(fs.readFileSync(CATALOG_FILE, "utf8"));
    state.etag = parsed.etag || null;
    state.fileVersion = parsed.v || 1;
    state.lastSync = fs.statSync(CATALOG_FILE).mtimeMs;
  } catch {
    state.etag = null;
    state.fileVersion = null;
  }
}

// Schedule the recurring sync. Disable entirely with MODEL_CATALOG_SYNC=off.
export function startModelCatalogSync() {
  if (timer) return;
  if (String(process.env.MODEL_CATALOG_SYNC || "").toLowerCase() === "off") return;
  restoreEtag();

  const schedule = (delay) => {
    timer = setTimeout(async () => {
      const result = await syncModelCatalog();
      schedule(result ? SYNC_INTERVAL_MS : RETRY_DELAY_MS);
    }, delay);
    timer.unref?.();
  };
  schedule(STARTUP_DELAY_MS);
}
