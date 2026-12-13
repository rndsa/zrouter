// Fase 13: prompt alias. A system-prompt rule may publish an ALIAS name:
// calling the alias routes to the rule's target model with ONLY that
// rule's prompt attached, while the target's own name stays clean (its
// own per-model rules do not apply to alias calls). One nullable column;
// uniqueness is enforced by a partial unique index (SQLite treats NULLs
// as distinct, the WHERE clause also ignores empty strings).
export default {
  version: 10,
  name: "prompt-alias",
  up(db) {
    const cols = new Set(
      db.all(`PRAGMA table_info(modelPromptRules)`).map((r) => r.name)
    );
    if (!cols.has("alias")) {
      db.exec(`ALTER TABLE modelPromptRules ADD COLUMN alias TEXT`);
    }
    db.exec(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_mpr_alias ON modelPromptRules(alias) WHERE alias IS NOT NULL AND alias <> ''`
    );
  },
};
