// ⚠️ AGENT/DEV: Bump this by +1 EVERY TIME you change the schema below
// (add/remove/alter a table, column, or index in TABLES). It drives the
// pre-change safety backup in migrate.js: when the stored version is lower,
// one lightweight DB backup is taken before applying schema changes. Forgetting
// to bump only skips that backup — it does NOT break the additive auto-sync.
export const SCHEMA_VERSION = 9;

export const PRAGMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA mmap_size = 30000000;
PRAGMA cache_size = -64000;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
`;

// Declarative current schema. Used by syncSchemaFromTables() to
// auto-add missing tables/columns/indexes after versioned migrations.
// For destructive changes (drop/rename/type-change), write a migration file.
export const TABLES = {
  _meta: {
    columns: {
      key: "TEXT PRIMARY KEY",
      value: "TEXT NOT NULL",
    },
  },
  settings: {
    columns: {
      id: "INTEGER PRIMARY KEY CHECK (id = 1)",
      data: "TEXT NOT NULL",
    },
  },
  providerConnections: {
    columns: {
      id: "TEXT PRIMARY KEY",
      provider: "TEXT NOT NULL",
      authType: "TEXT NOT NULL",
      name: "TEXT",
      email: "TEXT",
      priority: "INTEGER",
      isActive: "INTEGER DEFAULT 1",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pc_provider ON providerConnections(provider)",
      "CREATE INDEX IF NOT EXISTS idx_pc_provider_active ON providerConnections(provider, isActive)",
      "CREATE INDEX IF NOT EXISTS idx_pc_priority ON providerConnections(provider, priority)",
    ],
  },
  providerNodes: {
    columns: {
      id: "TEXT PRIMARY KEY",
      type: "TEXT",
      name: "TEXT",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_pn_type ON providerNodes(type)"],
  },
  proxyPools: {
    columns: {
      id: "TEXT PRIMARY KEY",
      isActive: "INTEGER DEFAULT 1",
      testStatus: "TEXT",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pp_active ON proxyPools(isActive)",
      "CREATE INDEX IF NOT EXISTS idx_pp_status ON proxyPools(testStatus)",
    ],
  },
  apiKeys: {
    columns: {
      id: "TEXT PRIMARY KEY",
      key: "TEXT UNIQUE NOT NULL",
      name: "TEXT",
      machineId: "TEXT",
      isActive: "INTEGER DEFAULT 1",
      createdAt: "TEXT NOT NULL",
      // Per-key access control. Additive columns, picked up by
      // syncSchemaFromTables() on boot; existing rows read as unrestricted (0).
      accessRestricted: "INTEGER DEFAULT 0",
      accessAllow: "TEXT",
      // API key sharing (share links). Additive columns, picked up by
      // syncSchemaFromTables() on boot; existing rows read as personal
      // top-level keys (parentKeyId NULL, keyMode 'personal').
      // parentKeyId: child key -> the template key it was issued from.
      // keyMode: 'personal' (usable key, handoff-shareable) | 'share'
      // (template only — not itself usable for requests; its children are).
      // maxChildren: cap on active child keys for a template (NULL = no cap).
      // issuedClientIp: canonical client IP a child key was issued to
      // (one child per IP per template).
      parentKeyId: "TEXT",
      keyMode: "TEXT DEFAULT 'personal'",
      maxChildren: "INTEGER",
      issuedClientIp: "TEXT",
      // Per-key limits & system-prompt injection (Fase 2). All nullable:
      // NULL means "no limit / no injection", so existing rows are unaffected.
      // Child keys inherit these from their parent template at request time.
      // expiresAt: ISO timestamp after which the key stops working.
      limitPerHour: "INTEGER",
      limitPerDay: "INTEGER",
      limitConcurrent: "INTEGER",
      expiresAt: "TEXT",
      injectPreset: "TEXT",
      injectLevel: "TEXT",
      injectPrompt: "TEXT",
      // Private flag (Fase 5): a private key can never be shared — no share
      // link works for it and keys issued from it stop working. Default 0,
      // so existing keys are unaffected until the owner marks them.
      isPrivate: "INTEGER DEFAULT 0",
      // Fase 8: RPM limit (requests per minute, counted at admission) for
      // any key, plus the market package a sold key belongs to. A market
      // child key (packageId set) takes its whole policy from the package,
      // not from its parent template.
      limitRpm: "INTEGER",
      packageId: "TEXT",
      // Fase 11: admission-time activity, recorded for EVERY request a
      // key is admitted for (see keyActivity table) — independent of
      // whether the upstream reported token usage. lastUsedAt is the
      // newest admitted request; requestCount is the lifetime total.
      lastUsedAt: "TEXT",
      requestCount: "INTEGER DEFAULT 0",
      // Fase 27: kuota token pool berbagi di key induk/template — plafon
      // bersama induk + semua penerima. NULL = tanpa batas.
      // tokenQuotaResetAt: pemakaian dihitung sejak reset manual owner.
      tokenQuota: "INTEGER",
      tokenQuotaResetAt: "TEXT",
      // Fase 27: 1 = key pool bersama keluarga berbagi (satu per induk,
      // diterima semua penerima link enroll).
      poolKey: "INTEGER DEFAULT 0",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_ak_key ON apiKeys(key)",
      "CREATE INDEX IF NOT EXISTS idx_ak_parent ON apiKeys(parentKeyId)",
      "CREATE INDEX IF NOT EXISTS idx_ak_package ON apiKeys(packageId)",
    ],
  },
  // Fase 11: one light row per ADMITTED request, keyed by apiKeys.id.
  // Powers honest recipient/activity numbers and the per-hour/per-day
  // limit counters without depending on upstream usage reporting
  // (usageHistory only records requests whose upstream sent token
  // usage). Rows older than the longest window are pruned
  // opportunistically; lifetime totals live on apiKeys.requestCount.
  keyActivity: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      keyId: "TEXT NOT NULL",
      ts: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_ka_key_ts ON keyActivity(keyId, ts)",
      "CREATE INDEX IF NOT EXISTS idx_ka_ts ON keyActivity(ts)",
    ],
  },
  // Fase 27: penerima link berbagi (per IP/orang) — semua menerima key
  // pool yang sama; tabel ini hanya pelacakan siapa sudah ambil.
  shareRecipients: {
    columns: {
      id: "TEXT PRIMARY KEY",
      parentKeyId: "TEXT NOT NULL",
      name: "TEXT",
      ip: "TEXT",
      createdAt: "TEXT NOT NULL",
      lastSeenAt: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_sr_parent ON shareRecipients(parentKeyId)",
      "CREATE INDEX IF NOT EXISTS idx_sr_parent_ip ON shareRecipients(parentKeyId, ip)",
    ],
  },
  shareLinks: {
    columns: {
      id: "TEXT PRIMARY KEY",
      apiKeyId: "TEXT NOT NULL",
      // The token is the bearer secret of the link. tokenHash (SHA-256) is
      // what public lookups use; the raw token is also stored so the owner
      // console can re-display the stable link — the same plaintext posture
      // this DB already uses for API keys themselves (local self-hosted DB).
      token: "TEXT UNIQUE NOT NULL",
      tokenHash: "TEXT UNIQUE NOT NULL",
      kind: "TEXT NOT NULL", // 'handoff' | 'enroll'
      isActive: "INTEGER DEFAULT 1",
      expiresAt: "TEXT",
      lastViewedAt: "TEXT",
      createdAt: "TEXT NOT NULL",
      // Fase 6: short owner note shown on the public share page.
      note: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_sl_key ON shareLinks(apiKeyId)",
      "CREATE INDEX IF NOT EXISTS idx_sl_hash ON shareLinks(tokenHash)",
    ],
  },
  // Fase 4: IP control for share enrollment + child-key usage.
  // kind 'ban' blocks enrollment and child-key requests from the IP;
  // kind 'allow' — when at least one allow row exists, only listed IPs
  // may enroll new child keys.
  shareIpRules: {
    columns: {
      id: "TEXT PRIMARY KEY",
      ip: "TEXT NOT NULL",
      kind: "TEXT NOT NULL", // 'ban' | 'allow'
      note: "TEXT",
      createdAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_sip_ip ON shareIpRules(ip)",
      "CREATE INDEX IF NOT EXISTS idx_sip_kind ON shareIpRules(kind)",
    ],
  },
  // Fase 4: per-model system-prompt rules. pattern matches the requested
  // or resolved model string (exact, or glob with '*').
  modelPromptRules: {
    columns: {
      id: "TEXT PRIMARY KEY",
      pattern: "TEXT NOT NULL",
      prompt: "TEXT NOT NULL",
      isActive: "INTEGER DEFAULT 1",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT",
      alias: "TEXT", // Fase 13: optional alias name routing to this rule's target model
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_mpr_active ON modelPromptRules(isActive)",
    ],
  },
  // Fase 8: market packages — quota bundles the owner sells MANUALLY from
  // the dashboard (no public storefront, no payment flow). Each package
  // hangs off one non-private template key (parentKeyId); issuing a sale
  // creates a child key under that template with packageId set, and the
  // package's quota (rpm / per-day requests / per-day tokens / model list
  // / expiry from activeDays) becomes that child's policy.
  marketPackages: {
    columns: {
      id: "TEXT PRIMARY KEY",
      name: "TEXT NOT NULL",
      // Price is a display label only — payment happens outside the system.
      priceAmount: "REAL",
      priceCurrency: "TEXT",
      parentKeyId: "TEXT NOT NULL",
      rpm: "INTEGER",
      perDay: "INTEGER",
      perDayTokens: "INTEGER",
      activeDays: "INTEGER",
      allowedModels: "TEXT", // JSON array of model/combo names; empty = all
      stock: "INTEGER", // max active buyer keys; NULL = unlimited
      isActive: "INTEGER DEFAULT 1",
      isPaused: "INTEGER DEFAULT 0", // paused = every buyer key is held
      // Fase 9: package config — a note for the buyer, a system prompt
      // injected into every buyer key's chats, and ownsKey marking a
      // package whose parent key was created for it alone ("Paket: …").
      buyerNote: "TEXT",
      prompt: "TEXT",
      ownsKey: "INTEGER DEFAULT 0",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_mp_parent ON marketPackages(parentKeyId)",
      "CREATE INDEX IF NOT EXISTS idx_mp_active ON marketPackages(isActive)",
    ],
  },
  combos: {
    columns: {
      id: "TEXT PRIMARY KEY",
      name: "TEXT UNIQUE NOT NULL",
      kind: "TEXT",
      models: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_combo_name ON combos(name)"],
  },
  kv: {
    columns: {
      scope: "TEXT NOT NULL",
      key: "TEXT NOT NULL",
      value: "TEXT NOT NULL",
    },
    primaryKey: "PRIMARY KEY (scope, key)",
    indexes: ["CREATE INDEX IF NOT EXISTS idx_kv_scope ON kv(scope)"],
  },
  usageHistory: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      timestamp: "TEXT NOT NULL",
      provider: "TEXT",
      model: "TEXT",
      connectionId: "TEXT",
      apiKey: "TEXT",
      endpoint: "TEXT",
      promptTokens: "INTEGER DEFAULT 0",
      completionTokens: "INTEGER DEFAULT 0",
      cost: "REAL DEFAULT 0",
      status: "TEXT",
      tokens: "TEXT",
      meta: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_uh_ts ON usageHistory(timestamp DESC)",
      "CREATE INDEX IF NOT EXISTS idx_uh_provider ON usageHistory(provider)",
      "CREATE INDEX IF NOT EXISTS idx_uh_model ON usageHistory(model)",
      "CREATE INDEX IF NOT EXISTS idx_uh_conn ON usageHistory(connectionId)",
    ],
  },
  usageDaily: {
    columns: {
      dateKey: "TEXT PRIMARY KEY",
      data: "TEXT NOT NULL",
    },
  },
  requestDetails: {
    columns: {
      id: "TEXT PRIMARY KEY",
      timestamp: "TEXT NOT NULL",
      provider: "TEXT",
      model: "TEXT",
      connectionId: "TEXT",
      status: "TEXT",
      data: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_rd_ts ON requestDetails(timestamp DESC)",
      "CREATE INDEX IF NOT EXISTS idx_rd_provider ON requestDetails(provider)",
      "CREATE INDEX IF NOT EXISTS idx_rd_model ON requestDetails(model)",
      "CREATE INDEX IF NOT EXISTS idx_rd_conn ON requestDetails(connectionId)",
    ],
  },
};

export function buildCreateTableSql(name, def) {
  const cols = Object.entries(def.columns).map(([k, v]) => `${k} ${v}`);
  if (def.primaryKey) cols.push(def.primaryKey);
  return `CREATE TABLE IF NOT EXISTS ${name} (${cols.join(", ")})`;
}
