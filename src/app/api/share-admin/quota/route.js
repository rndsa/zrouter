import { NextResponse } from "next/server";
import { getApiKeyById, updateApiKey } from "@/lib/db/repos/apiKeysRepo.js";
import { ensurePoolKey } from "@/lib/share/shareService.js";

export const dynamic = "force-dynamic";

// POST /api/share-admin/quota — aksi Pool (Fase 27), dashboard-auth only.
// Body: { keyId, action: "reset" | "rotate-pool" | "ensure-pool" }
//   reset       : pemakaian kuota dihitung ulang dari sekarang.
//   rotate-pool : key pool lama dimatikan, key pool baru dibuat —
//                 penerima lama harus ambil ulang dari link.
//   ensure-pool : buat key pool bila belum ada (owner membuka Pool).
export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const { keyId, action } = body;
    if (!keyId || !["reset", "rotate-pool", "ensure-pool"].includes(action)) {
      return NextResponse.json({ error: "keyId and a valid action are required" }, { status: 400 });
    }
    const key = await getApiKeyById(keyId);
    if (!key || key.parentKeyId) {
      return NextResponse.json({ error: "Parent key not found" }, { status: 404 });
    }
    if (key.isPrivate) {
      return NextResponse.json({ error: "Private keys cannot be shared" }, { status: 403 });
    }

    if (action === "reset") {
      const updated = await updateApiKey(keyId, {
        limits: { tokenQuotaResetAt: new Date().toISOString() },
      });
      return NextResponse.json({ ok: true, resetAt: updated.limits.tokenQuotaResetAt });
    }

    if (action === "rotate-pool") {
      const { getPoolKey } = await import("@/lib/db/repos/apiKeysRepo.js");
      const old = await getPoolKey(keyId);
      if (old) await updateApiKey(old.id, { isActive: false });
      const pool = await ensurePoolKey(key);
      return NextResponse.json({ ok: true, poolKeyId: pool.id });
    }

    const pool = await ensurePoolKey(key);
    return NextResponse.json({ ok: true, poolKeyId: pool.id });
  } catch (error) {
    console.log("Error in share pool action:", error);
    return NextResponse.json({ error: "Pool action failed" }, { status: 500 });
  }
}
