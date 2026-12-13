// Fase 4: share IP control (ban/allow lists) + per-model system-prompt
// rules. New tables only; syncSchemaFromTables() would also create them
// from TABLES — both paths converge (IF NOT EXISTS everywhere).
export default {
  version: 4,
  name: "share-ip-and-model-prompts",
  up(db) {
    db.exec(
      `CREATE TABLE IF NOT EXISTS shareIpRules (
        id TEXT PRIMARY KEY,
        ip TEXT NOT NULL,
        kind TEXT NOT NULL,
        note TEXT,
        createdAt TEXT NOT NULL
      )`
    );
    db.exec(`CREATE INDEX IF NOT EXISTS idx_sip_ip ON shareIpRules(ip)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_sip_kind ON shareIpRules(kind)`);
    db.exec(
      `CREATE TABLE IF NOT EXISTS modelPromptRules (
        id TEXT PRIMARY KEY,
        pattern TEXT NOT NULL,
        prompt TEXT NOT NULL,
        isActive INTEGER DEFAULT 1,
        createdAt TEXT NOT NULL,
        updatedAt TEXT
      )`
    );
    db.exec(`CREATE INDEX IF NOT EXISTS idx_mpr_active ON modelPromptRules(isActive)`);
  },
};
