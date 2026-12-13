import { v4 as uuidv4 } from "uuid";
import { getAdapter } from "../driver.js";

// Storage for API-key share links. A link is a bearer URL: whoever holds it
// can open the public share page for one API key. Two kinds:
//   - "handoff": the page shows the key itself (for personal keys).
//   - "enroll":  the page issues a fresh child key per recipient
//                (for share-template keys).
// One active link per key at a time ("stable link"); regenerating revokes
// the old row and mints a new token, so the old URL dies immediately.

function rowToLink(row) {
  if (!row) return null;
  return {
    id: row.id,
    apiKeyId: row.apiKeyId,
    token: row.token,
    tokenHash: row.tokenHash,
    kind: row.kind === "enroll" ? "enroll" : "handoff",
    isActive: row.isActive === 1 || row.isActive === true,
    expiresAt: row.expiresAt || null,
    lastViewedAt: row.lastViewedAt || null,
    createdAt: row.createdAt,
    note: row.note || null,
  };
}

export async function createShareLink({ apiKeyId, token, tokenHash, kind, expiresAt, note }) {
  const db = await getAdapter();
  const link = {
    id: uuidv4(),
    apiKeyId,
    token,
    tokenHash,
    kind: kind === "enroll" ? "enroll" : "handoff",
    isActive: true,
    expiresAt: expiresAt || null,
    lastViewedAt: null,
    createdAt: new Date().toISOString(),
    note: note || null,
  };
  db.run(
    `INSERT INTO shareLinks(id, apiKeyId, token, tokenHash, kind, isActive, expiresAt, lastViewedAt, createdAt, note) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [link.id, link.apiKeyId, link.token, link.tokenHash, link.kind, 1, link.expiresAt, null, link.createdAt, link.note]
  );
  return link;
}

// Fase 6: edit the owner note on an existing link (null clears it).
export async function updateShareLinkNote(id, note) {
  const db = await getAdapter();
  const res = db.run(`UPDATE shareLinks SET note = ? WHERE id = ?`, [
    note || null,
    id,
  ]);
  return (res?.changes ?? 0) > 0;
}

export async function getShareLinkByHash(tokenHash) {
  if (!tokenHash) return null;
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM shareLinks WHERE tokenHash = ?`, [tokenHash]);
  return rowToLink(row);
}

export async function getActiveShareLinkForKey(apiKeyId) {
  const db = await getAdapter();
  const row = db.get(
    `SELECT * FROM shareLinks WHERE apiKeyId = ? AND isActive = 1 ORDER BY createdAt DESC LIMIT 1`,
    [apiKeyId]
  );
  return rowToLink(row);
}

export async function listShareLinksForKey(apiKeyId) {
  const db = await getAdapter();
  const rows = db.all(
    `SELECT * FROM shareLinks WHERE apiKeyId = ? ORDER BY createdAt DESC`,
    [apiKeyId]
  );
  return rows.map(rowToLink);
}

export async function revokeShareLink(id) {
  const db = await getAdapter();
  const res = db.run(`UPDATE shareLinks SET isActive = 0 WHERE id = ? AND isActive = 1`, [id]);
  return (res?.changes ?? 0) > 0;
}

export async function revokeShareLinksForKey(apiKeyId) {
  const db = await getAdapter();
  const res = db.run(`UPDATE shareLinks SET isActive = 0 WHERE apiKeyId = ? AND isActive = 1`, [apiKeyId]);
  return res?.changes ?? 0;
}

// Fase 4 (API Berbagi tab): every link in the system, newest first.
export async function listAllShareLinks() {
  const db = await getAdapter();
  const rows = db.all(`SELECT * FROM shareLinks ORDER BY createdAt DESC`);
  return rows.map(rowToLink);
}

// Fase 4: edit an existing link's expiry without rotating its token.
// expiresAt null clears the expiry (link never expires).
export async function updateShareLinkExpiry(id, expiresAt) {
  const db = await getAdapter();
  const res = db.run(`UPDATE shareLinks SET expiresAt = ? WHERE id = ?`, [
    expiresAt || null,
    id,
  ]);
  return (res?.changes ?? 0) > 0;
}

export async function touchShareLink(id) {
  const db = await getAdapter();
  db.run(`UPDATE shareLinks SET lastViewedAt = ? WHERE id = ?`, [new Date().toISOString(), id]);
}
