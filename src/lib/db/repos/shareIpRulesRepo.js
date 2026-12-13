import { v4 as uuidv4 } from "uuid";
import { getAdapter } from "../driver.js";

// Fase 4 — IP control for API sharing ("API Berbagi").
// Two rule kinds, stored as server settings in their own table:
//   - "ban":   the IP may not enroll, and child keys may not be used from it.
//   - "allow": when at least one allow rule exists, ONLY listed IPs may
//              enroll new child keys (existing keys keep working).
// Matching is exact-IP after normalization (IPv6-mapped IPv4 unwrapped,
// case/whitespace trimmed). CIDR ranges are intentionally not supported —
// the lists are meant to be managed by hand from the dashboard.

export function normalizeIp(ip) {
  let v = String(ip || "").trim().toLowerCase();
  if (v.startsWith("::ffff:")) v = v.slice("::ffff:".length);
  return v;
}

export function isValidIp(value) {
  const v = normalizeIp(value);
  if (!v) return false;
  // IPv4
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) {
    return v.split(".").every((part) => Number(part) >= 0 && Number(part) <= 255);
  }
  // Loose IPv6 (hex groups + colons, optional zone-free)
  if (/^[0-9a-f:]+$/.test(v) && v.includes(":")) return v.length <= 45;
  return false;
}

function rowToRule(row) {
  if (!row) return null;
  return {
    id: row.id,
    ip: row.ip,
    kind: row.kind === "allow" ? "allow" : "ban",
    note: row.note || "",
    createdAt: row.createdAt,
  };
}

export async function listShareIpRules() {
  const db = await getAdapter();
  const rows = db.all(`SELECT * FROM shareIpRules ORDER BY createdAt DESC`);
  return rows.map(rowToRule);
}

export async function addShareIpRule({ ip, kind, note }) {
  const db = await getAdapter();
  const rule = {
    id: uuidv4(),
    ip: normalizeIp(ip),
    kind: kind === "allow" ? "allow" : "ban",
    note: (note || "").toString().slice(0, 120),
    createdAt: new Date().toISOString(),
  };
  db.run(`INSERT INTO shareIpRules(id, ip, kind, note, createdAt) VALUES(?, ?, ?, ?, ?)`, [
    rule.id,
    rule.ip,
    rule.kind,
    rule.note,
    rule.createdAt,
  ]);
  return rule;
}

export async function deleteShareIpRule(id) {
  const db = await getAdapter();
  const res = db.run(`DELETE FROM shareIpRules WHERE id = ?`, [id]);
  return (res?.changes ?? 0) > 0;
}

// Policy snapshot for enforcement points. Returns normalized Sets.
export async function getShareIpPolicy() {
  const rules = await listShareIpRules();
  const banned = new Set();
  const allowed = new Set();
  for (const r of rules) {
    if (r.kind === "ban") banned.add(r.ip);
    else allowed.add(r.ip);
  }
  return { banned, allowed };
}

// Enrollment gate: banned always loses; a non-empty allowlist means
// "listed IPs only". Returns { ok: true } or { ok: false, code }.
export function checkEnrollIp(policy, clientIp) {
  const ip = normalizeIp(clientIp);
  if (!ip || ip === "unknown") {
    // No trustworthy IP (bare dev server etc.): the allowlist cannot be
    // enforced, but a ban cannot match either — allow, like Fase 1 did.
    return { ok: true };
  }
  if (policy.banned.has(ip)) return { ok: false, code: "ip_banned" };
  if (policy.allowed.size > 0 && !policy.allowed.has(ip)) {
    return { ok: false, code: "ip_not_allowed" };
  }
  return { ok: true };
}

// Usage gate for child keys: only the ban list applies at request time.
export function isIpBanned(policy, clientIp) {
  const ip = normalizeIp(clientIp);
  if (!ip || ip === "unknown") return false;
  return policy.banned.has(ip);
}
