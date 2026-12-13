import fs from "node:fs";
import path from "path";
import os from "os";

const APP_NAME = "zrouter";
// Fase 25 (rebrand): folder data lama ~/.9router dimigrasikan sekali ke
// ~/.zrouter saat start pertama — rename atomik, fallback salin rekursif.
// Folder lama tidak dihapus bila salin yang dipakai; data tidak boleh hilang.
const LEGACY_APP_NAME = "9router";

function appDir(name) {
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), name);
  }
  return path.join(os.homedir(), `.${name}`);
}

function defaultDir() {
  const dir = appDir(APP_NAME);
  try {
    if (!fs.existsSync(dir)) {
      const legacy = appDir(LEGACY_APP_NAME);
      if (fs.existsSync(legacy)) {
        try {
          fs.renameSync(legacy, dir);
          console.log(`[DATA_DIR] migrated ${legacy} -> ${dir}`);
        } catch {
          fs.cpSync(legacy, dir, { recursive: true });
          console.log(`[DATA_DIR] copied ${legacy} -> ${dir} (legacy kept)`);
        }
      }
    }
  } catch (e) {
    console.warn(`[DATA_DIR] legacy migration failed: ${e.message}`);
  }
  return dir;
}

export function getDataDir() {
  const configured = process.env.DATA_DIR;
  if (!configured) return defaultDir();

  // On Windows, ignore Unix-style absolute paths (e.g. /var/lib/...) that come
  // from a Linux-targeted .env or Docker config — they are not valid here.
  if (process.platform === "win32" && /^\//.test(configured)) {
    console.warn(`[DATA_DIR] '${configured}' is a Unix path on Windows → fallback to default`);
    return defaultDir();
  }

  try {
    fs.mkdirSync(configured, { recursive: true });
    return configured;
  } catch (e) {
    if (e?.code === "EACCES" || e?.code === "EPERM") {
      console.warn(`[DATA_DIR] '${configured}' not writable → fallback ~/.${APP_NAME}`);
      return defaultDir();
    }
    throw e;
  }
}

export const DATA_DIR = getDataDir();
