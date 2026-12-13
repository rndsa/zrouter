// SubQ (api.subq.ai) — OpenAI-compatible gateway serving the Savant models.
// Fase 15: promoted from a hand-made openai-compatible node to a built-in
// provider so fresh installs see it in the catalog directly. The Savant
// models carry a native 4M context window (see capabilities.js — the
// provider-specific entries there short-circuit the models.dev overlay).
// Snap models are NOT chat models (SubQ's Decisions API — they reject
// chat completions) and are deliberately not listed here; nonChatModels
// below additionally keeps legacy custom rows for them (kept in the DB
// by migration 011) out of every chat model list (Fase 16).
export default {
  id: "subq",
  priority: 115,
  alias: "subq",
  uiAlias: "subq",
  display: {
    name: "SubQ",
    icon: "bolt",
    color: "#DC2626",
    textIcon: "SQ",
    website: "https://subq.ai",
    notice: {
      apiKeyUrl: "https://subq.ai",
    },
  },
  category: "apikey",
  transport: {
    baseUrl: "https://api.subq.ai/v1/chat/completions",
    validateUrl: "https://api.subq.ai/v1/models",
  },
  models: [
    { id: "subq-savant-1.4", name: "SubQ Savant 1.4" },
    { id: "subq-savant-latest", name: "SubQ Savant Latest" },
  ],
  // Model ids that exist on this provider but must never be published as
  // chat models (glob patterns, matched case-insensitively). Snap is
  // SubQ's decision-model line (Decisions API), not chat.
  nonChatModels: ["subq-snap-*"],
};
