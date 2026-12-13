import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// catalogOverride reads its file paths from DATA_DIR at import time, so the
// temp data dir has to be in place before the first import.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "9r-fase17-"));
process.env.DATA_DIR = dataDir;

let build, getCatalogLimits, getCatalogModelContext, capabilities;

beforeAll(async () => {
  ({ build } = await import("../../src/lib/modelCatalog/sync.js"));
  ({ getCatalogLimits, getCatalogModelContext } = await import("../../open-sse/providers/catalogOverride.js"));
  capabilities = await import("../../open-sse/providers/capabilities.js");

  // Slim raw catalog: the same model listed by several gateways, in both
  // version spellings, plus one model only a single gateway carries.
  const raw = {
    kilo: { "anthropic/claude-haiku-5.5": { c: 1000000 } },
    "nano-gpt": { "anthropic/claude-haiku-5.5": { c: 1000000 } },
    venice: { "claude-haiku-5-5": { c: 1000000 } },
    morph: { "morph-dsv4flash": { c: 1048576 } },
    junk: { "tiny-model": { c: 262144 } },
  };
  fs.writeFileSync(path.join(dataDir, "model-catalog-raw.json"), JSON.stringify(raw));
});

afterAll(() => {
  capabilities.setCatalogSource(null);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("fase17 catalog build", () => {
  it("records a context delta on any difference, not just >10%", () => {
    const upstream = { deepseek: { models: { "deepseek-v4-pro": { limit: { context: 1048576, output: 384000 } } } } };
    const entries = [{ provider: "deepseek", model: "deepseek-v4-pro", contextLength: null, current: { contextWindow: 1000000, maxOutput: 384000 } }];
    const { providers } = build(upstream, entries);
    expect(providers.deepseek["deepseek-v4-pro"]).toEqual({ contextWindow: 1048576 });
  });

  it("records the delta even when the registry declares a contextLength", () => {
    // morph-dsv4flash shipped exactly like this: registry 1048576, tables
    // 200000, catalog 1048576 — and stayed published at 200000.
    const upstream = { morph: { models: { "morph-dsv4flash": { limit: { context: 1048576, output: 1048576 } } } } };
    const entries = [{ provider: "morph", model: "morph-dsv4flash", contextLength: 1048576, current: { contextWindow: 200000, maxOutput: 64000 } }];
    const { providers } = build(upstream, entries);
    expect(providers.morph["morph-dsv4flash"].contextWindow).toBe(1048576);
  });

  it("records the context even when it equals the tables (presence = scoped truth)", () => {
    // cloudflare's gpt-oss-120b: gateway lists 128000, tables say 128000.
    // Recording nothing would leave the model open to a cross-gateway
    // consensus of 131072 that is not this gateway's number.
    const upstream = { "cloudflare-workers-ai": { models: { "gpt-oss-120b": { limit: { context: 128000, output: 8192 } } } } };
    const entries = [{ provider: "cloudflare-ai", model: "@cf/openai/gpt-oss-120b", contextLength: null, current: { contextWindow: 128000, maxOutput: 8192 } }];
    const { providers } = build(upstream, entries);
    expect(providers["cloudflare-ai"]["@cf/openai/gpt-oss-120b"].contextWindow).toBe(128000);
  });

  it("keeps the 10% tolerance for output deltas", () => {
    const upstream = { deepseek: { models: { "deepseek-v4-pro": { limit: { context: 1048576, output: 390000 } } } } };
    const entries = [{ provider: "deepseek", model: "deepseek-v4-pro", contextLength: null, current: { contextWindow: 1000000, maxOutput: 384000 } }];
    const { providers } = build(upstream, entries);
    expect(providers.deepseek["deepseek-v4-pro"].maxOutput).toBeUndefined();
  });
});

describe("fase17 model-level detection", () => {
  it("keeps provider-scoped limits strict", () => {
    expect(getCatalogLimits("bs", "claude-haiku-5.5")).toBeNull();
  });

  it("detects a model's window across gateways and version spellings", () => {
    expect(getCatalogModelContext("claude-haiku-5.5")).toEqual({ contextWindow: 1000000, votes: 3 });
    expect(getCatalogModelContext("claude-haiku-5-5")).toEqual({ contextWindow: 1000000, votes: 3 });
    expect(getCatalogModelContext("never-listed")).toBeNull();
  });

  it("applies the detected window to a pattern-resolved model on an unknown provider", () => {
    capabilities.setCatalogSource({
      getModalities: () => null,
      getLimits: () => null,
      getModelContext: (m) => (m === "claude-haiku-5.5" ? { contextWindow: 1000000, votes: 18 } : null),
    });
    expect(capabilities.getCapabilitiesForModel("bs", "claude-haiku-5.5").contextWindow).toBe(1000000);
  });

  it("never overrides an explicit exact entry (Savant stays canonical 4M)", () => {
    capabilities.setCatalogSource({
      getModalities: () => null,
      getLimits: () => null,
      getModelContext: () => ({ contextWindow: 4194304, votes: 3 }),
    });
    expect(capabilities.getCapabilitiesForModel("some-node", "subq-savant-1.4").contextWindow).toBe(4000000);
    expect(capabilities.getCapabilitiesForModel("subq", "subq-savant-1.4").contextWindow).toBe(4000000);
  });

  it("commandcode's blanket 1M yields to the detected per-model window", () => {
    capabilities.setCatalogSource({
      getModalities: () => null,
      getLimits: (p, m) => (p === "commandcode" && m === "moonshotai/Kimi-K2.7-Code" ? { contextWindow: 256000 } : null),
      getModelContext: () => null,
    });
    const caps = capabilities.getCapabilitiesForModel("commandcode", "moonshotai/Kimi-K2.7-Code");
    expect(caps.contextWindow).toBe(256000);
    // The gateway's enforced output cap is not the catalog's to move.
    expect(caps.maxOutput).toBe(200000);
    expect(caps.thinkingFormat).toBe("commandcode");
  });

  it("a provider-scoped limit still beats the model-level detection", () => {
    capabilities.setCatalogSource({
      getModalities: () => null,
      getLimits: (p, m) => (p === "xai" && m === "grok-4.20" ? { contextWindow: 1500000 } : null),
      getModelContext: () => ({ contextWindow: 2000000, votes: 3 }),
    });
    expect(capabilities.getCapabilitiesForModel("xai", "grok-4.20").contextWindow).toBe(1500000);
  });

  it("a lone listing is not evidence: the number stays untouched", () => {
    for (const detected of [2000000, 128000]) {
      capabilities.setCatalogSource({
        getModalities: () => null,
        getLimits: () => null,
        getModelContext: () => ({ contextWindow: detected, votes: 1 }),
      });
      expect(capabilities.getCapabilitiesForModel("xai", "grok-4.20").contextWindow).toBe(256000);
    }

    // With corroboration the detected value applies as-is, even downward:
    // the catalog's agreed number is the model's real window.
    capabilities.setCatalogSource({
      getModalities: () => null,
      getLimits: () => null,
      getModelContext: () => ({ contextWindow: 128000, votes: 5 }),
    });
    expect(capabilities.getCapabilitiesForModel("xai", "grok-4.20").contextWindow).toBe(128000);
  });
});
