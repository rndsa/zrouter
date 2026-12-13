// Resolve a writable data directory: DATA_DIR first, then ~/.zrouter
// (legacy ~/.9router as read fallback), then
// tmpdir. Some installs point DATA_DIR at root-owned paths (e.g. /var/lib) that
// the server process cannot write browser profiles or runtime installs into.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let cached = null;

export function getWritableDataDir() {
  if (cached) return cached;
  const candidates = [
    process.env.DATA_DIR,
    path.join(os.homedir(), ".zrouter"),
    path.join(os.homedir(), ".9router"),
    path.join(os.tmpdir(), "zrouter"),
  ].filter(Boolean);
  for (const base of candidates) {
    try {
      fs.mkdirSync(base, { recursive: true });
      fs.accessSync(base, fs.constants.W_OK);
      cached = base;
      return base;
    } catch {
      // Not writable — try the next candidate.
    }
  }
  cached = process.cwd();
  return cached;
}
