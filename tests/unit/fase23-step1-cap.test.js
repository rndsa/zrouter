import { describe, expect, it, afterEach } from "vitest";
import { getCapabilitiesForModel, setCatalogSource } from "../../open-sse/providers/capabilities.js";
import { build } from "../../src/lib/modelCatalog/sync.js";

// Fase 23 — a step-1 provider entry may narrow the window its gateway
// declares, but never publish one larger than the gateway's own scoped
// limit; and build() must record scoped limits for models a registry
// provider only exposes live (absent from the registry snapshot), or the
// resolver has no gateway number to cap against.

describe("step-1 entries are capped by the gateway-scoped limit", () => {
  afterEach(() => setCatalogSource(null));

  function install(limitsByKey) {
    setCatalogSource({
      getModalities: () => null,
      getLimits: (provider, model) => limitsByKey[`${provider}:${model}`] || null,
      getModelContext: () => null,
    });
  }

  it("lowers an entry that out-publishes its gateway (opencode deepseek free lane)", () => {
    install({ "opencode:deepseek-v4.1-flash-free": { contextWindow: 200000, maxOutput: 32000 } });
    const caps = getCapabilitiesForModel("opencode", "deepseek-v4.1-flash-free");
    expect(caps.contextWindow).toBe(200000);
    expect(caps.maxOutput).toBe(32000);
    // The entry's own fields survive — only the limits were capped.
    expect(caps.thinkingFormat).toBe("deepseek");
    expect(caps.vision).toBe(true);
  });

  it("never raises an entry: a declared window below the scoped one stays (SubQ)", () => {
    install({ "subq:subq-savant-1.4": { contextWindow: 4194304, maxOutput: 4194304 } });
    const caps = getCapabilitiesForModel("subq", "subq-savant-1.4");
    expect(caps.contextWindow).toBe(4000000);
  });

  it("leaves an entry untouched when the gateway lists no scoped limit", () => {
    install({});
    const caps = getCapabilitiesForModel("opencode", "deepseek-v4.1-flash-free");
    expect(caps.contextWindow).toBe(330000);
    expect(caps.maxOutput).toBe(128000);
  });
});

describe("build() records scoped limits for live-only models of registry providers", () => {
  const catalog = {
    opencode: {
      models: {
        "muse-spark-1.2-contributor-free": { limit: { context: 1048576, output: 131072 }, modalities: { input: ["text", "image"] } },
        "deepseek-v4.1-flash-free": { limit: { context: 200000, output: 32000 }, modalities: { input: ["text", "image"] } },
      },
    },
  };
  const entries = [
    {
      provider: "opencode",
      model: "muse-spark-1.2-contributor-free",
      contextLength: undefined,
      current: { contextWindow: 1048576, maxOutput: 131072 },
    },
  ];

  it("files the unlisted model's gateway numbers under the local provider id", () => {
    const { providers } = build(catalog, entries);
    expect(providers.opencode["deepseek-v4.1-flash-free"]).toEqual({ contextWindow: 200000, maxOutput: 32000 });
  });

  it("still records the snapshot model's own delta through the entries loop", () => {
    const { providers } = build(catalog, entries);
    expect(providers.opencode["muse-spark-1.2-contributor-free"]?.contextWindow).toBe(1048576);
  });
});
