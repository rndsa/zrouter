// Per-key limits (hour/day/concurrency/expiry) + system-prompt injection
// columns on apiKeys, plus a counting index on usageHistory.
// Defensive like 002: syncSchemaFromTables() may already have added the
// columns — both paths must converge without errors.
export default {
  version: 3,
  name: "key-limits",
  up(db) {
    const existing = new Set(
      db.all(`PRAGMA table_info(apiKeys)`).map((r) => r.name)
    );
    const additions = [
      ["limitPerHour", "INTEGER"],
      ["limitPerDay", "INTEGER"],
      ["limitConcurrent", "INTEGER"],
      ["expiresAt", "TEXT"],
      ["injectPreset", "TEXT"],
      ["injectLevel", "TEXT"],
      ["injectPrompt", "TEXT"],
    ];
    for (const [col, def] of additions) {
      if (!existing.has(col)) {
        db.exec(`ALTER TABLE apiKeys ADD COLUMN ${col} ${def}`);
      }
    }
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_uh_apikey_ts ON usageHistory(apiKey, timestamp)`
    );
  },
};
