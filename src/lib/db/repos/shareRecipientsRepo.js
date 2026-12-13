import { v4 as uuidv4 } from "uuid";
import { getAdapter } from "../driver.js";

// Fase 27: pelacakan penerima link berbagi. Semua penerima menerima key
// pool yang SAMA (koreksi ren) — tabel ini hanya mencatat siapa (nama/IP)
// sudah mengambil key pool dan kapan terakhir terlihat mengambilnya.
// Pemakaian token per orang memang tidak bisa dibedakan lagi karena
// key-nya satu; yang nyata adalah sisa pool bersama.

function rowToRecipient(row) {
  if (!row) return null;
  return {
    id: row.id,
    parentKeyId: row.parentKeyId,
    name: row.name || "",
    ip: row.ip || null,
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt || null,
  };
}

export async function listShareRecipients(parentKeyId = null) {
  const db = await getAdapter();
  const rows = parentKeyId
    ? db.all(`SELECT * FROM shareRecipients WHERE parentKeyId = ? ORDER BY createdAt ASC`, [parentKeyId])
    : db.all(`SELECT * FROM shareRecipients ORDER BY createdAt ASC`);
  return rows.map(rowToRecipient);
}

export async function findRecipientByParentAndIp(parentKeyId, ip) {
  const db = await getAdapter();
  const row = db.get(
    `SELECT * FROM shareRecipients WHERE parentKeyId = ? AND ip = ? ORDER BY createdAt ASC LIMIT 1`,
    [parentKeyId, ip]
  );
  return rowToRecipient(row);
}

export async function countShareRecipients(parentKeyId) {
  const db = await getAdapter();
  const row = db.get(`SELECT COUNT(*) AS c FROM shareRecipients WHERE parentKeyId = ?`, [parentKeyId]);
  return row?.c ?? 0;
}

// Catat/segarkan penerima: IP yang sama = orang yang sama, nama terbaru
// menang, lastSeenAt diperbarui. Mengembalikan { recipient, isNew }.
export async function upsertShareRecipient({ parentKeyId, name, ip }) {
  const db = await getAdapter();
  const now = new Date().toISOString();
  const existing = await findRecipientByParentAndIp(parentKeyId, ip);
  if (existing) {
    db.run(`UPDATE shareRecipients SET name = ?, lastSeenAt = ? WHERE id = ?`, [
      name || existing.name,
      now,
      existing.id,
    ]);
    return { recipient: { ...existing, name: name || existing.name, lastSeenAt: now }, isNew: false };
  }
  const recipient = { id: uuidv4(), parentKeyId, name: name || "", ip, createdAt: now, lastSeenAt: now };
  db.run(
    `INSERT INTO shareRecipients(id, parentKeyId, name, ip, createdAt, lastSeenAt) VALUES(?, ?, ?, ?, ?, ?)`,
    [recipient.id, recipient.parentKeyId, recipient.name, recipient.ip, recipient.createdAt, recipient.lastSeenAt]
  );
  return { recipient, isNew: true };
}
