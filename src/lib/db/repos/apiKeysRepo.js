import { v4 as uuidv4 } from "uuid";
import { getAdapter } from "../driver.js";
import { keyAccessFromColumns, keyAccessToColumns } from "@/shared/utils/keyAccess.js";
import { KEY_ACCESS_UNRESTRICTED } from "@/shared/constants/keyAccess.js";

function rowToKey(row) {
  if (!row) return null;
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    machineId: row.machineId,
    isActive: row.isActive === 1 || row.isActive === true,
    createdAt: row.createdAt,
    access: keyAccessFromColumns(row.accessRestricted, row.accessAllow),
    // Sharing fields. Rows written before the share-links migration have no
    // values here and read as personal top-level keys.
    parentKeyId: row.parentKeyId || null,
    keyMode: row.keyMode === "share" ? "share" : "personal",
    maxChildren: row.maxChildren ?? null,
    issuedClientIp: row.issuedClientIp || null,
    // Fase 2: per-key limits + system-prompt injection. Children store NULLs
    // here; the effective values are read from the parent at request time.
    limits: {
      perHour: row.limitPerHour ?? null,
      perDay: row.limitPerDay ?? null,
      concurrent: row.limitConcurrent ?? null,
      expiresAt: row.expiresAt || null,
      // Fase 8: requests-per-minute cap, counted at admission time.
      rpm: row.limitRpm ?? null,
      // Fase 27: kuota token pool (plafon keluarga berbagi) + titik reset.
      tokenQuota: row.tokenQuota ?? null,
      tokenQuotaResetAt: row.tokenQuotaResetAt || null,
    },
    // Fase 8: market package this key was sold under (NULL = not a sale).
    packageId: row.packageId || null,
    // Fase 11: admission-time activity (see usageRepo.recordKeyActivity).
    lastUsedAt: row.lastUsedAt || null,
    requestCount: row.requestCount ?? 0,
    inject: {
      preset: row.injectPreset || null,
      level: row.injectLevel || "full",
      prompt: row.injectPrompt || null,
    },
    // Fase 5: private keys cannot be shared (see migration 005).
    isPrivate: row.isPrivate === 1 || row.isPrivate === true,
    // Fase 27: key pool bersama keluarga berbagi.
    poolKey: row.poolKey === 1 || row.poolKey === true,
  };
}

const KEY_POLICY_COLUMNS = `limitPerHour, limitPerDay, limitConcurrent, expiresAt, injectPreset, injectLevel, injectPrompt, limitRpm, tokenQuota, tokenQuotaResetAt`;

function keyPolicyValues(k) {
  return [
    k.limits?.perHour ?? null,
    k.limits?.perDay ?? null,
    k.limits?.concurrent ?? null,
    k.limits?.expiresAt || null,
    k.inject?.preset || null,
    k.inject?.level || null,
    k.inject?.prompt || null,
    k.limits?.rpm ?? null,
    k.limits?.tokenQuota ?? null,
    k.limits?.tokenQuotaResetAt || null,
  ];
}

export async function getApiKeys() {
  const db = await getAdapter();
  const rows = db.all(`SELECT * FROM apiKeys ORDER BY createdAt ASC`);
  return rows.map(rowToKey);
}

export async function getApiKeyById(id) {
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM apiKeys WHERE id = ?`, [id]);
  return rowToKey(row);
}

// Used by the /v1 handlers to read the presented key's access settings.
export async function getApiKeyByKey(key) {
  if (!key) return null;
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM apiKeys WHERE key = ?`, [key]);
  return rowToKey(row);
}

