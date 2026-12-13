// API key sharing: shareLinks table + parent/template columns on apiKeys.
// Written defensively (checks before altering) because the additive
// syncSchemaFromTables() pass may already have applied the same changes —
// both paths must converge to the same schema without errors.
export default {
  version: 2,
  name: "share-links",
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS shareLinks (
        id TEXT PRIMARY KEY,
        apiKeyId TEXT NOT NULL,
        token TEXT UNIQUE NOT NULL,
        tokenHash TEXT UNIQUE NOT NULL,
        kind TEXT NOT NULL,
        isActive INTEGER DEFAULT 1,
        expiresAt TEXT,
        lastViewedAt TEXT,
        createdAt TEXT NOT NULL
      )
    `);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_sl_key ON shareLinks(apiKeyId)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_sl_hash ON shareLinks(tokenHash)`);

    const existing = new Set(
      db.all(`PRAGMA table_info(apiKeys)`).map((r) => r.name)
    );
    const additions = [
      ["parentKeyId", "TEXT"],
      ["keyMode", "TEXT DEFAULT 'personal'"],
      ["maxChildren", "INTEGER"],
      ["issuedClientIp", "TEXT"],
    ];
    for (const [col, def] of additions) {
      if (!existing.has(col)) {
        db.exec(`ALTER TABLE apiKeys ADD COLUMN ${col} ${def}`);
      }
    }
    db.exec(`CREATE INDEX IF NOT EXISTS idx_ak_parent ON apiKeys(parentKeyId)`);
  },
};
