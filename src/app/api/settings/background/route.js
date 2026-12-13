import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "@/lib/dataDir.js";
import { getSettings, updateSettings } from "@/lib/localDb";

export const dynamic = "force-dynamic";

// Fase 4 — owner-uploaded dashboard background. The file lives in
// DATA_DIR/uploads/ (never in the app bundle) and is served publicly by
// /api/appearance/background so pre-auth pages can show it too.
// Dashboard-auth only (this route is NOT in the public allow-list).

const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const MAX_BYTES = 8 * 1024 * 1024;
const MIME_TO_EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export function backgroundFilePath() {
  try {
    for (const ext of Object.values(MIME_TO_EXT)) {
      const p = path.join(UPLOAD_DIR, `background.${ext}`);
      if (fs.existsSync(p)) return p;
    }
  } catch { /* uploads dir may not exist yet */ }
  return null;
}

function clearBackgroundFiles() {
  for (const ext of Object.values(MIME_TO_EXT)) {
    try { fs.rmSync(path.join(UPLOAD_DIR, `background.${ext}`), { force: true }); } catch {}
  }
}

// POST /api/settings/background — multipart form, field "file"
export async function POST(request) {
  try {
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!file || typeof file.arrayBuffer !== "function") {
      return NextResponse.json({ error: "An image file is required" }, { status: 400 });
    }
    const ext = MIME_TO_EXT[file.type];
    if (!ext) {
      return NextResponse.json({ error: "Format must be PNG, JPG, WebP, GIF, or AVIF" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Ukuran maksimal 8 MB" }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    clearBackgroundFiles();
    fs.writeFileSync(path.join(UPLOAD_DIR, `background.${ext}`), buffer);

    const version = Date.now();
    await updateSettings({
      uiBackgroundMode: "custom",
      uiBackgroundVersion: version,
      uiBackground: true,
    });
    return NextResponse.json({ ok: true, mode: "custom", version });
  } catch (error) {
    console.log("Error uploading background:", error);
    return NextResponse.json({ error: "Failed to upload image" }, { status: 500 });
  }
}

// DELETE /api/settings/background — remove the upload, back to the
// bundled default artwork.
export async function DELETE() {
  try {
    clearBackgroundFiles();
    const settings = await getSettings();
    await updateSettings({
      uiBackgroundMode: "default",
      uiBackgroundVersion: Date.now(),
      uiBackground: settings.uiBackground !== false,
    });
    return NextResponse.json({ ok: true, mode: "default" });
  } catch (error) {
    console.log("Error removing background:", error);
    return NextResponse.json({ error: "Failed to delete image" }, { status: 500 });
  }
}
