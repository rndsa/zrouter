// Fase 15: SubQ became a built-in provider (registry id "subq"). Installs
// that added SubQ by hand as an openai-compatible node (prefix "subq",
// baseUrl https://api.subq.ai/v1) would otherwise end up with TWO SubQ
// entries and broken routing: the built-in id is a reserved prefix, so
// "subq/..." model strings stop resolving to the node the moment the
// registry entry exists. This migration adopts the legacy node into the
// built-in provider exactly once:
//   - its connections keep their rows (ids, API keys, names, priority,
//     cooldown/model-lock state) — only the provider pointer changes
//     from the node uuid to "subq";
//   - usage history, request details and the daily aggregates follow, so
//     the Usage pages keep showing the same history under SubQ;
//   - the node's custom-model rows are re-keyed to "subq" (the owner's
//     own rows, Savant and Snap alike — data is preserved 1:1);
//   - the node row itself is removed: the built-in replaces it, leaving
//     exactly one SubQ in the providers list.
// Idempotent: with no matching legacy node there is nothing to do, and a
// second run finds no node. Fresh installs never had the node.
const COUNT_FIELDS = ["requests", "promptTokens", "completionTokens", "cachedTokens", "cost"];

function mergeCounts(into, from) {
  const out = { ...into };
  for (const f of COUNT_FIELDS) {
    out[f] = (Number(out[f]) || 0) + (Number(from[f]) || 0);
  }
  return out;
}

export default {
  version: 11,
  name: "subq-builtin",
  up(db) {
    const nodes = db.all(`SELECT id, data FROM providerNodes WHERE type = 'openai-compatible'`);
    for (const node of nodes) {
      let data = {};
      try { data = JSON.parse(node.data || "{}"); } catch { continue; }
      if (data.prefix !== "subq") continue;
      const base = String(data.baseUrl || "").replace(/\/+$/, "");
      if (base !== "https://api.subq.ai/v1") continue;

      const nodeId = node.id;
      db.run(`UPDATE providerConnections SET provider = 'subq' WHERE provider = ?`, [nodeId]);
      db.run(`UPDATE usageHistory SET provider = 'subq' WHERE provider = ?`, [nodeId]);
      db.run(`UPDATE requestDetails SET provider = 'subq' WHERE provider = ?`, [nodeId]);

      // Daily aggregates are JSON blobs whose byProvider map is keyed by
      // provider id — rename (or merge) the legacy node's bucket.
      for (const row of db.all(`SELECT dateKey, data FROM usageDaily`)) {
        let daily;
        try { daily = JSON.parse(row.data || "{}"); } catch { continue; }
        const byProvider = daily?.byProvider;
        if (!byProvider || !byProvider[nodeId]) continue;
        byProvider.subq = byProvider.subq
          ? mergeCounts(byProvider.subq, byProvider[nodeId])
          : byProvider[nodeId];
        delete byProvider[nodeId];
        db.run(`UPDATE usageDaily SET data = ? WHERE dateKey = ?`, [JSON.stringify(daily), row.dateKey]);
      }

      // Custom models registered on the node: key is "<provider>|<model>|<kind>".
      for (const row of db.all(`SELECT key, value FROM kv WHERE scope = 'customModels'`)) {
        if (!row.key.startsWith(`${nodeId}|`)) continue;
        let value = {};
        try { value = JSON.parse(row.value || "{}"); } catch { /* keep raw below */ }
        if (value && value.providerAlias === nodeId) value.providerAlias = "subq";
        db.run(`DELETE FROM kv WHERE scope = 'customModels' AND key = ?`, [row.key]);
        db.run(
          `INSERT OR REPLACE INTO kv(scope, key, value) VALUES('customModels', ?, ?)`,
          [`subq${row.key.slice(nodeId.length)}`, value && Object.keys(value).length ? JSON.stringify(value) : row.value]
        );
      }

      db.run(`DELETE FROM providerNodes WHERE id = ?`, [nodeId]);
    }
  },
};
