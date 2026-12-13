// Fase 8: market packages + per-key RPM limit + package link on sold keys.
// Defensive like 005/006 (columns/tables may already exist via TABLES
// sync — both paths converge).
export default {
  version: 7,
  name: "market",
  up(db) {
    const keyCols = new Set(
      db.all(`PRAGMA table_info(apiKeys)`).map((r) => r.name)
    );
    if (!keyCols.has("limitRpm")) {
      db.exec(`ALTER TABLE apiKeys ADD COLUMN limitRpm INTEGER`);
    }
    if (!keyCols.has("packageId")) {
      db.exec(`ALTER TABLE apiKeys ADD COLUMN packageId TEXT`);
    }
    db.exec(
      `CREATE TABLE IF NOT EXISTS marketPackages (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        priceAmount REAL,
        priceCurrency TEXT,
        parentKeyId TEXT NOT NULL,
        rpm INTEGER,
        perDay INTEGER,
        perDayTokens INTEGER,
        activeDays INTEGER,
        allowedModels TEXT,
        stock INTEGER,
        isActive INTEGER DEFAULT 1,
        isPaused INTEGER DEFAULT 0,
        createdAt TEXT NOT NULL,
        updatedAt TEXT
      )`
    );
    db.exec(`CREATE INDEX IF NOT EXISTS idx_mp_parent ON marketPackages(parentKeyId)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_mp_active ON marketPackages(isActive)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_ak_package ON apiKeys(packageId)`);
  },
};
