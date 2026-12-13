// Fase 11: admission-time key activity. Every request admitted under an
// API key is recorded (keyActivity row + apiKeys.lastUsedAt/requestCount)
// at the moment it passes the key gates — independent of upstream token
// usage reporting, which is what made recipient/activity numbers read 0
// for providers that never report usage (the Fase 2 caveat). Defensive
// like 008 (columns/table may already exist via TABLES sync).
export default {
  version: 9,
  name: "key-activity",
  up(db) {
    const cols = new Set(
      db.all(`PRAGMA table_info(apiKeys)`).map((r) => r.name)
    );
    if (!cols.has("lastUsedAt")) {
      db.exec(`ALTER TABLE apiKeys ADD COLUMN lastUsedAt TEXT`);
    }
    if (!cols.has("requestCount")) {
      db.exec(`ALTER TABLE apiKeys ADD COLUMN requestCount INTEGER DEFAULT 0`);
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS keyActivity (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        keyId TEXT NOT NULL,
        ts TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ka_key_ts ON keyActivity(keyId, ts);
      CREATE INDEX IF NOT EXISTS idx_ka_ts ON keyActivity(ts);
    `);
  },
};
