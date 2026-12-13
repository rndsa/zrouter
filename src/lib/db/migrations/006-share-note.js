// Fase 6: owner note on share links — a short custom message from the
// key owner, shown on the public share page. Nullable; existing links
// have no note. Defensive like 005 (column may already exist via TABLES
// sync — both paths converge).
export default {
  version: 6,
  name: "share-note",
  up(db) {
    const existing = new Set(
      db.all(`PRAGMA table_info(shareLinks)`).map((r) => r.name)
    );
    if (!existing.has("note")) {
      db.exec(`ALTER TABLE shareLinks ADD COLUMN note TEXT`);
    }
  },
};
