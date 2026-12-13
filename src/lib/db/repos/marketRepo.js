import { v4 as uuidv4 } from "uuid";
import { getAdapter } from "../driver.js";
import { parseJson, stringifyJson } from "../helpers/jsonCol.js";

// Fase 8: market packages. A package is a quota bundle the owner sells
// MANUALLY from the dashboard — there is no public storefront and no
// payment flow; the package only decides what a sold key may do.
// allowedModels is a JSON array of model/combo names (empty = all models,
// i.e. the buyer key is unrestricted as far as models go).

function rowToPackage(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    priceAmount: row.priceAmount ?? null,
    priceCurrency: row.priceCurrency || "",
    parentKeyId: row.parentKeyId,
    rpm: row.rpm ?? null,
    perDay: row.perDay ?? null,
    perDayTokens: row.perDayTokens ?? null,
    activeDays: row.activeDays ?? null,
    allowedModels: parseJson(row.allowedModels, []) || [],
    stock: row.stock ?? null,
    // Fase 9: package config (note + prompt) and the dedicated-key flag.
    buyerNote: row.buyerNote || "",
    prompt: row.prompt || "",
    ownsKey: row.ownsKey === 1 || row.ownsKey === true,
    isActive: row.isActive === 1 || row.isActive === true,
    isPaused: row.isPaused === 1 || row.isPaused === true,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt || null,
  };
}

export async function listMarketPackages() {
  const db = await getAdapter();
  const rows = db.all(`SELECT * FROM marketPackages ORDER BY createdAt ASC`);
  return rows.map(rowToPackage);
}

export async function getMarketPackageById(id) {
  if (!id) return null;
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM marketPackages WHERE id = ?`, [id]);
  return rowToPackage(row);
}

// Fase 9 guard helper: is this key the parent of any market package?
// A package's parent key must never be marked private — its buyer keys
// would all die at once (Fase 5 parent-private denial).
export async function getMarketPackageByParentKeyId(parentKeyId) {
  if (!parentKeyId) return null;
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM marketPackages WHERE parentKeyId = ? LIMIT 1`, [parentKeyId]);
  return rowToPackage(row);
}

export async function createMarketPackage(data) {
  const db = await getAdapter();
  const pkg = {
    id: uuidv4(),
    name: data.name,
    priceAmount: data.priceAmount ?? null,
    priceCurrency: data.priceCurrency || "",
    parentKeyId: data.parentKeyId,
    rpm: data.rpm ?? null,
    perDay: data.perDay ?? null,
    perDayTokens: data.perDayTokens ?? null,
    activeDays: data.activeDays ?? null,
    allowedModels: Array.isArray(data.allowedModels) ? data.allowedModels : [],
    stock: data.stock ?? null,
    buyerNote: typeof data.buyerNote === "string" ? data.buyerNote : "",
    prompt: typeof data.prompt === "string" ? data.prompt : "",
    ownsKey: data.ownsKey === true,
    isActive: data.isActive !== false,
    isPaused: false,
    createdAt: new Date().toISOString(),
    updatedAt: null,
  };
  db.run(
    `INSERT INTO marketPackages(id, name, priceAmount, priceCurrency, parentKeyId, rpm, perDay, perDayTokens, activeDays, allowedModels, stock, buyerNote, prompt, ownsKey, isActive, isPaused, createdAt, updatedAt)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [pkg.id, pkg.name, pkg.priceAmount, pkg.priceCurrency, pkg.parentKeyId, pkg.rpm, pkg.perDay, pkg.perDayTokens, pkg.activeDays, stringifyJson(pkg.allowedModels), pkg.stock, pkg.buyerNote, pkg.prompt, pkg.ownsKey ? 1 : 0, pkg.isActive ? 1 : 0, 0, pkg.createdAt, null]
  );
  return pkg;
}

const PACKAGE_FIELDS = [
  "name", "priceAmount", "priceCurrency", "parentKeyId", "rpm", "perDay",
  "perDayTokens", "activeDays", "allowedModels", "stock", "isActive", "isPaused",
  "buyerNote", "prompt",
];

export async function updateMarketPackage(id, data) {
  const db = await getAdapter();
  let result = null;
  db.transaction(() => {
    const row = db.get(`SELECT * FROM marketPackages WHERE id = ?`, [id]);
    if (!row) return;
    const merged = { ...rowToPackage(row) };
    for (const field of PACKAGE_FIELDS) {
      if (data[field] !== undefined) merged[field] = data[field];
    }
    merged.updatedAt = new Date().toISOString();
    db.run(
      `UPDATE marketPackages SET name = ?, priceAmount = ?, priceCurrency = ?, parentKeyId = ?, rpm = ?, perDay = ?, perDayTokens = ?, activeDays = ?, allowedModels = ?, stock = ?, buyerNote = ?, prompt = ?, isActive = ?, isPaused = ?, updatedAt = ? WHERE id = ?`,
      [merged.name, merged.priceAmount ?? null, merged.priceCurrency || "", merged.parentKeyId, merged.rpm ?? null, merged.perDay ?? null, merged.perDayTokens ?? null, merged.activeDays ?? null, stringifyJson(merged.allowedModels || []), merged.stock ?? null, merged.buyerNote || "", merged.prompt || "", merged.isActive ? 1 : 0, merged.isPaused ? 1 : 0, merged.updatedAt, id]
    );
    result = rowToPackage(db.get(`SELECT * FROM marketPackages WHERE id = ?`, [id]));
  });
  return result;
}

export async function deleteMarketPackage(id) {
  const db = await getAdapter();
  const res = db.run(`DELETE FROM marketPackages WHERE id = ?`, [id]);
  return (res?.changes ?? 0) > 0;
}
