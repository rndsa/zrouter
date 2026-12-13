// Fase 9: package config — buyer note, per-package system prompt, and a
// flag marking packages that own a dedicated parent key (created with the
// package, named "Paket: <name>") instead of borrowing a user key.
// Defensive like 007 (columns may already exist via TABLES sync).
export default {
  version: 8,
  name: "market-package-config",
  up(db) {
    const cols = new Set(
      db.all(`PRAGMA table_info(marketPackages)`).map((r) => r.name)
    );
    if (!cols.has("buyerNote")) {
      db.exec(`ALTER TABLE marketPackages ADD COLUMN buyerNote TEXT`);
    }
    if (!cols.has("prompt")) {
      db.exec(`ALTER TABLE marketPackages ADD COLUMN prompt TEXT`);
    }
    if (!cols.has("ownsKey")) {
      db.exec(`ALTER TABLE marketPackages ADD COLUMN ownsKey INTEGER DEFAULT 0`);
    }
  },
};
