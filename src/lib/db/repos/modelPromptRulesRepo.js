import { v4 as uuidv4 } from "uuid";
import { getAdapter } from "../driver.js";

// Fase 4 — per-model system-prompt rules ("System Prompt" tab).
// A rule applies when its pattern matches the model being called:
//   exact:  "subq/subq-savant-1.4"   prefix glob: "subq/*"
//   suffix: "*-flash"                contains:    "*savant*"
// Matching is case-insensitive and is tried against the requested model
// string, the resolved "provider/model", and the bare model name.

function rowToRule(row) {
  if (!row) return null;
  return {
    id: row.id,
    pattern: row.pattern,
    prompt: row.prompt,
    isActive: row.isActive === 1 || row.isActive === true,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt || null,
    alias: row.alias ? String(row.alias) : null,
  };
}

export async function listModelPromptRules() {
  const db = await getAdapter();
  const rows = db.all(`SELECT * FROM modelPromptRules ORDER BY createdAt ASC`);
  return rows.map(rowToRule);
}

export async function createModelPromptRule({ pattern, prompt, alias }) {
  const db = await getAdapter();
  const now = new Date().toISOString();
  const rule = {
    id: uuidv4(),
    pattern: String(pattern || "").trim(),
    prompt: String(prompt || ""),
    isActive: true,
    createdAt: now,
    updatedAt: now,
    alias: normalizeAlias(alias),
  };
  db.run(
    `INSERT INTO modelPromptRules(id, pattern, prompt, isActive, createdAt, updatedAt, alias) VALUES(?, ?, ?, ?, ?, ?, ?)`,
    [rule.id, rule.pattern, rule.prompt, 1, rule.createdAt, rule.updatedAt, rule.alias]
  );
  return rule;
}

export async function updateModelPromptRule(id, data) {
  const db = await getAdapter();
  const fields = [];
  const values = [];
  if (data.pattern !== undefined) {
    fields.push("pattern = ?");
    values.push(String(data.pattern).trim());
  }
  if (data.prompt !== undefined) {
    fields.push("prompt = ?");
    values.push(String(data.prompt));
  }
  if (data.isActive !== undefined) {
    fields.push("isActive = ?");
    values.push(data.isActive ? 1 : 0);
  }
  if (data.alias !== undefined) {
    fields.push("alias = ?");
    values.push(normalizeAlias(data.alias));
  }
  if (!fields.length) return false;
  fields.push("updatedAt = ?");
  values.push(new Date().toISOString());
  values.push(id);
  const res = db.run(`UPDATE modelPromptRules SET ${fields.join(", ")} WHERE id = ?`, values);
  return (res?.changes ?? 0) > 0;
}

export async function deleteModelPromptRule(id) {
  const db = await getAdapter();
  const res = db.run(`DELETE FROM modelPromptRules WHERE id = ?`, [id]);
  return (res?.changes ?? 0) > 0;
}

export function matchModelPattern(pattern, candidate) {
  const p = String(pattern || "").trim().toLowerCase();
  const c = String(candidate || "").trim().toLowerCase();
  if (!p || !c) return false;
  if (!p.includes("*")) return p === c;
  const starts = !p.startsWith("*");
  const ends = !p.endsWith("*");
  const core = p.replace(/^\*+/, "").replace(/\*+$/, "");
  if (starts && ends) return c.startsWith(core) && c.endsWith(core) && c.length >= core.length;
  if (starts) return c.startsWith(core);
  if (ends) return c.endsWith(core);
  return c.includes(core);
}

// All active rules matching any of the candidate model strings, in
// creation order (the order they are merged into the system prompt).
// Fase 13: rules that carry an alias are EXCLUDED here — an aliased rule
// applies only when the call comes in through its alias, so the target
// model's plain name stays clean (that is the point of the alias).
export async function getMatchingModelPromptRules(candidates) {
  const rules = (await listModelPromptRules()).filter((r) => r.isActive && r.prompt?.trim() && !r.alias);
  if (!rules.length) return [];
  const list = (candidates || []).filter(Boolean);
  return rules.filter((rule) => list.some((c) => matchModelPattern(rule.pattern, c)));
}

// ── Fase 13: prompt aliases ─────────────────────────────────────────────
// An alias is an extra model NAME owned by one rule. Calling the alias
// routes to the rule's target (its exact pattern) with only that rule's
// prompt attached. Aliases only make sense for exact targets — a glob
// pattern names many models, so it cannot be an alias destination.

export function normalizeAlias(alias) {
  const a = String(alias ?? "").trim();
  return a ? a : null;
}

const ALIAS_FORMAT = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/**
 * Validate a proposed alias for a rule. Returns an English error
 * string, or null when valid. Checks format, the exact-target rule,
 * uniqueness across rules, and collisions with combo names and with
 * any rule's target pattern (an alias must never shadow a real name).
 * @param {string} alias
 * @param {{ pattern?: string, excludeRuleId?: string|null, comboNames?: string[] }} opts
 */
export async function validatePromptAlias(alias, { pattern, excludeRuleId = null, comboNames = [] } = {}) {
  const a = normalizeAlias(alias);
  if (!a) return null; // clearing the alias is always fine
  if (a.length > 128 || !ALIAS_FORMAT.test(a)) {
    return "Invalid alias format (letters, numbers, dots, dashes, slashes)";
  }
  if (pattern !== undefined && String(pattern).includes("*")) {
    return "Aliases are only for exact models, not * patterns";
  }
  const lower = a.toLowerCase();
  if (pattern !== undefined && lower === String(pattern).trim().toLowerCase()) {
    return "Alias cannot be the same as its own model";
  }
  if ((comboNames || []).some((n) => String(n).trim().toLowerCase() === lower)) {
    return "Alias conflicts with a combo name";
  }
  const rules = await listModelPromptRules();
  for (const r of rules) {
    if (excludeRuleId && r.id === excludeRuleId) continue;
    if (r.alias && r.alias.toLowerCase() === lower) {
      return "Alias is already used by another rule";
    }
    if (String(r.pattern || "").trim().toLowerCase() === lower) {
      return "Alias conflicts with another rule's model";
    }
  }
  return null;
}

/** Active rule owning this alias (case-insensitive exact match), or null. */
export async function getRuleByAlias(alias) {
  const a = normalizeAlias(alias);
  if (!a) return null;
  const lower = a.toLowerCase();
  const rules = await listModelPromptRules();
  return rules.find((r) => r.isActive && r.alias && r.alias.toLowerCase() === lower) || null;
}

export async function getModelPromptRuleById(id) {
  const rules = await listModelPromptRules();
  return rules.find((r) => r.id === id) || null;
}

/** Aliases that /v1/models may publish: active rules with a prompt. */
export async function listPromptAliases() {
  const rules = await listModelPromptRules();
  return rules
    .filter((r) => r.isActive && r.alias && r.prompt?.trim() && !String(r.pattern).includes("*"))
    .map((r) => ({ alias: r.alias, pattern: r.pattern, ruleId: r.id }));
}