export async function createApiKey(name, machineId, options = {}) {
  if (!machineId) throw new Error("machineId is required");
  const db = await getAdapter();
  const { generateApiKeyWithMachine } = await import("@/shared/utils/apiKey");
  const result = generateApiKeyWithMachine(machineId);
  const keyMode = options.keyMode === "share" ? "share" : "personal";
  const maxChildren =
    keyMode === "share" && Number.isInteger(options.maxChildren) && options.maxChildren > 0
      ? options.maxChildren
      : null;
  const apiKey = {
    id: uuidv4(),
    name,
    key: result.key,
    machineId,
    isActive: true,
    createdAt: new Date().toISOString(),
    access: { restricted: false, allow: [] },
    parentKeyId: null,
    keyMode,
    maxChildren,
    issuedClientIp: null,
    limits: {
      perHour: options.limits?.perHour ?? null,
      perDay: options.limits?.perDay ?? null,
      concurrent: options.limits?.concurrent ?? null,
      expiresAt: options.limits?.expiresAt || null,
      rpm: options.limits?.rpm ?? null,
      tokenQuota: options.limits?.tokenQuota ?? null,
      tokenQuotaResetAt: null,
    },
    packageId: null,
    inject: {
      preset: options.inject?.preset || null,
      level: options.inject?.level || "full",
      prompt: options.inject?.prompt || null,
    },
    isPrivate: options.isPrivate === true,
  };
  const cols = keyAccessToColumns(KEY_ACCESS_UNRESTRICTED);
  db.run(
    `INSERT INTO apiKeys(id, key, name, machineId, isActive, createdAt, accessRestricted, accessAllow, parentKeyId, keyMode, maxChildren, issuedClientIp, isPrivate, ${KEY_POLICY_COLUMNS}) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [apiKey.id, apiKey.key, apiKey.name, apiKey.machineId, 1, apiKey.createdAt, cols.accessRestricted, cols.accessAllow, null, keyMode, maxChildren, null, apiKey.isPrivate ? 1 : 0, ...keyPolicyValues(apiKey)]
  );
  return apiKey;
}

// Issue a child key under a share template. The child is a normal usable key
// whose policy (allow list) is inherited from its parent at request time; it
// stores only its own identity plus who/where it was issued to.
// Fase 8: a market sale is also a child key, but with packageId set and its
// own expiry (issuance time + the package's activeDays). Its policy comes
// from the package, resolved in the key-access layer.
export async function createChildApiKey({ name, parent, issuedClientIp, packageId = null, expiresAt = null, poolKey = false }) {
  if (!parent?.id) throw new Error("parent key is required");
  const db = await getAdapter();
  const { generateApiKeyWithMachine } = await import("@/shared/utils/apiKey");
  const result = generateApiKeyWithMachine(parent.machineId);
  const apiKey = {
    id: uuidv4(),
    name,
    key: result.key,
    machineId: parent.machineId,
    isActive: true,
    createdAt: new Date().toISOString(),
    access: { restricted: false, allow: [] },
    parentKeyId: parent.id,
    keyMode: "personal",
    maxChildren: null,
    issuedClientIp: issuedClientIp || null,
    limits: { perHour: null, perDay: null, concurrent: null, expiresAt: expiresAt || null, rpm: null, tokenQuota: null, tokenQuotaResetAt: null },
    inject: { preset: null, level: "full", prompt: null },
    isPrivate: false,
    packageId: packageId || null,
    poolKey: poolKey === true,
  };
  const cols = keyAccessToColumns(KEY_ACCESS_UNRESTRICTED);
  db.run(
    `INSERT INTO apiKeys(id, key, name, machineId, isActive, createdAt, accessRestricted, accessAllow, parentKeyId, keyMode, maxChildren, issuedClientIp, packageId, expiresAt, poolKey) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [apiKey.id, apiKey.key, apiKey.name, apiKey.machineId, 1, apiKey.createdAt, cols.accessRestricted, cols.accessAllow, parent.id, "personal", null, apiKey.issuedClientIp, apiKey.packageId, apiKey.limits.expiresAt, apiKey.poolKey ? 1 : 0]
  );
  return apiKey;
}

export async function getApiKeysByPackage(packageId) {
  if (!packageId) return [];
  const db = await getAdapter();
  const rows = db.all(
    `SELECT * FROM apiKeys WHERE packageId = ? ORDER BY createdAt ASC`,
    [packageId]
  );
  return rows.map(rowToKey);
}

export async function getApiKeyChildren(parentKeyId) {
  const db = await getAdapter();
  const rows = db.all(
    `SELECT * FROM apiKeys WHERE parentKeyId = ? ORDER BY createdAt ASC`,
    [parentKeyId]
  );
  return rows.map(rowToKey);
}

// Fase 27: key pool bersama aktif milik satu induk (maksimal satu).
export async function getPoolKey(parentKeyId) {
  const db = await getAdapter();
  const row = db.get(
    `SELECT * FROM apiKeys WHERE parentKeyId = ? AND poolKey = 1 AND isActive = 1 ORDER BY createdAt DESC LIMIT 1`,
    [parentKeyId]
  );
  return rowToKey(row);
}

