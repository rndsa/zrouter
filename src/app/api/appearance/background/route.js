import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "@/lib/dataDir.js";
import { getSettings } from "@/lib/localDb";

export const dynamic = "force-dynamic";

// GET /api/appearance/background — public stream of the owner's uploaded
// background image (Fase 4). Public because login/share pages render the
// same background before auth, exactly like the bundled artwork. Serves
// only that single image; 404 when no custom image is active.

const EXT_TO_MIME = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

export async function GET() {
  try {
    const settings = await getSettings();
    if (settings.uiBackgroundMode !== "custom") {
      return new Response("Not found", { status: 404 });
    }
    const dir = path.join(DATA_DIR, "uploads");
    for (const [ext, mime] of Object.entries(EXT_TO_MIME)) {
      const file = path.join(dir, `background.${ext}`);
      if (fs.existsSync(file)) {
        const data = fs.readFileSync(file);
        return new Response(data, {
          status: 200,
          headers: {
            "Content-Type": mime,
            // The ?v=<version> query busts this cache when the image changes.
            "Cache-Control": "public, max-age=86400, immutable",
          },
        });
      }
    }
    return new Response("Not found", { status: 404 });
  } catch (error) {
    console.log("Error serving custom background:", error);
    return new Response("Error", { status: 500 });
  }
}
