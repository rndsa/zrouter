import { NextResponse } from "next/server";
import { getApiKeyById, getApiKeyChildren, updateApiKey } from "@/lib/localDb";
import { getActivityByKeyIds, isRecipientActive } from "@/lib/db/repos/usageRepo.js";

export const dynamic = "force-dynamic";

// How many requests each child key has made — Fase 11: counted from
// ADMISSION activity (recordKeyActivity), not usageHistory, so children
// used through providers that never report token usage still show up
// as used, with a real last-active timestamp.

// GET /api/keys/[id]/shared-keys - recipient (child) keys of a template
export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const key = await getApiKeyById(id);
    if (!key) return NextResponse.json({ error: "Key not found" }, { status: 404 });

    const children = await getApiKeyChildren(id);
    const activity = await getActivityByKeyIds(children.map((c) => c.id));
    const list = children.map((c) => ({
      id: c.id,
      name: c.name,
      keyPreview: c.key ? `${c.key.slice(0, 10)}…${c.key.slice(-4)}` : "",
      isActive: c.isActive,
      createdAt: c.createdAt,
      issuedClientIp: c.issuedClientIp,
      requests: activity[c.id]?.requests ?? 0,
      lastActive: activity[c.id]?.lastActive ?? null,
    }));
    return NextResponse.json({
      children: list,
      summary: {
        total: list.length,
        // Fase 12: "active" here used to mean NOT REVOKED (isActive) —
        // five enrolled-but-unused children read "5 aktif". Now it is
        // the shared definition: used the key within the last 24 hours.
        // The not-revoked count is `total - revoked`, shown separately.
        active: list.filter((c) => c.isActive && isRecipientActive(c.lastActive)).length,
        revoked: list.filter((c) => !c.isActive).length,
        used: list.filter((c) => c.requests > 0).length,
      },
      maxChildren: key.maxChildren ?? null,
    });
  } catch (error) {
    console.log("Error fetching shared keys:", error);
    return NextResponse.json({ error: "Failed to load recipient keys" }, { status: 500 });
  }
}

// POST /api/keys/[id]/shared-keys - revoke many children at once
// Body: { scope: "active" | "unused" | "all" }
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const key = await getApiKeyById(id);
    if (!key) return NextResponse.json({ error: "Key not found" }, { status: 404 });

    const body = await request.json().catch(() => ({}));
    const scope = ["active", "unused", "all"].includes(body.scope) ? body.scope : null;
    if (!scope) {
      return NextResponse.json({ error: "scope must be one of: active, unused, all" }, { status: 400 });
    }

    const children = await getApiKeyChildren(id);
    const activity = await getActivityByKeyIds(children.map((c) => c.id));
    let revoked = 0;
    for (const child of children) {
      if (!child.isActive && scope !== "all") continue;
      if (!child.isActive) continue;
      if (scope === "unused" && (activity[child.id]?.requests ?? 0) > 0) continue;
      await updateApiKey(child.id, { isActive: false });
      revoked++;
    }
    return NextResponse.json({ revoked });
  } catch (error) {
    console.log("Error revoking shared keys:", error);
    return NextResponse.json({ error: "Failed to revoke recipient keys" }, { status: 500 });
  }
}
