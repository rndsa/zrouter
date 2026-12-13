// Fase 5: per-key private flag. A private key cannot be shared at all:
// share links refuse to resolve, new links cannot be created, and child
// keys issued from it are denied at request time. Default 0 — existing
// keys keep today's behaviour until the owner marks them private.
// Defensive like 003: syncSchemaFromTables() may already have added the
// column from TABLES — both paths converge without errors.
export default {
  version: 5,
  name: "key-private",
  up(db) {
    const existing = new Set(
      db.all(`PRAGMA table_info(apiKeys)`).map((r) => r.name)
    );
    if (!existing.has("isPrivate")) {
      db.exec(`ALTER TABLE apiKeys ADD COLUMN isPrivate INTEGER DEFAULT 0`);
    }
  },
};