export async function countActiveChildren(parentKeyId) {
  const db = await getAdapter();
  const row = db.get(
    `SELECT COUNT(*) AS c FROM apiKeys WHERE parentKeyId = ? AND isActive = 1`,
    [parentKeyId]
  );
  return row?.c ?? 0;
}

export async function findChildByParentAndIp(parentKeyId, issuedClientIp) {
  if (!issuedClientIp) return null;
  const db = await getAdapter();
  const row = db.get(
    `SELECT * FROM apiKeys WHERE parentKeyId = ? AND issuedClientIp = ? ORDER BY createdAt ASC LIMIT 1`,
    [parentKeyId, issuedClientIp]
  );
  return rowToKey(row);
}

export async function updateApiKey(id, data) {
  const db = await getAdapter();
  let result = null;
  db.transaction(() => {
    const row = db.get(`SELECT * FROM apiKeys WHERE id = ?`, [id]);
    if (!row) return;
    const merged = { ...rowToKey(row), ...data };
    // Partial nested updates: { limits: { perHour } } must not wipe siblings.
    if (data.limits) merged.limits = { ...rowToKey(row).limits, ...data.limits };
    if (data.inject) merged.inject = { ...rowToKey(row).inject, ...data.inject };
    const cols = keyAccessToColumns(merged.access);
    db.run(
      `UPDATE apiKeys SET key = ?, name = ?, machineId = ?, isActive = ?, accessRestricted = ?, accessAllow = ?, maxChildren = ?, keyMode = ?, isPrivate = ?, ${KEY_POLICY_COLUMNS.split(", ").map((c) => `${c} = ?`).join(", ")} WHERE id = ?`,
      [merged.key, merged.name, merged.machineId, merged.isActive ? 1 : 0, cols.accessRestricted, cols.accessAllow, merged.maxChildren ?? null, merged.keyMode || "personal", merged.isPrivate ? 1 : 0, ...keyPolicyValues(merged), id]
    );
    result = rowToKey(db.get(`SELECT * FROM apiKeys WHERE id = ?`, [id]));
  });
  return result;
}

export async function deleteApiKey(id) {
  const db = await getAdapter();
  let deleted = false;
  db.transaction(() => {
    // Cascade: a key's share links and its issued child keys go with it, so a
    // deleted template can never leave working children behind.
    db.run(`DELETE FROM shareLinks WHERE apiKeyId = ?`, [id]);
    db.run(`DELETE FROM apiKeys WHERE parentKeyId = ?`, [id]);
    const res = db.run(`DELETE FROM apiKeys WHERE id = ?`, [id]);
    deleted = (res?.changes ?? 0) > 0;
  });
  return deleted;
}

function isExpired(expiresAt) {
  if (!expiresAt) return false;
  const t = new Date(expiresAt).getTime();
  return Number.isFinite(t) && t <= Date.now();
}

export async function validateApiKey(key) {
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM apiKeys WHERE key = ?`, [key]);
  if (!row) return false;
  if (!(row.isActive === 1 || row.isActive === true)) return false;
  if (isExpired(row.expiresAt)) return false;
  if (row.parentKeyId) {
    // Child key: valid only while its parent template exists, is active,
    // and has not expired (children inherit the parent's expiry).
    // Fase 5: a parent marked private also invalidates its children —
    // a private key's issued keys must stop working.
    const parent = db.get(`SELECT isActive, expiresAt, isPrivate FROM apiKeys WHERE id = ?`, [row.parentKeyId]);
    if (!parent) return false;
    if (parent.isPrivate === 1 || parent.isPrivate === true) return false;
    if (isExpired(parent.expiresAt)) return false;
    return parent.isActive === 1 || parent.isActive === true;
  }
  if (row.packageId) {
    // Fase 8: a sold key works only while its market package exists, is
    // active, and is not paused — pausing a package holds every buyer key
    // of that package at once.
    const pkg = db.get(`SELECT isActive, isPaused FROM marketPackages WHERE id = ?`, [row.packageId]);
    if (!pkg) return false;
    if (pkg.isPaused === 1 || pkg.isPaused === true) return false;
    if (!(pkg.isActive === 1 || pkg.isActive === true)) return false;
  }
  // A share template is not itself a usable credential — only its children are.
  if (row.keyMode === "share") return false;
  return true;
}
