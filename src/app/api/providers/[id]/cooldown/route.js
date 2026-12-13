import { NextResponse } from "next/server";
import { getProviderConnectionById, updateProviderConnection } from "@/lib/localDb";
import { toProviderConnectionResponse } from "@/lib/providerConnectionResponse";
import { buildClearModelLocksUpdate, buildModelLockUpdate } from "open-sse/services/accountFallback.js";

// POST /api/providers/[id]/cooldown — manual cooldown control (Fase 2).
// Body: { action: "pause", minutes } | { action: "resume" }
// Pause parks the account with an account-wide model lock (modelLock___all —
// the field the routing engine actually enforces) plus a manualPausedUntil
// marker for the UI. Resume clears every cooldown — manual and automatic
// alike — mirroring Cartethyia's "end cooldown" button.
const MAX_PAUSE_MINUTES = 7 * 24 * 60; // 1 week

export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const existing = await getProviderConnectionById(id);
    if (!existing) {
      return NextResponse.json({ error: "Connection not found" }, { status: 404 });
    }

    if (body.action === "pause") {
      const minutes = body.minutes === undefined ? 60 : body.minutes;
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_PAUSE_MINUTES) {
        return NextResponse.json(
          { error: `minutes must be an integer between 1 and ${MAX_PAUSE_MINUTES}` },
          { status: 400 }
        );
      }
      const until = new Date(Date.now() + minutes * 60_000).toISOString();
      const updated = await updateProviderConnection(id, {
        ...buildModelLockUpdate(null, minutes * 60_000),
        rateLimitedUntil: until,
        manualPausedUntil: until,
      });
      return NextResponse.json({ connection: toProviderConnectionResponse(updated) });
    }

    if (body.action === "resume") {
      const updated = await updateProviderConnection(id, {
        rateLimitedUntil: null,
        manualPausedUntil: null,
        backoffLevel: 0,
        ...buildClearModelLocksUpdate(existing),
      });
      return NextResponse.json({ connection: toProviderConnectionResponse(updated) });
    }

    return NextResponse.json({ error: "action must be \"pause\" or \"resume\"" }, { status: 400 });
  } catch (error) {
    console.log("Error updating cooldown:", error);
    return NextResponse.json({ error: "Failed to update cooldown" }, { status: 500 });
  }
}
