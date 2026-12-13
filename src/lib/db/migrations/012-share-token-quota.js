// Fase 27: kuota token berbagi (pool). tokenQuota = plafon token bersama
// untuk satu keluarga berbagi (key induk/template + semua penerima),
// NULL/kosong = tanpa batas (perilaku lama). tokenQuotaResetAt = titik
// reset manual owner; pemakaian dihitung sejak titik itu (NULL = sejak
// awal). Defensive seperti 009 (kolom bisa sudah ada via TABLES sync).
export default {
  version: 12,
  name: "share-token-quota",
  up(db) {
    const cols = new Set(
      db.all(`PRAGMA table_info(apiKeys)`).map((r) => r.name)
    );
    if (!cols.has("tokenQuota")) {
      db.exec(`ALTER TABLE apiKeys ADD COLUMN tokenQuota INTEGER`);
    }
    if (!cols.has("tokenQuotaResetAt")) {
      db.exec(`ALTER TABLE apiKeys ADD COLUMN tokenQuotaResetAt TEXT`);
    }
    // Koreksi ren: penerima menerima SATU key pool bersama, bukan child
    // unik per orang. poolKey menandai child khusus itu (satu per induk).
    if (!cols.has("poolKey")) {
      db.exec(`ALTER TABLE apiKeys ADD COLUMN poolKey INTEGER DEFAULT 0`);
    }
    // Pelacakan penerima per IP/orang tanpa membedakan key-nya.
    db.exec(`
      CREATE TABLE IF NOT EXISTS shareRecipients (
        id TEXT PRIMARY KEY,
        parentKeyId TEXT NOT NULL,
        name TEXT,
        ip TEXT,
        createdAt TEXT NOT NULL,
        lastSeenAt TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_sr_parent ON shareRecipients(parentKeyId);
      CREATE INDEX IF NOT EXISTS idx_sr_parent_ip ON shareRecipients(parentKeyId, ip);
    `);
  },
};
