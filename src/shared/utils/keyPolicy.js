// Validation for per-key limits + system-prompt injection (Fase 2), shared by
// the dashboard keys API (create + update). Input shape:
//   limits: { perHour, perDay, concurrent, expiresAt }  — null clears a limit
//   inject: { preset, level, prompt }                   — preset: null | "ponytail"
// Every field is optional; only present fields are returned for update.

const LIMIT_CAPS = { perHour: 1_000_000, perDay: 1_000_000, concurrent: 1000, rpm: 100_000, tokenQuota: 1_000_000_000_000 };
const INJECT_PRESETS = ["ponytail"];
const INJECT_LEVELS = ["lite", "full", "ultra"];
const MAX_PROMPT_CHARS = 4000;

function checkLimitValue(name, value) {
  if (value === null) return { ok: true, value: null };
  if (!Number.isInteger(value) || value < 1 || value > LIMIT_CAPS[name]) {
    return { ok: false, error: `${name} must be null or an integer between 1 and ${LIMIT_CAPS[name]}` };
  }
  return { ok: true, value };
}

export function validateKeyPolicyInput(body) {
  const out = {};
  if (body.limits !== undefined) {
    if (body.limits === null || typeof body.limits !== "object" || Array.isArray(body.limits)) {
      return { ok: false, error: "limits must be an object" };
    }
    const limits = {};
    for (const name of ["perHour", "perDay", "concurrent", "rpm", "tokenQuota"]) {
      // Fase 27: tokenQuota 0 = tanpa batas, sama seperti kosong/null.
      if (name === "tokenQuota" && body.limits[name] === 0) {
        limits[name] = null;
        continue;
      }
      if (body.limits[name] !== undefined) {
        const checked = checkLimitValue(name, body.limits[name]);
        if (!checked.ok) return checked;
        limits[name] = checked.value;
      }
    }
    if (body.limits.expiresAt !== undefined) {
      const value = body.limits.expiresAt;
      if (value === null || value === "") {
        limits.expiresAt = null;
      } else if (typeof value === "string" && Number.isFinite(new Date(value).getTime())) {
        limits.expiresAt = new Date(value).toISOString();
      } else {
        return { ok: false, error: "expiresAt must be null or a valid date" };
      }
    }
    out.limits = limits;
  }
  if (body.inject !== undefined) {
    if (body.inject === null || typeof body.inject !== "object" || Array.isArray(body.inject)) {
      return { ok: false, error: "inject must be an object" };
    }
    const inject = {};
    if (body.inject.preset !== undefined) {
      const value = body.inject.preset;
      if (value === null || value === "") inject.preset = null;
      else if (INJECT_PRESETS.includes(value)) inject.preset = value;
      else return { ok: false, error: `preset must be one of: ${INJECT_PRESETS.join(", ")}` };
    }
    if (body.inject.level !== undefined) {
      if (!INJECT_LEVELS.includes(body.inject.level)) {
        return { ok: false, error: `level must be one of: ${INJECT_LEVELS.join(", ")}` };
      }
      inject.level = body.inject.level;
    }
    if (body.inject.prompt !== undefined) {
      const value = body.inject.prompt;
      if (value === null || value === "") inject.prompt = null;
      else if (typeof value === "string" && value.length <= MAX_PROMPT_CHARS) inject.prompt = value;
      else return { ok: false, error: `prompt must be a string of at most ${MAX_PROMPT_CHARS} characters` };
    }
    out.inject = inject;
  }
  return { ok: true, value: out };
}
